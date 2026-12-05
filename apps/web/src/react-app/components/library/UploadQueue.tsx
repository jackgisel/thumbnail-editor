import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { api, errorMessage, type Thumbnail } from "@/lib/api";
import { isImageFile, makePreview } from "@/lib/image";
import { useLibrary } from "@/components/app/AppState";

export type UploadStatus = "queued" | "preparing" | "uploading" | "uploaded" | "duplicate" | "failed";

export type UploadItem = {
  id: string;
  file: File;
  name: string;
  status: UploadStatus;
  progress: number;
  error?: string;
  thumbnail?: Thumbnail;
};

type UploadValue = {
  items: UploadItem[];
  skipped: number;
  addFiles: (files: File[]) => void;
  retry: (id: string) => void;
  retryFailed: () => void;
  clearFinished: () => void;
  /** Latest announcement for the polite live region. */
  announcement: string;
};

const UploadContext = createContext<UploadValue | null>(null);
const CONCURRENCY = 3;

let seq = 0;

export function UploadProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<UploadItem[]>([]);
  const [skipped, setSkipped] = useState(0);
  const [announcement, setAnnouncement] = useState("");
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const active = useRef(0);
  const { publish } = useLibrary();

  const patch = useCallback((id: string, p: Partial<UploadItem>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...p } : it)));
  }, []);

  const runOne = useCallback(
    async (item: UploadItem) => {
      active.current++;
      try {
        patch(item.id, { status: "preparing", progress: 0, error: undefined });
        const { preview, width, height, colors } = await makePreview(item.file);
        patch(item.id, { status: "uploading" });
        let lastTick = 0;
        const res = await api.thumbnails.upload(
          item.file,
          { preview: preview ?? undefined, width: width || undefined, height: height || undefined, colors },
          (fraction) => {
            const now = performance.now();
            if (now - lastTick > 100 || fraction === 1) {
              lastTick = now;
              patch(item.id, { progress: fraction });
            }
          },
        );
        patch(item.id, {
          status: res.duplicate ? "duplicate" : "uploaded",
          progress: 1,
          thumbnail: res.thumbnail,
        });
        publish({ type: "upserted", thumbnail: res.thumbnail });
      } catch (err) {
        const msg = errorMessage(err);
        patch(item.id, { status: "failed", error: msg });
        setAnnouncement(`${item.name} did not upload`);
      } finally {
        active.current--;
      }
    },
    [patch, publish],
  );

  // Pump the queue whenever items change.
  useEffect(() => {
    if (active.current >= CONCURRENCY) return;
    const queued = items.filter((i) => i.status === "queued");
    const slots = CONCURRENCY - active.current;
    const next = queued.slice(0, slots);
    if (next.length === 0) return;
    // Mark as preparing synchronously so the effect doesn't double-start them.
    setItems((prev) =>
      prev.map((it) => (next.some((n) => n.id === it.id) ? { ...it, status: "preparing" } : it)),
    );
    next.forEach((n) => void runOne(n));
  }, [items, runOne]);

  // Announce when a batch finishes.
  const wasBusy = useRef(false);
  useEffect(() => {
    const busy = items.some((i) => i.status === "queued" || i.status === "preparing" || i.status === "uploading");
    if (wasBusy.current && !busy && items.length) {
      const done = items.filter((i) => i.status === "uploaded").length;
      const dup = items.filter((i) => i.status === "duplicate").length;
      const failed = items.filter((i) => i.status === "failed").length;
      setAnnouncement(
        `Uploads finished: ${done} added${dup ? `, ${dup} already in library` : ""}${failed ? `, ${failed} failed` : ""}.`,
      );
    }
    wasBusy.current = busy;
  }, [items]);

  // Warn before closing the tab mid-upload.
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (itemsRef.current.some((i) => ["queued", "preparing", "uploading"].includes(i.status))) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, []);

  const addFiles = useCallback((files: File[]) => {
    const images = files.filter(isImageFile);
    const skippedCount = files.length - images.length;
    if (skippedCount) setSkipped((s) => s + skippedCount);
    if (!images.length) {
      if (skippedCount) setAnnouncement(`Skipped ${skippedCount} file${skippedCount === 1 ? "" : "s"} that aren't images.`);
      return;
    }
    const next: UploadItem[] = images.map((file) => ({
      id: `up_${++seq}`,
      file,
      name: file.name || "Pasted image",
      status: "queued",
      progress: 0,
    }));
    setItems((prev) => [...prev, ...next]);
    setAnnouncement(`Uploading ${images.length} image${images.length === 1 ? "" : "s"}`);
  }, []);

  const retry = useCallback((id: string) => {
    setItems((prev) =>
      prev.map((it) => (it.id === id && it.status === "failed" ? { ...it, status: "queued", progress: 0, error: undefined } : it)),
    );
  }, []);

  const retryFailed = useCallback(() => {
    setItems((prev) =>
      prev.map((it) => (it.status === "failed" ? { ...it, status: "queued", progress: 0, error: undefined } : it)),
    );
  }, []);

  const clearFinished = useCallback(() => {
    setItems((prev) => prev.filter((it) => !["uploaded", "duplicate"].includes(it.status)));
    setSkipped(0);
  }, []);

  const value = useMemo(
    () => ({ items, skipped, addFiles, retry, retryFailed, clearFinished, announcement }),
    [items, skipped, addFiles, retry, retryFailed, clearFinished, announcement],
  );
  return <UploadContext.Provider value={value}>{children}</UploadContext.Provider>;
}

export function useUploads() {
  const ctx = useContext(UploadContext);
  if (!ctx) throw new Error("useUploads outside UploadProvider");
  return ctx;
}

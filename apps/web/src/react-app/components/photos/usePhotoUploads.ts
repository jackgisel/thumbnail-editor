import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorMessage, type Photo } from "@/lib/api";
import { isImageFile, makePreview } from "@/lib/image";

export type PhotoUpload = {
  id: string;
  file: File;
  name: string;
  /** Object URL for the local preview while uploading. */
  localUrl: string;
  status: "queued" | "uploading" | "done" | "duplicate" | "failed";
  progress: number;
  error?: string;
  photo?: Photo;
};

const CONCURRENCY = 3;
let seq = 0;

/** Upload queue for the photo library (preview + measured colours like the thumbnail queue). */
export function usePhotoUploads(onUploaded: (photo: Photo) => void) {
  const [items, setItems] = useState<PhotoUpload[]>([]);
  const [skipped, setSkipped] = useState(0);
  const active = useRef(0);
  const onUploadedRef = useRef(onUploaded);
  onUploadedRef.current = onUploaded;

  const patch = useCallback((id: string, p: Partial<PhotoUpload>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...p } : it)));
  }, []);

  const runOne = useCallback(
    async (item: PhotoUpload) => {
      active.current++;
      try {
        const { preview, width, height, colors } = await makePreview(item.file);
        const res = await api.photos.upload(
          item.file,
          {
            preview: preview ?? undefined,
            width: width || undefined,
            height: height || undefined,
            colors,
            title: item.name.replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ").trim(),
          },
          (fraction) => patch(item.id, { progress: fraction }),
        );
        patch(item.id, { status: res.duplicate ? "duplicate" : "done", progress: 1, photo: res.photo });
        onUploadedRef.current(res.photo);
      } catch (err) {
        patch(item.id, { status: "failed", error: errorMessage(err) });
      } finally {
        active.current--;
        setItems((prev) => [...prev]);
      }
    },
    [patch],
  );

  useEffect(() => {
    const slots = CONCURRENCY - active.current;
    if (slots <= 0) return;
    const next = items.filter((i) => i.status === "queued").slice(0, slots);
    if (!next.length) return;
    setItems((prev) => prev.map((it) => (next.some((n) => n.id === it.id) ? { ...it, status: "uploading" } : it)));
    next.forEach((n) => void runOne(n));
  }, [items, runOne]);

  const addFiles = useCallback((files: File[]) => {
    const images = files.filter(isImageFile);
    setSkipped((s) => s + files.length - images.length);
    if (!images.length) return;
    setItems((prev) => [
      ...prev,
      ...images.map((file) => ({
        id: `ph_${++seq}`,
        file,
        name: file.name || "Pasted image",
        localUrl: URL.createObjectURL(file),
        status: "queued" as const,
        progress: 0,
      })),
    ]);
  }, []);

  const retry = useCallback((id: string) => patch(id, { status: "queued", progress: 0, error: undefined }), [patch]);

  const clearFinished = useCallback(() => {
    setItems((prev) => {
      const keep = prev.filter((i) => i.status === "queued" || i.status === "uploading" || i.status === "failed");
      prev.filter((i) => !keep.includes(i)).forEach((i) => URL.revokeObjectURL(i.localUrl));
      return keep;
    });
    setSkipped(0);
  }, []);

  return { items, skipped, addFiles, retry, clearFinished };
}

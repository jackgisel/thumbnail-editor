import { useEffect, useRef, useState } from "react";
import { ImageDown } from "lucide-react";
import { dragHasFiles, filesFromDataTransfer } from "@/lib/image";
import { useUploads } from "./UploadQueue";

/**
 * Whole-window drop target + clipboard paste. Mount once on screens that
 * accept screenshots (the Library).
 */
export function IngestTargets() {
  const { addFiles } = useUploads();
  const [over, setOver] = useState(false);
  const depth = useRef(0);

  useEffect(() => {
    const onEnter = (e: DragEvent) => {
      if (!dragHasFiles(e)) return;
      e.preventDefault();
      depth.current++;
      setOver(true);
    };
    const onOver = (e: DragEvent) => {
      if (!dragHasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    };
    const onLeave = (e: DragEvent) => {
      if (!dragHasFiles(e)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setOver(false);
    };
    const onDrop = (e: DragEvent) => {
      if (!dragHasFiles(e) || !e.dataTransfer) return;
      e.preventDefault();
      depth.current = 0;
      setOver(false);
      void filesFromDataTransfer(e.dataTransfer).then(addFiles);
    };
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.closest("input, textarea, [contenteditable=true]"))) return;
      const files = Array.from(e.clipboardData?.files ?? []);
      if (!files.length) return;
      e.preventDefault();
      const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      addFiles(
        files.map((f, i) =>
          f.name && f.name !== "image.png"
            ? f
            : new File([f], `pasted-${stamp}${i ? `-${i}` : ""}.${(f.type.split("/")[1] || "png")}`, { type: f.type }),
        ),
      );
    };
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragover", onOver);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", onDrop);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", onDrop);
      window.removeEventListener("paste", onPaste);
    };
  }, [addFiles]);

  if (!over) return null;
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-6 backdrop-blur-sm"
    >
      <div className="flex w-full max-w-lg flex-col items-center gap-3 rounded-2xl border-2 border-solid border-sky-400 bg-[color:var(--color-panel)]/90 px-8 py-12 text-center">
        <ImageDown className="h-10 w-10 -translate-y-1 text-sky-400" />
        <p className="text-lg font-semibold text-slate-50">Drop to add to library</p>
        <p className="text-sm text-slate-400">Images and folders of images. Other files are skipped.</p>
      </div>
    </div>
  );
}

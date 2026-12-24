import { extractPalette } from "../../shared/palette";
/** Client-side image helpers for ingest. */

export const ACCEPTED_IMAGE = /^image\/(png|jpe?g|webp|gif|avif|heic|heif)$/i;
const EXT = /\.(png|jpe?g|webp|gif|avif|heic|heif)$/i;

export function isImageFile(file: File): boolean {
  if (file.type) return ACCEPTED_IMAGE.test(file.type);
  return EXT.test(file.name);
}

export type PreviewResult = { preview: Blob | null; width: number; height: number; colors: string[] };

/**
 * Decode an image, read its natural size, and render a 640px-wide WebP preview.
 * Falls back to JPEG when the browser can't encode WebP. Never throws: if the
 * preview can't be made we still upload the original.
 */
export async function makePreview(file: File, maxWidth = 640, quality = 0.8): Promise<PreviewResult> {
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    const dims = await readDimsViaImg(file).catch(() => ({ width: 0, height: 0 }));
    return { preview: null, colors: [], ...dims };
  }
  const { width, height } = bitmap;
  try {
    const scale = Math.min(1, maxWidth / width);
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    let blob: Blob | null = null;
    if (typeof OffscreenCanvas !== "undefined") {
      const canvas = new OffscreenCanvas(w, h);
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(bitmap, 0, 0, w, h);
        blob = await canvas.convertToBlob({ type: "image/webp", quality }).catch(() => null);
        if (blob && blob.type !== "image/webp") {
          blob = await canvas.convertToBlob({ type: "image/jpeg", quality }).catch(() => null);
        }
      }
    } else {
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(bitmap, 0, 0, w, h);
        blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/webp", quality));
      }
    }
    return { preview: blob, width, height, colors: samplePalette(bitmap) };
  } finally {
    bitmap.close();
  }
}

function readDimsViaImg(file: File): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("decode failed"));
    };
    img.src = url;
  });
}

/* ------------------------------------------------------------------------ */
/* Drag-and-drop folder traversal                                            */
/* ------------------------------------------------------------------------ */

type FsEntry = {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (cb: (f: File) => void, err?: (e: unknown) => void) => void;
  createReader?: () => {
    readEntries: (cb: (entries: FsEntry[]) => void, err?: (e: unknown) => void) => void;
  };
};

async function readAllEntries(dir: FsEntry): Promise<FsEntry[]> {
  const reader = dir.createReader!();
  const out: FsEntry[] = [];
  // readEntries returns batches (max ~100) until an empty array.
  for (;;) {
    const batch = await new Promise<FsEntry[]>((resolve, reject) =>
      reader.readEntries(resolve, reject),
    );
    if (batch.length === 0) break;
    out.push(...batch);
  }
  return out;
}

async function walk(entry: FsEntry, out: File[]): Promise<void> {
  if (entry.name.startsWith(".")) return;
  if (entry.isFile && entry.file) {
    const file = await new Promise<File>((resolve, reject) => entry.file!(resolve, reject));
    out.push(file);
  } else if (entry.isDirectory) {
    const children = await readAllEntries(entry);
    for (const child of children) await walk(child, out);
  }
}

/** Collect files from a drop, recursing into dropped folders. */
export async function filesFromDataTransfer(dt: DataTransfer): Promise<File[]> {
  const items = Array.from(dt.items ?? []);
  const entries = items
    .filter((i) => i.kind === "file")
    .map((i) =>
      (i as DataTransferItem & { webkitGetAsEntry?: () => FsEntry | null }).webkitGetAsEntry?.(),
    );
  if (entries.length && entries.every(Boolean)) {
    const out: File[] = [];
    for (const entry of entries) await walk(entry as FsEntry, out);
    return out;
  }
  return Array.from(dt.files ?? []);
}

export function dragHasFiles(e: { dataTransfer: DataTransfer | null }): boolean {
  return Array.from(e.dataTransfer?.types ?? []).includes("Files");
}

/** Dominant colors from a 64×36 downsample; empty if the canvas is unavailable. */
function samplePalette(bitmap: ImageBitmap): string[] {
  try {
    const canvas =
      typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(64, 36) : Object.assign(document.createElement("canvas"), { width: 64, height: 36 });
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!ctx) return [];
    ctx.drawImage(bitmap, 0, 0, 64, 36);
    return extractPalette(ctx.getImageData(0, 0, 64, 36).data);
  } catch {
    return [];
  }
}

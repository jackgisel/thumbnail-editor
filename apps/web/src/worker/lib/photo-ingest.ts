import type { PhotoImportRequest, PhotoUploadResult } from "../../shared/api";
import { fetchImage } from "./fetch-image";
import { HttpError, badRequest, isRecord, optionalString } from "./http";
import { MAX_PREVIEW_BYTES, MAX_UPLOAD_BYTES, extensionFor } from "./images";
import { readImageSize } from "./image-size";
import { storePhoto } from "./photos-repo";
import { requireImage } from "./upload";

function fieldString(form: FormData, key: string, max = 2000): string | null {
  const v = form.get(key);
  if (typeof v !== "string") return null;
  const trimmed = v.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

function fieldInt(form: FormData, key: string): number | null {
  const v = fieldString(form, key, 10);
  if (v === null) return null;
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) && n > 0 && n < 100_000 ? n : null;
}

function fieldJsonStrings(form: FormData, key: string, max = 4000): string[] {
  const raw = fieldString(form, key, max);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    // Accept a plain comma list too.
    return raw.split(",");
  }
}

/** Pixel-measured palette from the uploader: JSON array of #rrggbb, max 8. */
export function parseColors(values: string[]): string[] {
  return values
    .filter((c) => /^#[0-9a-f]{6}$/i.test(c))
    .map((c) => c.toLowerCase())
    .slice(0, 8);
}

/** POST /api/photos multipart upload. */
export async function ingestPhotoForm(env: Env, form: FormData): Promise<{ result: PhotoUploadResult; created: boolean }> {
  const file = form.get("file");
  if (!(file instanceof File)) throw badRequest("multipart field 'file' is required");
  if (file.type && !file.type.startsWith("image/") && file.type !== "application/octet-stream") {
    throw new HttpError(415, "file must be an image");
  }
  const bytes = await file.arrayBuffer();
  const contentType = requireImage(bytes, MAX_UPLOAD_BYTES);
  const preview = form.get("preview");
  const header = readImageSize(bytes);
  return storePhoto(env, {
    bytes,
    contentType,
    filename: file.name || `photo.${extensionFor(contentType)}`,
    preview: preview instanceof File && preview.size > 0 ? await preview.arrayBuffer() : null,
    // The client's numbers are EXIF-rotated, matching what browsers render.
    width: fieldInt(form, "width") ?? header?.width ?? null,
    height: fieldInt(form, "height") ?? header?.height ?? null,
    colors: parseColors(fieldJsonStrings(form, "colors", 500)),
    source: "upload",
    sourceUrl: fieldString(form, "source_url"),
    sourcePage: fieldString(form, "source_page"),
    license: fieldString(form, "license", 300),
    attribution: fieldString(form, "attribution", 1000),
    title: fieldString(form, "title", 300),
    tags: fieldJsonStrings(form, "tags"),
  });
}

/** Validates an untrusted body into a PhotoImportRequest. */
export function parseImportRequest(body: unknown): PhotoImportRequest {
  if (!isRecord(body)) throw badRequest("expected a JSON object");
  if (typeof body.url !== "string" || !body.url.trim()) throw badRequest("url is required");
  const tags = body.tags;
  if (tags !== undefined && (!Array.isArray(tags) || tags.some((t) => typeof t !== "string"))) {
    throw badRequest("tags must be an array of strings");
  }
  return {
    url: body.url.trim().slice(0, 4000),
    title: optionalString(body, "title", 300) ?? undefined,
    sourcePage: optionalString(body, "sourcePage", 4000) ?? undefined,
    license: optionalString(body, "license", 300) ?? undefined,
    attribution: optionalString(body, "attribution", 1000) ?? undefined,
    tags: (tags as string[] | undefined)?.slice(0, 50),
    previewUrl: optionalString(body, "previewUrl", 4000) ?? undefined,
  };
}

function filenameFromUrl(url: string, contentType: string): string {
  try {
    const last = decodeURIComponent(new URL(url).pathname.split("/").filter(Boolean).pop() ?? "");
    if (last && /\.[a-z0-9]{2,5}$/i.test(last)) return last.slice(0, 200);
    if (last) return `${last.slice(0, 190)}.${extensionFor(contentType)}`;
  } catch {
    // fall through
  }
  return `web-photo.${extensionFor(contentType)}`;
}

const PREVIEW_TYPES = new Set(["image/webp", "image/jpeg", "image/png"]);

/** POST /api/photos/import: the Worker downloads the image (and its small preview). */
export async function importPhoto(env: Env, req: PhotoImportRequest): Promise<{ result: PhotoUploadResult; created: boolean }> {
  const image = await fetchImage(req.url);
  if (image.contentType === "image/heic" || image.contentType === "image/heif") {
    throw new HttpError(415, "HEIC images can't be imported", "browsers can't display them");
  }
  // A small preview keeps the grid light and stays under the AI inline limit.
  // Best effort: the photo still imports without it.
  let preview: ArrayBuffer | null = null;
  if (req.previewUrl && req.previewUrl !== req.url) {
    preview = await fetchImage(req.previewUrl, { maxBytes: MAX_PREVIEW_BYTES, allowed: PREVIEW_TYPES })
      .then((p) => p.bytes)
      .catch((err) => {
        console.warn("photo preview download failed:", err instanceof Error ? err.message : err);
        return null;
      });
  }
  const size = readImageSize(image.bytes);
  return storePhoto(env, {
    bytes: image.bytes,
    contentType: image.contentType,
    filename: filenameFromUrl(image.url, image.contentType),
    preview,
    width: size?.width ?? null,
    height: size?.height ?? null,
    source: "web",
    sourceUrl: req.url,
    sourcePage: req.sourcePage ?? null,
    license: req.license ?? null,
    attribution: req.attribution ?? null,
    title: req.title ?? null,
    tags: req.tags ?? [],
  });
}

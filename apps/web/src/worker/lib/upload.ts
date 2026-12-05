import type { UploadResult } from "../../shared/api";
import { HttpError, badRequest } from "./http";
import { MAX_PREVIEW_BYTES, MAX_UPLOAD_BYTES, extensionFor, isSupportedImageType, sha256Hex, sniffImageType } from "./images";
import { toThumbnail } from "./rows";
import { getThumbnailBySha, getThumbnailRow } from "./thumbnails-repo";

const PREVIEW_TYPES = new Set(["image/webp", "image/jpeg", "image/png"]);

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

/** Pixel-measured palette from the uploader: JSON array of #rrggbb, max 8. */
function fieldColors(form: FormData): string[] {
  const raw = fieldString(form, "colors", 500);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((c): c is string => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c))
      .map((c) => c.toLowerCase())
      .slice(0, 8);
  } catch {
    return [];
  }
}

/** Validates bytes as a supported image and returns its sniffed content type. */
export function requireImage(bytes: ArrayBuffer, maxBytes: number, allowed?: Set<string>): string {
  if (bytes.byteLength === 0) throw badRequest("file is empty");
  if (bytes.byteLength > maxBytes) throw new HttpError(413, "file too large", `limit ${Math.round(maxBytes / 1048576)} MB`);
  const type = sniffImageType(new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 32)));
  if (!type || !isSupportedImageType(type) || (allowed && !allowed.has(type))) {
    throw new HttpError(415, "unsupported image type", allowed ? `expected ${[...allowed].join(", ")}` : undefined);
  }
  return type;
}

/** Handles POST /api/thumbnails multipart uploads (dedup by SHA-256). */
export async function ingestThumbnail(env: Env, form: FormData): Promise<{ result: UploadResult; created: boolean }> {
  const file = form.get("file");
  if (!(file instanceof File)) throw badRequest("multipart field 'file' is required");
  if (file.type && !file.type.startsWith("image/") && file.type !== "application/octet-stream") {
    throw new HttpError(415, "file must be an image");
  }
  const bytes = await file.arrayBuffer();
  const contentType = requireImage(bytes, MAX_UPLOAD_BYTES);
  const sha256 = await sha256Hex(bytes);

  const existing = await getThumbnailBySha(env.DB, sha256);
  if (existing) return { result: { thumbnail: toThumbnail(existing), duplicate: true }, created: false };

  const id = crypto.randomUUID();
  const originalKey = `originals/${sha256}.${extensionFor(contentType)}`;
  let previewKey: string | null = null;
  const preview = form.get("preview");
  if (preview instanceof File && preview.size > 0) {
    const previewBytes = await preview.arrayBuffer();
    const previewType = requireImage(previewBytes, MAX_PREVIEW_BYTES, PREVIEW_TYPES);
    previewKey = `previews/${id}.${previewType === "image/jpeg" ? "jpg" : extensionFor(previewType)}`;
    await env.BUCKET.put(previewKey, previewBytes, { httpMetadata: { contentType: previewType } });
  }
  await env.BUCKET.put(originalKey, bytes, { httpMetadata: { contentType }, sha256 });

  try {
    await env.DB.prepare(
      `INSERT INTO thumbnails (id, sha256, original_key, preview_key, filename, content_type, width, height, bytes,
         source_url, video_title, channel, notes, colors, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
    )
      .bind(
        id,
        sha256,
        originalKey,
        previewKey,
        (file.name || `upload.${extensionFor(contentType)}`).slice(0, 300),
        contentType,
        fieldInt(form, "width"),
        fieldInt(form, "height"),
        bytes.byteLength,
        fieldString(form, "source_url"),
        fieldString(form, "video_title", 500),
        fieldString(form, "channel", 200),
        fieldString(form, "notes", 10_000) ?? "",
        JSON.stringify(fieldColors(form)),
      )
      .run();
  } catch (err) {
    // Lost a race with a concurrent upload of the same file.
    const raced = await getThumbnailBySha(env.DB, sha256);
    if (previewKey) await env.BUCKET.delete(previewKey);
    if (raced) return { result: { thumbnail: toThumbnail(raced), duplicate: true }, created: false };
    throw err;
  }

  await env.ANALYSIS_QUEUE.send({ thumbnailId: id });
  const row = await getThumbnailRow(env.DB, id);
  if (!row) throw new Error("thumbnail insert failed");
  return { result: { thumbnail: toThumbnail(row), duplicate: false }, created: true };
}

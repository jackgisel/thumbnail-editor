import type { AnalysisStatus, Photo, PhotoBox, PhotoPatch, PhotoSource, PhotoUploadResult, TagCount } from "../../shared/api";
import { normalizeTags } from "./analysis";
import { type Cursor, decodeCursor, encodeCursor } from "./cursor";
import { buildFtsQuery } from "./fts";
import { HttpError, badRequest } from "./http";
import { MAX_PREVIEW_BYTES, extensionFor, sha256Hex } from "./images";
import { type PhotoRow, toPhoto, toPhotoBox } from "./rows";
import { requireImage } from "./upload";

export interface PhotoSearchParams {
  q?: string;
  tag?: string;
  status?: AnalysisStatus;
  favorite?: boolean;
  /** Only photos that have a background-removed cutout. */
  hasCutout?: boolean;
  cursor?: string | null;
  limit?: number;
}

export interface PhotoSearchResult {
  items: Photo[];
  nextCursor: string | null;
  total: number;
}

/** bm25 weights per FTS column: title, description, tags, expression, notes, attribution, filename. */
const BM25 = "bm25(photos_fts, 3.0, 2.0, 3.0, 2.0, 1.5, 1.0, 0.5)";
const PREVIEW_TYPES = new Set(["image/webp", "image/jpeg", "image/png"]);

export async function getPhotoRow(db: D1Database, id: string): Promise<PhotoRow | null> {
  return db.prepare("SELECT * FROM photos WHERE id = ?").bind(id).first<PhotoRow>();
}

export async function getPhotoBySha(db: D1Database, sha256: string): Promise<PhotoRow | null> {
  return db.prepare("SELECT * FROM photos WHERE sha256 = ?").bind(sha256).first<PhotoRow>();
}

export async function searchPhotos(db: D1Database, params: PhotoSearchParams): Promise<PhotoSearchResult> {
  const limit = Math.min(Math.max(Math.trunc(params.limit ?? 50) || 50, 1), 200);
  const match = params.q ? buildFtsQuery(params.q) : null;
  const where: string[] = [];
  const binds: unknown[] = [];
  if (match) {
    where.push("photos_fts MATCH ?");
    binds.push(match);
  }
  if (params.tag) {
    where.push("EXISTS (SELECT 1 FROM json_each(p.tags) j WHERE j.value = ?)");
    binds.push(params.tag.trim().toLowerCase());
  }
  if (params.status) {
    where.push("p.status = ?");
    binds.push(params.status);
  }
  if (params.favorite) where.push("p.favorite = 1");
  if (params.hasCutout) where.push("p.cutout_key IS NOT NULL");

  const from = match ? "photos_fts JOIN photos p ON p.rowid = photos_fts.rowid" : "photos p";
  const filter = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const totalRow = await db
    .prepare(`SELECT count(*) AS n FROM ${from} ${filter}`)
    .bind(...binds)
    .first<{ n: number }>();

  const cursor = decodeCursor(params.cursor);
  let sql: string;
  const pageBinds = [...binds];
  if (match) {
    const offset = cursor?.kind === "offset" ? cursor.offset : 0;
    sql = `SELECT p.* FROM ${from} ${filter} ORDER BY ${BM25}, p.created_at DESC LIMIT ? OFFSET ?`;
    pageBinds.push(limit + 1, offset);
  } else {
    const pageWhere = [...where];
    if (cursor?.kind === "keyset") {
      pageWhere.push("(p.created_at < ? OR (p.created_at = ? AND p.id < ?))");
      pageBinds.push(cursor.createdAt, cursor.createdAt, cursor.id);
    }
    const pageFilter = pageWhere.length ? `WHERE ${pageWhere.join(" AND ")}` : "";
    sql = `SELECT p.* FROM ${from} ${pageFilter} ORDER BY p.created_at DESC, p.id DESC LIMIT ?`;
    pageBinds.push(limit + 1);
  }
  const { results } = await db.prepare(sql).bind(...pageBinds).all<PhotoRow>();
  const page = results.slice(0, limit);
  let next: Cursor | null = null;
  if (results.length > limit) {
    const last = page[page.length - 1];
    next = match
      ? { kind: "offset", offset: (cursor?.kind === "offset" ? cursor.offset : 0) + limit }
      : { kind: "keyset", createdAt: last.created_at, id: last.id };
  }
  return { items: page.map(toPhoto), nextCursor: next ? encodeCursor(next) : null, total: totalRow?.n ?? 0 };
}

export async function listPhotoTags(db: D1Database, limit = 500): Promise<TagCount[]> {
  const { results } = await db
    .prepare(
      `SELECT j.value AS tag, count(*) AS count
       FROM photos p, json_each(p.tags) j
       WHERE j.type = 'text'
       GROUP BY j.value ORDER BY count DESC, tag ASC LIMIT ?`,
    )
    .bind(limit)
    .all<TagCount>();
  return results;
}

/** Validates an untrusted patch body into a PhotoPatch. */
export function parsePhotoPatch(body: Record<string, unknown>): PhotoPatch {
  const patch: PhotoPatch = {};
  if ("title" in body) {
    if (typeof body.title !== "string" || body.title.length > 300) throw badRequest("title must be a string (max 300)");
    patch.title = body.title.trim();
  }
  if ("notes" in body) {
    if (typeof body.notes !== "string" || body.notes.length > 10_000) throw badRequest("notes must be a string");
    patch.notes = body.notes;
  }
  if ("favorite" in body) {
    if (typeof body.favorite !== "boolean") throw badRequest("favorite must be a boolean");
    patch.favorite = body.favorite;
  }
  if ("tags" in body) {
    if (!Array.isArray(body.tags)) throw badRequest("tags must be an array of strings");
    patch.tags = normalizeTags(body.tags, 50);
  }
  for (const key of ["license", "attribution"] as const) {
    if (!(key in body)) continue;
    const v = body[key];
    if (v !== null && (typeof v !== "string" || v.length > 2000)) throw badRequest(`${key} must be a string or null`);
    patch[key] = v === "" ? null : (v as string | null);
  }
  return patch;
}

export async function updatePhoto(db: D1Database, id: string, patch: PhotoPatch): Promise<PhotoRow | null> {
  const sets: string[] = [];
  const binds: unknown[] = [];
  if (patch.title !== undefined) (sets.push("title = ?"), binds.push(patch.title));
  if (patch.notes !== undefined) (sets.push("notes = ?"), binds.push(patch.notes));
  if (patch.favorite !== undefined) (sets.push("favorite = ?"), binds.push(patch.favorite ? 1 : 0));
  if (patch.tags !== undefined) (sets.push("tags = ?"), binds.push(JSON.stringify(patch.tags)));
  if (patch.license !== undefined) (sets.push("license = ?"), binds.push(patch.license));
  if (patch.attribution !== undefined) (sets.push("attribution = ?"), binds.push(patch.attribution));
  if (sets.length > 0) {
    await db.prepare(`UPDATE photos SET ${sets.join(", ")} WHERE id = ?`).bind(...binds, id).run();
  }
  return getPhotoRow(db, id);
}

/** Deletes R2 objects then the row. Returns false if the id is unknown. */
export async function deletePhoto(env: Env, id: string): Promise<boolean> {
  const row = await getPhotoRow(env.DB, id);
  if (!row) return false;
  const keys = [row.original_key, row.preview_key, row.cutout_key].filter((k): k is string => !!k);
  await env.BUCKET.delete(keys);
  await env.DB.prepare("DELETE FROM photos WHERE id = ?").bind(id).run();
  return true;
}

/** Marks rows pending and enqueues tagging + subject detection. */
export async function queuePhotoAnalysis(env: Env, ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    await env.DB.batch(chunk.map((id) => env.DB.prepare("UPDATE photos SET status = 'pending', error = NULL WHERE id = ?").bind(id)));
    await env.ANALYSIS_QUEUE.sendBatch(chunk.map((id) => ({ body: { photoId: id } })));
  }
  return ids.length;
}

/* ------------------------------------------------------------------ */
/* Ingest                                                               */
/* ------------------------------------------------------------------ */

export interface NewPhoto {
  bytes: ArrayBuffer;
  contentType: string;
  filename: string;
  /** Optional downscaled copy (webp/jpeg/png <= 4 MB) for the grid and the AI. */
  preview?: ArrayBuffer | null;
  width?: number | null;
  height?: number | null;
  colors?: string[];
  source: PhotoSource;
  sourceUrl?: string | null;
  sourcePage?: string | null;
  license?: string | null;
  attribution?: string | null;
  title?: string | null;
  tags?: string[];
}

/** Stores a photo (dedup by SHA-256), queues analysis. */
export async function storePhoto(env: Env, input: NewPhoto): Promise<{ result: PhotoUploadResult; created: boolean }> {
  const sha256 = await sha256Hex(input.bytes);
  const existing = await getPhotoBySha(env.DB, sha256);
  if (existing) return { result: { photo: toPhoto(existing), duplicate: true }, created: false };

  const id = crypto.randomUUID();
  // Own prefix: thumbnails use originals/<sha>, and a shared key would let one library delete the other's file.
  const originalKey = `photos/originals/${sha256}.${extensionFor(input.contentType)}`;
  let previewKey: string | null = null;
  if (input.preview && input.preview.byteLength > 0) {
    const previewType = requireImage(input.preview, MAX_PREVIEW_BYTES, PREVIEW_TYPES);
    previewKey = `photos/previews/${id}.${previewType === "image/jpeg" ? "jpg" : extensionFor(previewType)}`;
    await env.BUCKET.put(previewKey, input.preview, { httpMetadata: { contentType: previewType } });
  }
  await env.BUCKET.put(originalKey, input.bytes, { httpMetadata: { contentType: input.contentType }, sha256 });

  const tags = normalizeTags(input.tags ?? [], 50);
  try {
    await env.DB.prepare(
      `INSERT INTO photos (id, sha256, original_key, preview_key, filename, content_type, width, height, bytes,
         source, source_url, source_page, license, attribution, title, tags, colors, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
    )
      .bind(
        id,
        sha256,
        originalKey,
        previewKey,
        input.filename.slice(0, 300),
        input.contentType,
        input.width ?? null,
        input.height ?? null,
        input.bytes.byteLength,
        input.source,
        input.sourceUrl ?? null,
        input.sourcePage ?? null,
        input.license ?? null,
        input.attribution ?? null,
        (input.title ?? "").slice(0, 300),
        JSON.stringify(tags),
        JSON.stringify(input.colors ?? []),
      )
      .run();
  } catch (err) {
    const raced = await getPhotoBySha(env.DB, sha256);
    if (previewKey) await env.BUCKET.delete(previewKey);
    if (raced) return { result: { photo: toPhoto(raced), duplicate: true }, created: false };
    throw err;
  }

  await env.ANALYSIS_QUEUE.send({ photoId: id });
  const row = await getPhotoRow(env.DB, id);
  if (!row) throw new Error("photo insert failed");
  return { result: { photo: toPhoto(row), duplicate: false }, created: true };
}

/* ------------------------------------------------------------------ */
/* Cutouts                                                              */
/* ------------------------------------------------------------------ */

/** Full-resolution RGBA PNGs of large photos are bigger than the 25 MB upload cap. */
export const MAX_CUTOUT_BYTES = 60 * 1024 * 1024;

/** Width/height and colour type from a PNG IHDR chunk; null if not a PNG. */
export function readPngHeader(bytes: Uint8Array): { width: number; height: number; colorType: number } | null {
  if (bytes.length < 26) return null;
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (!sig.every((b, i) => bytes[i] === b)) return null;
  if (String.fromCharCode(...bytes.subarray(12, 16)) !== "IHDR") return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20), colorType: bytes[25] };
}

/** Validates the `box` field of a cutout upload. */
export function parseCutoutBox(raw: unknown): PhotoBox {
  let value: unknown = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      throw badRequest("box must be JSON");
    }
  }
  const box = toPhotoBox(value);
  if (!box) throw badRequest("box must be a PhotoBox with label and x, y, width, height in 0–1");
  if (box.x + box.width > 1.0001 || box.y + box.height > 1.0001) throw badRequest("box extends outside the image");
  return box;
}

/** Stores a background-removed PNG for a photo, replacing any previous one. */
export async function saveCutout(env: Env, row: PhotoRow, png: ArrayBuffer, box: PhotoBox): Promise<PhotoRow> {
  if (png.byteLength > MAX_CUTOUT_BYTES) throw new HttpError(413, "cutout too large", `limit ${MAX_CUTOUT_BYTES / 1048576} MB`);
  const header = readPngHeader(new Uint8Array(png));
  if (!header) throw new HttpError(415, "cutout must be a PNG");
  // 4 = grey+alpha, 6 = RGBA. Palette PNGs with tRNS are possible but our client never makes them.
  if (header.colorType !== 4 && header.colorType !== 6) throw new HttpError(415, "cutout PNG must have an alpha channel");
  // Swapped sizes are fine: JPEG headers store the unrotated size, browsers apply EXIF rotation.
  const same = header.width === row.width && header.height === row.height;
  const swapped = header.width === row.height && header.height === row.width;
  if (row.width && row.height && !same && !swapped) {
    throw badRequest("cutout size must match the original", `expected ${row.width}×${row.height}, got ${header.width}×${header.height}`);
  }
  const key = `photos/cutouts/${row.id}.png`;
  await env.BUCKET.put(key, png, { httpMetadata: { contentType: "image/png" } });
  await env.DB.prepare(
    `UPDATE photos SET cutout_key = ?, cutout_box = ?, cutout_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
       width = coalesce(width, ?), height = coalesce(height, ?) WHERE id = ?`,
  )
    .bind(key, JSON.stringify(box), header.width, header.height, row.id)
    .run();
  const next = await getPhotoRow(env.DB, row.id);
  if (!next) throw new HttpError(404, "photo not found");
  return next;
}

export async function deleteCutout(env: Env, row: PhotoRow): Promise<PhotoRow> {
  if (row.cutout_key) await env.BUCKET.delete(row.cutout_key);
  await env.DB.prepare("UPDATE photos SET cutout_key = NULL, cutout_box = NULL, cutout_at = NULL WHERE id = ?").bind(row.id).run();
  const next = await getPhotoRow(env.DB, row.id);
  if (!next) throw new HttpError(404, "photo not found");
  return next;
}

import type { AnalysisStatus, LibraryStats, TagCount, Thumbnail, ThumbnailPatch } from "../../shared/api";
import { normalizeTags } from "./analysis";
import { type Cursor, decodeCursor, encodeCursor } from "./cursor";
import { buildFtsQuery } from "./fts";
import { badRequest } from "./http";
import { STATUSES, type ThumbnailRow, toThumbnail } from "./rows";

export interface SearchParams {
  q?: string;
  tag?: string;
  status?: AnalysisStatus;
  favorite?: boolean;
  cursor?: string | null;
  limit?: number;
}

export interface SearchResult {
  items: Thumbnail[];
  nextCursor: string | null;
  total: number;
}

/** bm25 weights per FTS column: description, ocr_text, tags, layout, filename, notes, video_title, channel. */
const BM25 = "bm25(thumbnails_fts, 2.0, 3.0, 3.0, 1.0, 0.5, 2.0, 2.0, 1.0)";

export async function getThumbnailRow(db: D1Database, id: string): Promise<ThumbnailRow | null> {
  return db.prepare("SELECT * FROM thumbnails WHERE id = ?").bind(id).first<ThumbnailRow>();
}

export async function getThumbnailBySha(db: D1Database, sha256: string): Promise<ThumbnailRow | null> {
  return db.prepare("SELECT * FROM thumbnails WHERE sha256 = ?").bind(sha256).first<ThumbnailRow>();
}

export async function searchThumbnails(db: D1Database, params: SearchParams): Promise<SearchResult> {
  const limit = Math.min(Math.max(Math.trunc(params.limit ?? 50) || 50, 1), 200);
  const match = params.q ? buildFtsQuery(params.q) : null;
  const where: string[] = [];
  const binds: unknown[] = [];
  if (match) {
    where.push("thumbnails_fts MATCH ?");
    binds.push(match);
  }
  if (params.tag) {
    where.push("EXISTS (SELECT 1 FROM json_each(t.tags) j WHERE j.value = ?)");
    binds.push(params.tag.trim().toLowerCase());
  }
  if (params.status) {
    where.push("t.status = ?");
    binds.push(params.status);
  }
  if (params.favorite) where.push("t.favorite = 1");

  const from = match ? "thumbnails_fts JOIN thumbnails t ON t.rowid = thumbnails_fts.rowid" : "thumbnails t";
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
    sql = `SELECT t.* FROM ${from} ${filter} ORDER BY ${BM25}, t.created_at DESC LIMIT ? OFFSET ?`;
    pageBinds.push(limit + 1, offset);
  } else {
    const pageWhere = [...where];
    if (cursor?.kind === "keyset") {
      pageWhere.push("(t.created_at < ? OR (t.created_at = ? AND t.id < ?))");
      pageBinds.push(cursor.createdAt, cursor.createdAt, cursor.id);
    }
    const pageFilter = pageWhere.length ? `WHERE ${pageWhere.join(" AND ")}` : "";
    sql = `SELECT t.* FROM ${from} ${pageFilter} ORDER BY t.created_at DESC, t.id DESC LIMIT ?`;
    pageBinds.push(limit + 1);
  }
  const { results } = await db.prepare(sql).bind(...pageBinds).all<ThumbnailRow>();
  const page = results.slice(0, limit);
  let next: Cursor | null = null;
  if (results.length > limit) {
    const last = page[page.length - 1];
    next = match
      ? { kind: "offset", offset: (cursor?.kind === "offset" ? cursor.offset : 0) + limit }
      : { kind: "keyset", createdAt: last.created_at, id: last.id };
  }
  return { items: page.map(toThumbnail), nextCursor: next ? encodeCursor(next) : null, total: totalRow?.n ?? 0 };
}

export async function listTags(db: D1Database, limit = 500): Promise<TagCount[]> {
  const { results } = await db
    .prepare(
      `SELECT j.value AS tag, count(*) AS count
       FROM thumbnails t, json_each(t.tags) j
       WHERE j.type = 'text'
       GROUP BY j.value ORDER BY count DESC, tag ASC LIMIT ?`,
    )
    .bind(limit)
    .all<TagCount>();
  return results;
}

export async function libraryStats(db: D1Database): Promise<LibraryStats> {
  const [byStatus, totals] = await db.batch<{ status?: string; n: number; favorites?: number; projects?: number }>([
    db.prepare("SELECT status, count(*) AS n FROM thumbnails GROUP BY status"),
    db.prepare(
      "SELECT (SELECT count(*) FROM thumbnails) AS n, (SELECT count(*) FROM thumbnails WHERE favorite = 1) AS favorites, (SELECT count(*) FROM projects) AS projects",
    ),
  ]);
  const counts = Object.fromEntries(STATUSES.map((s) => [s, 0])) as Record<AnalysisStatus, number>;
  for (const row of byStatus.results) {
    if (row.status && row.status in counts) counts[row.status as AnalysisStatus] = row.n;
  }
  const t = totals.results[0];
  return { total: t?.n ?? 0, byStatus: counts, favorites: t?.favorites ?? 0, projects: t?.projects ?? 0 };
}

/** Validates an untrusted patch body into a ThumbnailPatch. */
export function parseThumbnailPatch(body: Record<string, unknown>): ThumbnailPatch {
  const patch: ThumbnailPatch = {};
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
  for (const key of ["sourceUrl", "videoTitle", "channel"] as const) {
    if (!(key in body)) continue;
    const v = body[key];
    if (v !== null && (typeof v !== "string" || v.length > 2000)) throw badRequest(`${key} must be a string or null`);
    patch[key] = v === "" ? null : (v as string | null);
  }
  return patch;
}

export async function updateThumbnail(db: D1Database, id: string, patch: ThumbnailPatch): Promise<ThumbnailRow | null> {
  const sets: string[] = [];
  const binds: unknown[] = [];
  if (patch.notes !== undefined) (sets.push("notes = ?"), binds.push(patch.notes));
  if (patch.favorite !== undefined) (sets.push("favorite = ?"), binds.push(patch.favorite ? 1 : 0));
  if (patch.tags !== undefined) (sets.push("tags = ?"), binds.push(JSON.stringify(patch.tags)));
  if (patch.sourceUrl !== undefined) (sets.push("source_url = ?"), binds.push(patch.sourceUrl));
  if (patch.videoTitle !== undefined) (sets.push("video_title = ?"), binds.push(patch.videoTitle));
  if (patch.channel !== undefined) (sets.push("channel = ?"), binds.push(patch.channel));
  if (sets.length > 0) {
    await db.prepare(`UPDATE thumbnails SET ${sets.join(", ")} WHERE id = ?`).bind(...binds, id).run();
  }
  return getThumbnailRow(db, id);
}

/** Deletes R2 objects then the row. Returns false if the id is unknown. */
export async function deleteThumbnail(env: Env, id: string): Promise<boolean> {
  const row = await getThumbnailRow(env.DB, id);
  if (!row) return false;
  await env.BUCKET.delete([row.original_key, ...(row.preview_key ? [row.preview_key] : [])]);
  await env.DB.prepare("DELETE FROM thumbnails WHERE id = ?").bind(id).run();
  return true;
}

/** Marks rows pending and enqueues analysis. */
export async function queueAnalysis(env: Env, ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    await env.DB.batch(
      chunk.map((id) => env.DB.prepare("UPDATE thumbnails SET status = 'pending', error = NULL WHERE id = ?").bind(id)),
    );
    await env.ANALYSIS_QUEUE.sendBatch(chunk.map((id) => ({ body: { thumbnailId: id } })));
  }
  return ids.length;
}

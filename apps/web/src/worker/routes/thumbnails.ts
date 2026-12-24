import { Hono } from "hono";
import type { ThumbnailList } from "../../shared/api";
import { HttpError, type AppEnv, badRequest, isRecord, notFound, readJson } from "../lib/http";
import { MAX_UPLOAD_BYTES } from "../lib/images";
import { serveR2 } from "../lib/r2";
import { isStatus, toThumbnail } from "../lib/rows";
import {
  deleteThumbnail,
  getThumbnailRow,
  libraryStats,
  listTags,
  parseThumbnailPatch,
  queueAnalysis,
  searchThumbnails,
  updateThumbnail,
} from "../lib/thumbnails-repo";
import { ingestThumbnail } from "../lib/upload";

export const thumbnailRoutes = new Hono<AppEnv>();

thumbnailRoutes.get("/", async (c) => {
  const status = c.req.query("status");
  if (status && !isStatus(status)) throw badRequest("invalid status");
  const limit = Number.parseInt(c.req.query("limit") ?? "50", 10);
  const result: ThumbnailList = await searchThumbnails(c.env.DB, {
    q: c.req.query("q")?.slice(0, 500),
    tag: c.req.query("tag") || undefined,
    status: status && isStatus(status) ? status : undefined,
    favorite: ["1", "true"].includes(c.req.query("favorite") ?? ""),
    cursor: c.req.query("cursor"),
    limit: Number.isFinite(limit) ? limit : 50,
  });
  return c.json(result);
});

thumbnailRoutes.post("/", async (c) => {
  const declared = Number(c.req.header("content-length") ?? "0");
  // Original + preview + form overhead.
  if (declared > MAX_UPLOAD_BYTES + 5 * 1024 * 1024) throw new HttpError(413, "upload too large", "limit 25 MB");
  if (!(c.req.header("content-type") ?? "").includes("multipart/form-data")) {
    throw new HttpError(415, "expected multipart/form-data");
  }
  const form = await c.req.formData().catch(() => {
    throw badRequest("invalid multipart body");
  });
  const { result, created } = await ingestThumbnail(c.env, form);
  return c.json(result, created ? 201 : 200);
});

thumbnailRoutes.post("/analyze-pending", async (c) => {
  const { results } = await c.env.DB.prepare(
    "SELECT id FROM thumbnails WHERE status IN ('pending', 'failed') ORDER BY created_at LIMIT 1000",
  ).all<{ id: string }>();
  const queued = await queueAnalysis(c.env, results.map((r) => r.id));
  return c.json({ queued });
});

thumbnailRoutes.get("/:id", async (c) => {
  const row = await getThumbnailRow(c.env.DB, c.req.param("id"));
  if (!row) throw notFound("thumbnail not found");
  return c.json(toThumbnail(row));
});

thumbnailRoutes.patch("/:id", async (c) => {
  const body = await readJson(c, 64 * 1024);
  if (!isRecord(body)) throw badRequest("expected a JSON object");
  const row = await updateThumbnail(c.env.DB, c.req.param("id"), parseThumbnailPatch(body));
  if (!row) throw notFound("thumbnail not found");
  return c.json(toThumbnail(row));
});

thumbnailRoutes.delete("/:id", async (c) => {
  if (!(await deleteThumbnail(c.env, c.req.param("id")))) throw notFound("thumbnail not found");
  return c.json({ ok: true });
});

thumbnailRoutes.post("/:id/analyze", async (c) => {
  const id = c.req.param("id");
  if (!(await getThumbnailRow(c.env.DB, id))) throw notFound("thumbnail not found");
  await queueAnalysis(c.env, [id]);
  const row = await getThumbnailRow(c.env.DB, id);
  if (!row) throw notFound("thumbnail not found");
  return c.json(toThumbnail(row));
});

thumbnailRoutes.get("/:id/original", async (c) => {
  const row = await getThumbnailRow(c.env.DB, c.req.param("id"));
  if (!row) throw notFound("thumbnail not found");
  const res = await serveR2(c.env.BUCKET, row.original_key, c.req.raw, row.content_type);
  if (!res) throw notFound("image not found");
  return res;
});

thumbnailRoutes.get("/:id/preview", async (c) => {
  const row = await getThumbnailRow(c.env.DB, c.req.param("id"));
  if (!row) throw notFound("thumbnail not found");
  const res =
    (row.preview_key ? await serveR2(c.env.BUCKET, row.preview_key, c.req.raw) : null) ??
    (await serveR2(c.env.BUCKET, row.original_key, c.req.raw, row.content_type));
  if (!res) throw notFound("image not found");
  return res;
});

/** Library-wide aggregates mounted at /api. */
export const libraryRoutes = new Hono<AppEnv>();
libraryRoutes.get("/tags", async (c) => c.json(await listTags(c.env.DB)));
libraryRoutes.get("/stats", async (c) => c.json(await libraryStats(c.env.DB)));

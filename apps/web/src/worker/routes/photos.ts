import { Hono } from "hono";
import type { PhotoList, WebPhotoProvider } from "../../shared/api";
import { HttpError, type AppEnv, badRequest, isRecord, notFound, readJson } from "../lib/http";
import { MAX_UPLOAD_BYTES } from "../lib/images";
import { importPhoto, ingestPhotoForm, parseImportRequest } from "../lib/photo-ingest";
import {
  MAX_CUTOUT_BYTES,
  deleteCutout,
  deletePhoto,
  getPhotoRow,
  listPhotoTags,
  parseCutoutBox,
  parsePhotoPatch,
  queuePhotoAnalysis,
  saveCutout,
  searchPhotos,
  updatePhoto,
} from "../lib/photos-repo";
import { serveR2 } from "../lib/r2";
import { isStatus, toPhoto } from "../lib/rows";
import { searchWebPhotos } from "../lib/web-photos";

export const photoRoutes = new Hono<AppEnv>();

const truthy = (v: string | undefined) => ["1", "true"].includes(v ?? "");

photoRoutes.get("/", async (c) => {
  const status = c.req.query("status");
  if (status && !isStatus(status)) throw badRequest("invalid status");
  const limit = Number.parseInt(c.req.query("limit") ?? "50", 10);
  const result: PhotoList = await searchPhotos(c.env.DB, {
    q: c.req.query("q")?.slice(0, 500),
    tag: c.req.query("tag") || undefined,
    status: status && isStatus(status) ? status : undefined,
    favorite: truthy(c.req.query("favorite")),
    hasCutout: truthy(c.req.query("cutout")),
    cursor: c.req.query("cursor"),
    limit: Number.isFinite(limit) ? limit : 50,
  });
  return c.json(result);
});

photoRoutes.get("/tags", async (c) => c.json(await listPhotoTags(c.env.DB)));

photoRoutes.post("/", async (c) => {
  const declared = Number(c.req.header("content-length") ?? "0");
  if (declared > MAX_UPLOAD_BYTES + 5 * 1024 * 1024) throw new HttpError(413, "upload too large", "limit 25 MB");
  if (!(c.req.header("content-type") ?? "").includes("multipart/form-data")) {
    throw new HttpError(415, "expected multipart/form-data");
  }
  const form = await c.req.formData().catch(() => {
    throw badRequest("invalid multipart body");
  });
  const { result, created } = await ingestPhotoForm(c.env, form);
  return c.json(result, created ? 201 : 200);
});

photoRoutes.post("/import", async (c) => {
  const req = parseImportRequest(await readJson(c, 64 * 1024));
  const { result, created } = await importPhoto(c.env, req);
  return c.json(result, created ? 201 : 200);
});

photoRoutes.get("/:id", async (c) => {
  const row = await getPhotoRow(c.env.DB, c.req.param("id"));
  if (!row) throw notFound("photo not found");
  return c.json(toPhoto(row));
});

photoRoutes.patch("/:id", async (c) => {
  const body = await readJson(c, 64 * 1024);
  if (!isRecord(body)) throw badRequest("expected a JSON object");
  const row = await updatePhoto(c.env.DB, c.req.param("id"), parsePhotoPatch(body));
  if (!row) throw notFound("photo not found");
  return c.json(toPhoto(row));
});

photoRoutes.delete("/:id", async (c) => {
  if (!(await deletePhoto(c.env, c.req.param("id")))) throw notFound("photo not found");
  return c.json({ ok: true });
});

photoRoutes.post("/:id/analyze", async (c) => {
  const id = c.req.param("id");
  if (!(await getPhotoRow(c.env.DB, id))) throw notFound("photo not found");
  await queuePhotoAnalysis(c.env, [id]);
  const row = await getPhotoRow(c.env.DB, id);
  if (!row) throw notFound("photo not found");
  return c.json(toPhoto(row));
});

photoRoutes.put("/:id/cutout", async (c) => {
  const row = await getPhotoRow(c.env.DB, c.req.param("id"));
  if (!row) throw notFound("photo not found");
  if (Number(c.req.header("content-length") ?? "0") > MAX_CUTOUT_BYTES + 1024 * 1024) {
    throw new HttpError(413, "cutout too large", `limit ${MAX_CUTOUT_BYTES / 1048576} MB`);
  }
  const form = await c.req.formData().catch(() => {
    throw badRequest("expected multipart/form-data with 'file' and 'box'");
  });
  const file = form.get("file");
  if (!(file instanceof File)) throw badRequest("multipart field 'file' is required");
  const box = parseCutoutBox(form.get("box"));
  const next = await saveCutout(c.env, row, await file.arrayBuffer(), box);
  return c.json(toPhoto(next));
});

photoRoutes.delete("/:id/cutout", async (c) => {
  const row = await getPhotoRow(c.env.DB, c.req.param("id"));
  if (!row) throw notFound("photo not found");
  return c.json(toPhoto(await deleteCutout(c.env, row)));
});

photoRoutes.get("/:id/original", async (c) => {
  const row = await getPhotoRow(c.env.DB, c.req.param("id"));
  if (!row) throw notFound("photo not found");
  const res = await serveR2(c.env.BUCKET, row.original_key, c.req.raw, row.content_type);
  if (!res) throw notFound("image not found");
  return res;
});

photoRoutes.get("/:id/preview", async (c) => {
  const row = await getPhotoRow(c.env.DB, c.req.param("id"));
  if (!row) throw notFound("photo not found");
  const res =
    (row.preview_key ? await serveR2(c.env.BUCKET, row.preview_key, c.req.raw) : null) ??
    (await serveR2(c.env.BUCKET, row.original_key, c.req.raw, row.content_type));
  if (!res) throw notFound("image not found");
  return res;
});

photoRoutes.get("/:id/cutout", async (c) => {
  const row = await getPhotoRow(c.env.DB, c.req.param("id"));
  if (!row) throw notFound("photo not found");
  if (!row.cutout_key) throw notFound("this photo has no cutout yet");
  // The URL carries ?v=<cutout_at>, so the immutable cache is safe.
  const res = await serveR2(c.env.BUCKET, row.cutout_key, c.req.raw, "image/png");
  if (!res) throw notFound("cutout not found");
  return res;
});

/** GET /api/web-photos: search Openverse or Wikimedia Commons (nothing is stored). */
export const webPhotoRoutes = new Hono<AppEnv>();

webPhotoRoutes.get("/", async (c) => {
  const q = (c.req.query("q") ?? "").trim().slice(0, 200);
  if (!q) throw badRequest("q is required");
  const provider = (c.req.query("provider") ?? "openverse") as WebPhotoProvider;
  if (provider !== "openverse" && provider !== "wikimedia") throw badRequest("provider must be openverse or wikimedia");
  const page = Math.min(Math.max(Number.parseInt(c.req.query("page") ?? "1", 10) || 1, 1), 50);
  const result = await searchWebPhotos(q, provider, page);
  c.header("cache-control", "private, max-age=300");
  return c.json(result);
});

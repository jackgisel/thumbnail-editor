import { Hono } from "hono";
import { HttpError, type AppEnv, badRequest, notFound } from "../lib/http";
import { MAX_UPLOAD_BYTES, extensionFor } from "../lib/images";
import { serveR2 } from "../lib/r2";
import { requireImage } from "../lib/upload";

const KEY_PATTERN = /^[0-9a-f-]{36}\.(png|jpg|webp|gif|avif)$/;

/** Images placed into editor projects (not part of the reference library). */
export const uploadRoutes = new Hono<AppEnv>();

uploadRoutes.post("/", async (c) => {
  if (Number(c.req.header("content-length") ?? "0") > MAX_UPLOAD_BYTES + 1024 * 1024) {
    throw new HttpError(413, "upload too large", "limit 25 MB");
  }
  const form = await c.req.formData().catch(() => {
    throw badRequest("expected multipart/form-data with a 'file' field");
  });
  const file = form.get("file");
  if (!(file instanceof File)) throw badRequest("multipart field 'file' is required");
  const bytes = await file.arrayBuffer();
  const contentType = requireImage(bytes, MAX_UPLOAD_BYTES);
  if (contentType === "image/heic" || contentType === "image/heif") {
    throw new HttpError(415, "HEIC is not supported in the editor", "convert to PNG, JPEG or WebP");
  }
  const key = `${crypto.randomUUID()}.${extensionFor(contentType)}`;
  await c.env.BUCKET.put(`uploads/${key}`, bytes, { httpMetadata: { contentType } });
  return c.json({ url: `/api/uploads/${key}` }, 201);
});

uploadRoutes.get("/:key", async (c) => {
  const key = c.req.param("key");
  if (!KEY_PATTERN.test(key)) throw notFound();
  const res = await serveR2(c.env.BUCKET, `uploads/${key}`, c.req.raw);
  if (!res) throw notFound("upload not found");
  return res;
});

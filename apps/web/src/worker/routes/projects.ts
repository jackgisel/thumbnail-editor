import { Hono } from "hono";
import { HttpError, type AppEnv, notFound, readJson } from "../lib/http";
import {
  createProject,
  deleteProject,
  getProject,
  listProjects,
  updateProject,
  validateProjectFields,
} from "../lib/projects-repo";
import { serveR2 } from "../lib/r2";
import { toProjectSummary } from "../lib/rows";
import { requireImage } from "../lib/upload";

/** Editor documents are JSON layer lists; image layers reference URLs, not inline data. */
const MAX_DOCUMENT_BYTES = 2 * 1024 * 1024;
const MAX_PROJECT_PREVIEW_BYTES = 10 * 1024 * 1024;

export const projectRoutes = new Hono<AppEnv>();

projectRoutes.get("/", async (c) => c.json(await listProjects(c.env.DB)));

projectRoutes.post("/", async (c) => {
  const fields = validateProjectFields(await readJson(c, MAX_DOCUMENT_BYTES), true);
  return c.json(await createProject(c.env.DB, fields), 201);
});

projectRoutes.get("/:id", async (c) => {
  const project = await getProject(c.env.DB, c.req.param("id"));
  if (!project) throw notFound("project not found");
  return c.json(project);
});

projectRoutes.put("/:id", async (c) => {
  const fields = validateProjectFields(await readJson(c, MAX_DOCUMENT_BYTES), false);
  const project = await updateProject(c.env.DB, c.req.param("id"), fields);
  if (!project) throw notFound("project not found");
  return c.json(project);
});

projectRoutes.delete("/:id", async (c) => {
  if (!(await deleteProject(c.env, c.req.param("id")))) throw notFound("project not found");
  return c.json({ ok: true });
});

projectRoutes.put("/:id/preview", async (c) => {
  const id = c.req.param("id");
  if (Number(c.req.header("content-length") ?? "0") > MAX_PROJECT_PREVIEW_BYTES) {
    throw new HttpError(413, "preview too large", "limit 10 MB");
  }
  const exists = await c.env.DB.prepare("SELECT 1 AS ok FROM projects WHERE id = ?").bind(id).first();
  if (!exists) throw notFound("project not found");
  const bytes = await c.req.arrayBuffer();
  requireImage(bytes, MAX_PROJECT_PREVIEW_BYTES, new Set(["image/png"]));
  const key = `projects/${id}.png`;
  await c.env.BUCKET.put(key, bytes, { httpMetadata: { contentType: "image/png" } });
  const row = await c.env.DB.prepare(
    `UPDATE projects SET preview_key = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?
     RETURNING id, name, reference_ids, preview_key, created_at, updated_at`,
  )
    .bind(key, id)
    .first<Parameters<typeof toProjectSummary>[0]>();
  if (!row) throw notFound("project not found");
  return c.json({ previewUrl: toProjectSummary(row).previewUrl });
});

projectRoutes.get("/:id/preview", async (c) => {
  const row = await c.env.DB.prepare("SELECT preview_key FROM projects WHERE id = ?")
    .bind(c.req.param("id"))
    .first<{ preview_key: string | null }>();
  if (!row?.preview_key) throw notFound("preview not found");
  // Overwritten in place, so revalidate by ETag rather than caching forever.
  const res = await serveR2(c.env.BUCKET, row.preview_key, c.req.raw, "image/png", "private, no-cache");
  if (!res) throw notFound("preview not found");
  return res;
});

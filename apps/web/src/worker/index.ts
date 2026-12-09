import { Hono } from "hono";
import type { AnalysisJob } from "../shared/api";
import { handleAnalysisBatch } from "./lib/analyzer";
import { isAuthenticated, login, logout, requireAuth } from "./lib/auth";
import { type AppEnv, errorHandler } from "./lib/http";
import { handleMcpRequest } from "./mcp/server";
import { aiRoutes } from "./routes/ai";
import { photoRoutes, webPhotoRoutes } from "./routes/photos";
import { projectRoutes } from "./routes/projects";
import { libraryRoutes, thumbnailRoutes } from "./routes/thumbnails";
import { uploadRoutes } from "./routes/uploads";

const app = new Hono<AppEnv>();

app.onError(errorHandler);

app.get("/api/health", (c) => c.json({ ok: true }));

app.get("/api/auth/me", async (c) => c.json({ authenticated: await isAuthenticated(c) }));
app.post("/api/auth/login", async (c) => {
  const body = await c.req.json<{ token?: string }>().catch(() => ({ token: undefined }));
  if (!body.token || !(await login(c, body.token))) {
    return c.json({ error: "invalid token" }, 401);
  }
  return c.json({ authenticated: true });
});
app.post("/api/auth/logout", (c) => {
  logout(c);
  return c.json({ authenticated: false });
});

app.use("/api/*", requireAuth);
app.use("/mcp", requireAuth);
app.use("/mcp/*", requireAuth);

app.route("/api/thumbnails", thumbnailRoutes);
app.route("/api", libraryRoutes);
app.route("/api/projects", projectRoutes);
app.route("/api/uploads", uploadRoutes);
app.route("/api/ai", aiRoutes);
app.route("/api/photos", photoRoutes);
app.route("/api/web-photos", webPhotoRoutes);

app.all("/mcp", (c) => handleMcpRequest(c.req.raw, c.env));

app.notFound((c) => c.json({ error: "not found" }, 404));

export default {
  fetch: app.fetch,
  async queue(batch: MessageBatch<AnalysisJob>, env: Env) {
    await handleAnalysisBatch(batch, env);
  },
} satisfies ExportedHandler<Env, AnalysisJob>;

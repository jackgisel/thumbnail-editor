import { Hono } from "hono";
import { aiRoutes } from "./routes/ai";
import { assetRoutes } from "./routes/assets";
import { isAuthenticated, login, logout, requireAuth } from "./lib/auth";

const app = new Hono<{ Bindings: Env }>();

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

app.route("/api/ai", aiRoutes);
app.route("/api/assets", assetRoutes);

app.notFound((c) => c.json({ error: "not found" }, 404));

export default {
  fetch: app.fetch,
  // Placeholder consumer; the analysis pipeline replaces this.
  async queue(batch: MessageBatch<unknown>) {
    batch.ackAll();
  },
} satisfies ExportedHandler<Env>;

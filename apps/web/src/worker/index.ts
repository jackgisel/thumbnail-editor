import { Hono } from "hono";
import { aiRoutes } from "./routes/ai";
import { assetRoutes } from "./routes/assets";

const app = new Hono<{ Bindings: Env }>();

app.get("/api/health", (c) =>
  c.json({
    ok: true,
    service: "thumbnail-editor",
    bindings: {
      r2: Boolean(c.env.ASSETS),
      d1: Boolean(c.env.DB),
      ai: Boolean(c.env.AI),
      aiGatewayId: c.env.AI_GATEWAY_ID ?? "default",
    },
  }),
);

app.route("/api/ai", aiRoutes);
app.route("/api/assets", assetRoutes);

export default app;

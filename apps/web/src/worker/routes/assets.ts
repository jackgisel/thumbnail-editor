import { Hono } from "hono";

/**
 * Asset library + harvest stubs.
 * Follow-ups: ingest to R2, catalog in D1, vision harvest via AI Gateway.
 */
export const assetRoutes = new Hono<{ Bindings: Env }>();

assetRoutes.get("/", async (c) => {
  // Light touch on bindings so local/dev surfaces misconfig early.
  let objectCountHint: string | number = "unavailable";
  try {
    const listed = await c.env.ASSETS.list({ limit: 1 });
    objectCountHint = listed.truncated ? "1+" : 0;
  } catch {
    objectCountHint = "binding-error";
  }

  return c.json({
    status: "stub",
    storage: {
      r2Binding: "ASSETS",
      d1Binding: "DB",
      objectCountHint,
    },
    endpoints: [
      "GET /api/assets",
      "POST /api/assets/ingest",
      "POST /api/assets/harvest",
    ],
    assets: [],
  });
});

assetRoutes.post("/ingest", async (c) => {
  const contentType = c.req.header("content-type") ?? "";
  const body = contentType.includes("application/json")
    ? await c.req.json().catch(() => ({}))
    : { note: "multipart upload not parsed in stub" };

  return c.json(
    {
      status: "stub",
      note: "Store originals in R2; write metadata rows to D1",
      accepted: false,
      echo: body,
    },
    501,
  );
});

assetRoutes.post("/harvest", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  return c.json(
    {
      status: "stub",
      note: "Vision via AI Gateway → crop subjects → R2 pieces + D1 tags",
      accepted: false,
      echo: body,
      pieces: [],
    },
    501,
  );
});

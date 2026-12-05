import { Hono } from "hono";

/**
 * AI Gateway stubs for follow-up slices.
 * Real implementations should call `env.AI.run(..., { gateway: { id } })`.
 */
export const aiRoutes = new Hono<{ Bindings: Env }>();

aiRoutes.get("/", (c) =>
  c.json({
    status: "stub",
    gatewayId: c.env.AI_GATEWAY_ID ?? "default",
    endpoints: [
      "POST /api/ai/suggest-copy",
      "POST /api/ai/layout-ideas",
      "POST /api/ai/background",
    ],
  }),
);

aiRoutes.post("/suggest-copy", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  return c.json({
    status: "stub",
    note: "Wire to AI Gateway for title / CTA suggestions",
    gatewayId: c.env.AI_GATEWAY_ID ?? "default",
    echo: body,
    suggestions: [
      "Stop scrolling — this changes everything",
      "I tested it so you don't have to",
      "The setup nobody talks about",
    ],
  });
});

aiRoutes.post("/layout-ideas", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  return c.json({
    status: "stub",
    note: "Wire to AI Gateway for layout / composition ideas",
    gatewayId: c.env.AI_GATEWAY_ID ?? "default",
    echo: body,
    ideas: [
      { name: "Left text / right subject", confidence: 0.82 },
      { name: "Bold center stack", confidence: 0.74 },
      { name: "Bottom bar caption", confidence: 0.69 },
    ],
  });
});

aiRoutes.post("/background", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  return c.json({
    status: "stub",
    note: "Wire to AI Gateway / image models for fill helpers",
    gatewayId: c.env.AI_GATEWAY_ID ?? "default",
    echo: body,
    result: null,
  });
});

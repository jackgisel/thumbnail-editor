import { Hono } from "hono";
import {
  fallbackCopy,
  fallbackFills,
  fallbackLayouts,
  type CopySuggestion,
  type FillSuggestion,
  type LayoutIdea,
} from "../ai/fallbacks";
import { extractJson, runThroughGateway } from "../ai/gateway";

/**
 * AI assist routes — all model traffic goes through AI Gateway via `env.AI.run`.
 * When the AI binding is unavailable (local without remote auth), curated
 * fallbacks keep the editor UX usable.
 */
export const aiRoutes = new Hono<{ Bindings: Env }>();

aiRoutes.get("/", (c) =>
  c.json({
    status: "ready",
    gatewayId: c.env.AI_GATEWAY_ID ?? "default",
    aiBound: Boolean(c.env.AI),
    endpoints: [
      "POST /api/ai/suggest-copy",
      "POST /api/ai/layout-ideas",
      "POST /api/ai/background",
    ],
  }),
);

aiRoutes.post("/suggest-copy", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const topic = asString(body.topic) || asString(body.prompt) || "YouTube thumbnail";
  const currentText = asString(body.currentText);
  const gatewayId = c.env.AI_GATEWAY_ID ?? "default";

  try {
    const { text, model, logId } = await runThroughGateway(c.env, [
      {
        role: "system",
        content:
          "You write short YouTube thumbnail headlines. Reply with JSON only: " +
          '{"suggestions":[{"text":"...","tone":"..."}]} — 4 items, each text under 8 words, punchy, no hashtags.',
      },
      {
        role: "user",
        content: [
          `Topic: ${topic}`,
          currentText ? `Current headline: ${currentText}` : null,
          "Return JSON only.",
        ]
          .filter(Boolean)
          .join("\n"),
      },
    ]);

    const parsed = extractJson<{ suggestions?: CopySuggestion[] }>(text);
    const suggestions = normalizeCopy(parsed?.suggestions) ?? fallbackCopy(topic);

    return c.json({
      status: "ok",
      source: "ai-gateway",
      gatewayId,
      model,
      logId,
      suggestions,
    });
  } catch (error) {
    return c.json({
      status: "fallback",
      source: "local-fallback",
      gatewayId,
      reason: errorMessage(error),
      suggestions: fallbackCopy(topic),
    });
  }
});

aiRoutes.post("/layout-ideas", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const topic = asString(body.topic) || asString(body.prompt) || "general thumbnail";
  const gatewayId = c.env.AI_GATEWAY_ID ?? "default";
  const canvas = { width: 1280, height: 720 };

  try {
    const { text, model, logId } = await runThroughGateway(c.env, [
      {
        role: "system",
        content:
          "You design YouTube thumbnail layouts for a 1280x720 canvas. Reply with JSON only: " +
          '{"ideas":[{"id":"slug","name":"...","description":"...","confidence":0.0,' +
          '"patches":{"background":"#rrggbb","text":{"x":0,"y":0,"width":0,"height":0,"fontSize":72,"align":"left","fill":"#fff"},' +
          '"accent":{"x":0,"y":0,"width":0,"height":0,"fill":"#f97316"}}}]} — exactly 3 ideas. Coordinates in pixels.',
      },
      {
        role: "user",
        content: `Topic: ${topic}\nCanvas: ${canvas.width}x${canvas.height}\nReturn JSON only.`,
      },
    ]);

    const parsed = extractJson<{ ideas?: LayoutIdea[] }>(text);
    const ideas = normalizeLayouts(parsed?.ideas) ?? fallbackLayouts();

    return c.json({
      status: "ok",
      source: "ai-gateway",
      gatewayId,
      model,
      logId,
      ideas,
    });
  } catch (error) {
    return c.json({
      status: "fallback",
      source: "local-fallback",
      gatewayId,
      reason: errorMessage(error),
      ideas: fallbackLayouts(),
    });
  }
});

aiRoutes.post("/background", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const mood =
    asString(body.mood) || asString(body.prompt) || asString(body.topic) || "studio";
  const gatewayId = c.env.AI_GATEWAY_ID ?? "default";

  try {
    const { text, model, logId } = await runThroughGateway(c.env, [
      {
        role: "system",
        content:
          "You pick thumbnail color fills. Reply with JSON only: " +
          '{"fills":[{"id":"slug","name":"...","description":"...","background":"#rrggbb","textFill":"#rrggbb","accentFill":"#rrggbb"}]} — 3 options, hex colors only.',
      },
      {
        role: "user",
        content: `Mood / brief: ${mood}\nReturn JSON only.`,
      },
    ]);

    const parsed = extractJson<{ fills?: FillSuggestion[] }>(text);
    const fills = normalizeFills(parsed?.fills) ?? fallbackFills(mood);

    return c.json({
      status: "ok",
      source: "ai-gateway",
      gatewayId,
      model,
      logId,
      fills,
    });
  } catch (error) {
    return c.json({
      status: "fallback",
      source: "local-fallback",
      gatewayId,
      reason: errorMessage(error),
      fills: fallbackFills(mood),
    });
  }
});

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

function normalizeCopy(value: CopySuggestion[] | undefined): CopySuggestion[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const cleaned = value
    .map((item) => ({
      text: asString(item?.text),
      tone: asString(item?.tone) || "neutral",
    }))
    .filter((item) => item.text.length > 0)
    .slice(0, 6);
  return cleaned.length ? cleaned : null;
}

function normalizeLayouts(value: LayoutIdea[] | undefined): LayoutIdea[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const cleaned = value
    .map((idea, index) => ({
      id: asString(idea?.id) || `idea-${index + 1}`,
      name: asString(idea?.name) || `Layout ${index + 1}`,
      description: asString(idea?.description),
      confidence:
        typeof idea?.confidence === "number" && Number.isFinite(idea.confidence)
          ? Math.min(1, Math.max(0, idea.confidence))
          : 0.7,
      patches: idea?.patches ?? {},
    }))
    .slice(0, 5);
  return cleaned.length ? cleaned : null;
}

function normalizeFills(value: FillSuggestion[] | undefined): FillSuggestion[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const cleaned = value
    .map((fill, index) => ({
      id: asString(fill?.id) || `fill-${index + 1}`,
      name: asString(fill?.name) || `Fill ${index + 1}`,
      description: asString(fill?.description),
      background: asHex(fill?.background) || "#0f172a",
      textFill: asHex(fill?.textFill) || "#f8fafc",
      accentFill: asHex(fill?.accentFill) || "#f97316",
    }))
    .slice(0, 5);
  return cleaned.length ? cleaned : null;
}

function asHex(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed : null;
}

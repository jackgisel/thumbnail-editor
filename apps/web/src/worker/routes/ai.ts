import { Hono } from "hono";
import { HttpError, type AppEnv, badRequest, isRecord, readJson, stringArray } from "../lib/http";
import { errorMessage, isTransientAiError } from "../lib/ai";
import { type CopyReference, suggestCopy } from "../lib/copy";
import { toThumbnail, type ThumbnailRow } from "../lib/rows";
import { modelConfig, r2ImageResolver, runChat, runDetect } from "../lib/models";
import type { AiChatRequest, AiMessage, AiRole } from "../../shared/api";

export const aiRoutes = new Hono<AppEnv>();

aiRoutes.post("/suggest-copy", async (c) => {
  const body = await readJson(c, 16 * 1024);
  if (!isRecord(body) || typeof body.topic !== "string" || !body.topic.trim()) throw badRequest("topic is required");
  const topic = body.topic.trim().slice(0, 500);
  const ids = body.referenceIds === undefined ? [] : stringArray(body.referenceIds, "referenceIds", 20, 100).slice(0, 8);

  let references: CopyReference[] = [];
  if (ids.length) {
    const { results } = await c.env.DB.prepare(
      `SELECT * FROM thumbnails WHERE status = 'ready' AND id IN (${ids.map(() => "?").join(",")})`,
    )
      .bind(...ids)
      .all<ThumbnailRow>();
    references = results.map(toThumbnail).map((t) => ({
      ocrText: t.ocrText,
      layout: t.layout,
      whyItWorks: t.analysis?.whyItWorks ?? "",
    }));
  }

  try {
    return c.json({ suggestions: await suggestCopy(c.env, topic, references) });
  } catch (err) {
    if (isTransientAiError(err)) throw new HttpError(503, "AI is busy, try again shortly", errorMessage(err));
    throw new HttpError(502, "AI request failed", errorMessage(err));
  }
});

aiRoutes.get("/models", (c) => c.json(modelConfig()));

const ROLES: AiRole[] = ["planner", "vision", "detect"];

function parseMessages(value: unknown): AiMessage[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 60) throw badRequest("messages must be a non-empty array");
  return value.map((m, i) => {
    if (!isRecord(m) || !["system", "user", "assistant"].includes(String(m.role))) throw badRequest(`messages[${i}].role is invalid`);
    if (typeof m.content === "string") return { role: m.role as AiMessage["role"], content: m.content };
    if (!Array.isArray(m.content)) throw badRequest(`messages[${i}].content must be a string or array`);
    const parts = m.content.map((p, j) => {
      if (isRecord(p) && p.type === "text" && typeof p.text === "string") return { type: "text" as const, text: p.text };
      if (isRecord(p) && p.type === "image_url" && isRecord(p.image_url) && typeof p.image_url.url === "string") {
        return { type: "image_url" as const, image_url: { url: p.image_url.url } };
      }
      throw badRequest(`messages[${i}].content[${j}] is invalid`);
    });
    return { role: m.role as AiMessage["role"], content: parts };
  });
}

function aiFailure(err: unknown): HttpError {
  const msg = errorMessage(err);
  if (/not allowed|cannot read images|image url|image not found|too large/.test(msg)) return badRequest(msg);
  if (isTransientAiError(err)) return new HttpError(503, "AI is busy, try again shortly", msg);
  return new HttpError(502, "AI request failed", msg);
}

aiRoutes.post("/chat", async (c) => {
  // Images are usually data URIs of rendered thumbnails (a few hundred KB each).
  const body = await readJson(c, 12 * 1024 * 1024);
  if (!isRecord(body)) throw badRequest("expected a JSON object");
  const role = body.role === undefined ? undefined : String(body.role);
  if (role !== undefined && !ROLES.includes(role as AiRole)) throw badRequest("role is invalid");
  const req: AiChatRequest = {
    model: typeof body.model === "string" ? body.model : undefined,
    role: role as AiRole | undefined,
    messages: parseMessages(body.messages),
    schema: isRecord(body.schema) ? body.schema : undefined,
    maxTokens: typeof body.maxTokens === "number" ? body.maxTokens : undefined,
    temperature: typeof body.temperature === "number" ? body.temperature : undefined,
    reasoning: body.reasoning === true,
  };
  try {
    return c.json(await runChat(c.env, req, r2ImageResolver(c.env)));
  } catch (err) {
    throw aiFailure(err);
  }
});

aiRoutes.post("/detect", async (c) => {
  const body = await readJson(c, 12 * 1024 * 1024);
  if (!isRecord(body) || typeof body.image !== "string") throw badRequest("image is required");
  const target = typeof body.target === "string" && body.target.trim() ? body.target.trim().slice(0, 100) : "face";
  try {
    return c.json({ boxes: await runDetect(c.env, body.image, target, r2ImageResolver(c.env)) });
  } catch (err) {
    throw aiFailure(err);
  }
});

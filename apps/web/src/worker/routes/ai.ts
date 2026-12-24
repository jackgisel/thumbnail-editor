import { Hono } from "hono";
import { HttpError, type AppEnv, badRequest, isRecord, readJson, stringArray } from "../lib/http";
import { errorMessage, isTransientAiError } from "../lib/ai";
import { type CopyReference, suggestCopy } from "../lib/copy";
import { toThumbnail, type ThumbnailRow } from "../lib/rows";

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

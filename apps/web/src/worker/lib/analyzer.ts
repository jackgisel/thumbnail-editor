import type { AnalysisJob, ThumbnailAnalysis } from "../../shared/api";
import { VISION_MODEL, errorMessage, isTransientAiError, responseOf, responseToObject, withGateway } from "./ai";
import { ANALYSIS_JSON_SCHEMA, ANALYSIS_SYSTEM_PROMPT, ANALYSIS_USER_PROMPT, normalizeAnalysis } from "./analysis";
import { toBase64 } from "./images";
import { PermanentPhotoError, analyzePhoto } from "./photo-analysis";
import { getThumbnailRow } from "./thumbnails-repo";
import { stringList, type ThumbnailRow } from "./rows";

/** Images above this are not sent to the vision model (no resizing is available in Workers). */
const MAX_MODEL_IMAGE_BYTES = 10 * 1024 * 1024;
/** Total delivery attempts: 1 + max_retries (5) from wrangler.jsonc. */
export const MAX_ATTEMPTS = 6;

/** Failure that retrying will not fix (bad image, unparseable output). */
export class PermanentAnalysisError extends Error {}

export async function runVisionModel(env: Env, dataUri: string, measuredColors: string[] = []): Promise<ThumbnailAnalysis> {
  const colorHint = measuredColors.length
    ? ` Dominant colours measured from the pixels, most prominent first: ${measuredColors.join(", ")}. Use these exact hex values in colors and in the recreate steps (pick the closest one for each element).`
    : "";
  const messages = [
    { role: "system", content: ANALYSIS_SYSTEM_PROMPT },
    {
      role: "user",
      content: [
        { type: "text", text: ANALYSIS_USER_PROMPT + colorHint },
        { type: "image_url", image_url: { url: dataUri } },
      ],
    },
  ];
  const output = await withGateway(env, (options) =>
    env.AI.run(
      VISION_MODEL,
      {
        messages,
        max_tokens: 1800,
        temperature: 0.2,
        response_format: { type: "json_schema", json_schema: ANALYSIS_JSON_SCHEMA },
      },
      options,
    ),
  );
  const analysis = normalizeAnalysis(responseToObject(responseOf(output)));
  if (!analysis) {
    const preview = String(responseOf(output) ?? "").slice(0, 200);
    throw new PermanentAnalysisError(`model returned no usable analysis: ${preview}`);
  }
  return analysis;
}

async function loadImage(env: Env, row: ThumbnailRow): Promise<string> {
  const key = row.preview_key ?? row.original_key;
  const obj = await env.BUCKET.get(key);
  if (!obj) throw new PermanentAnalysisError(`image missing from storage (${key})`);
  if (obj.size > MAX_MODEL_IMAGE_BYTES) {
    throw new PermanentAnalysisError(
      `image is ${(obj.size / 1048576).toFixed(1)} MB and has no preview; re-import with the CLI to generate one`,
    );
  }
  const type = obj.httpMetadata?.contentType ?? row.content_type;
  const bytes = new Uint8Array(await obj.arrayBuffer());
  return `data:${type};base64,${toBase64(bytes)}`;
}

/** Keeps tags the user added by hand when replacing the AI tags. */
function mergeTags(row: ThumbnailRow, next: string[]): string[] {
  const parse = (s: string | null): string[] => {
    try {
      const v: unknown = JSON.parse(s ?? "[]");
      return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
    } catch {
      return [];
    }
  };
  let previousAi: string[] = [];
  try {
    const prev: unknown = row.analysis ? JSON.parse(row.analysis) : null;
    if (prev && typeof prev === "object" && "tags" in prev && Array.isArray(prev.tags)) previousAi = prev.tags as string[];
  } catch {
    previousAi = [];
  }
  const manual = parse(row.tags).filter((t) => !previousAi.includes(t));
  return [...new Set([...next, ...manual])];
}

export async function analyzeThumbnail(env: Env, id: string): Promise<"ready" | "missing"> {
  const row = await getThumbnailRow(env.DB, id);
  if (!row) return "missing";
  await env.DB.prepare("UPDATE thumbnails SET status = 'analyzing', error = NULL WHERE id = ?").bind(id).run();
  const dataUri = await loadImage(env, row);
  // Colors measured from pixels at upload beat the model's guesses.
  const measured = stringList(row.colors);
  const modelAnalysis = await runVisionModel(env, dataUri, measured);
  const analysis = measured.length > 0 ? { ...modelAnalysis, colors: measured } : modelAnalysis;
  await env.DB.prepare(
    `UPDATE thumbnails SET status = 'ready', error = NULL, description = ?, ocr_text = ?, tags = ?, colors = ?,
       layout = ?, analysis = ?, model = ?, analyzed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?`,
  )
    .bind(
      analysis.description,
      analysis.ocrText,
      JSON.stringify(mergeTags(row, analysis.tags)),
      JSON.stringify(analysis.colors),
      analysis.layout,
      JSON.stringify(analysis),
      VISION_MODEL,
      id,
    )
    .run();
  return "ready";
}

export type AnalysisTarget = { kind: "thumbnail" | "photo"; id: string };

/** Which record a queue message is about; null for malformed messages. */
export function routeJob(body: unknown): AnalysisTarget | null {
  if (!body || typeof body !== "object") return null;
  const job = body as AnalysisJob;
  if (typeof job.thumbnailId === "string" && job.thumbnailId) return { kind: "thumbnail", id: job.thumbnailId };
  if (typeof job.photoId === "string" && job.photoId) return { kind: "photo", id: job.photoId };
  return null;
}

const TABLE: Record<AnalysisTarget["kind"], "thumbnails" | "photos"> = { thumbnail: "thumbnails", photo: "photos" };

async function markFailed(env: Env, target: AnalysisTarget, error: string): Promise<void> {
  await env.DB.prepare(`UPDATE ${TABLE[target.kind]} SET status = 'failed', error = ? WHERE id = ?`)
    .bind(error.slice(0, 500), target.id)
    .run();
}

async function handleMessage(env: Env, message: Message<AnalysisJob>): Promise<void> {
  const target = routeJob(message.body);
  if (!target) {
    message.ack();
    return;
  }
  const { id } = target;
  try {
    if (target.kind === "photo") await analyzePhoto(env, id);
    else await analyzeThumbnail(env, id);
    message.ack();
  } catch (err) {
    const msg = errorMessage(err);
    const permanent = err instanceof PermanentAnalysisError || err instanceof PermanentPhotoError;
    const transient = !permanent && isTransientAiError(err);
    if (transient && message.attempts < MAX_ATTEMPTS) {
      console.warn(`${target.kind} analysis ${id} attempt ${message.attempts} failed (transient), retrying:`, msg);
      await env.DB.prepare(`UPDATE ${TABLE[target.kind]} SET status = 'pending', error = ? WHERE id = ?`)
        .bind(`retrying: ${msg}`.slice(0, 500), id)
        .run();
      message.retry({ delaySeconds: Math.min(30 * 2 ** (message.attempts - 1), 600) });
      return;
    }
    console.error(`${target.kind} analysis ${id} failed:`, msg);
    await markFailed(env, target, msg);
    message.ack();
  }
}

export async function handleAnalysisBatch(batch: MessageBatch<AnalysisJob>, env: Env): Promise<void> {
  await Promise.all(batch.messages.map((m) => handleMessage(env, m)));
}

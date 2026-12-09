import type { AiChatRequest, AiChatResponse, AiContentPart, AiMessage, AiModelConfig, AiRole, PhotoBox } from "../../shared/api";
import { errorMessage, responseOf, responseToObject, withGateway } from "./ai";
import { toBase64 } from "./images";

/**
 * Open-weight models the thumbnail harness may call through /api/ai/chat.
 * Every entry here is a model whose weights are public; the ids are Workers AI
 * catalog ids. Change the defaults here, not in callers.
 */
export const AI_MODELS: AiModelConfig["models"] = [
  { id: "@cf/google/gemma-4-26b-a4b-it", label: "Gemma 4 26B (vision)", vision: true, roles: ["planner", "vision"] },
  { id: "@cf/meta/llama-4-scout-17b-16e-instruct", label: "Llama 4 Scout (vision)", vision: true, roles: ["planner", "vision"] },
  { id: "@cf/mistralai/mistral-small-3.1-24b-instruct", label: "Mistral Small 3.1 (vision)", vision: true, roles: ["planner", "vision"] },
  { id: "@cf/qwen/qwen3.8-27b", label: "Qwen 3.8 27B", vision: false, roles: ["planner"] },
  { id: "@cf/zai-org/glm-5.3", label: "GLM 5.3", vision: false, roles: ["planner"] },
  { id: "@cf/openai/gpt-oss-120b", label: "gpt-oss 120B", vision: false, roles: ["planner"] },
  { id: "@cf/moondream/moondream3.1-9B-A2B", label: "Moondream 3.1 (detect)", vision: true, roles: ["detect"] },
];

export const AI_DEFAULTS: Record<AiRole, string> = {
  planner: "@cf/google/gemma-4-26b-a4b-it",
  vision: "@cf/google/gemma-4-26b-a4b-it",
  detect: "@cf/moondream/moondream3.1-9B-A2B",
};

const THINKING_MODELS = new Set([
  "@cf/google/gemma-4-26b-a4b-it",
  "@cf/qwen/qwen3.8-27b",
  "@cf/zai-org/glm-5.3",
]);

export function modelConfig(): AiModelConfig {
  return { defaults: AI_DEFAULTS, models: AI_MODELS };
}

export function resolveModel(model: string | undefined, role: AiRole): string {
  if (!model) return AI_DEFAULTS[role];
  const entry = AI_MODELS.find((m) => m.id === model);
  if (!entry) throw new Error(`model ${model} is not allowed`);
  return entry.id;
}

/** Largest image the proxy will inline for a model call. */
const MAX_INLINE_IMAGE = 8 * 1024 * 1024;

/**
 * Turn a same-origin `/api/...` image path into a data URI by reading it from
 * R2 through `resolve`. Data URIs and https URLs pass through.
 */
export type ImageResolver = (path: string) => Promise<{ bytes: Uint8Array; contentType: string } | null>;

async function inlineImage(url: string, resolve: ImageResolver): Promise<string> {
  if (url.startsWith("data:") || /^https:/i.test(url)) return url;
  if (!url.startsWith("/api/")) throw new Error(`image url must be a data URI or /api/ path (got ${url.slice(0, 60)})`);
  const found = await resolve(url);
  if (!found) throw new Error(`image not found: ${url}`);
  if (found.bytes.byteLength > MAX_INLINE_IMAGE) throw new Error(`image too large for the model: ${url}`);
  return `data:${found.contentType};base64,${toBase64(found.bytes)}`;
}

async function inlineMessages(messages: AiMessage[], resolve: ImageResolver): Promise<AiMessage[]> {
  return Promise.all(
    messages.map(async (m) => {
      if (typeof m.content === "string") return m;
      const parts: AiContentPart[] = await Promise.all(
        m.content.map(async (p) =>
          p.type === "image_url" ? { type: "image_url" as const, image_url: { url: await inlineImage(p.image_url.url, resolve) } } : p,
        ),
      );
      return { ...m, content: parts };
    }),
  );
}

/** Text of a chat completion in either Workers AI shape (`response` or OpenAI `choices`). */
export function completionText(output: unknown): string {
  const r = responseOf(output);
  if (typeof r === "string") return r;
  if (r && typeof r === "object") return JSON.stringify(r);
  if (output && typeof output === "object" && "choices" in output) {
    const choices = (output as { choices?: { message?: { content?: unknown } }[] }).choices;
    const content = choices?.[0]?.message?.content;
    if (typeof content === "string") return content;
  }
  return "";
}

function completionJson(output: unknown): Record<string, unknown> | null {
  const r = responseOf(output);
  if (r && typeof r === "object" && !Array.isArray(r)) return r as Record<string, unknown>;
  const text = completionText(output);
  return text ? responseToObject(text) : null;
}

export async function runChat(env: Env, req: AiChatRequest, resolve: ImageResolver): Promise<AiChatResponse> {
  const role = req.role ?? "planner";
  const model = resolveModel(req.model, role);
  const entry = AI_MODELS.find((m) => m.id === model);
  const hasImages = req.messages.some((m) => typeof m.content !== "string" && m.content.some((p) => p.type === "image_url"));
  if (hasImages && !entry?.vision) throw new Error(`${model} cannot read images`);
  const messages = await inlineMessages(req.messages, resolve);
  const inputs: Record<string, unknown> = {
    messages,
    max_tokens: Math.min(Math.max(req.maxTokens ?? 2000, 16), 8000),
    temperature: Math.min(Math.max(req.temperature ?? 0.4, 0), 1.5),
  };
  // Reasoning models (Gemma 4, GLM, Qwen) spend the token budget thinking
  // unless told not to; the harness asks for short structured answers.
  if (THINKING_MODELS.has(model)) inputs.chat_template_kwargs = { enable_thinking: req.reasoning === true };
  if (req.schema) inputs.response_format = { type: "json_schema", json_schema: req.schema };
  const output = await withGateway(env, (options) =>
    // Model ids come from the allowlist above; the binding's per-model input
    // types don't cover a runtime-chosen id.
    (env.AI.run as (m: string, i: unknown, o?: AiOptions) => Promise<unknown>)(model, inputs, options),
  );
  const result = await readOutput(output);
  return { model, text: completionText(result), json: req.schema ? completionJson(result) : null };
}

/** Some models answer with a stream of JSON (or SSE) instead of an object. */
export async function readOutput(output: unknown): Promise<unknown> {
  if (!(output instanceof ReadableStream)) return output;
  const text = await new Response(output).text();
  try {
    return JSON.parse(text);
  } catch {
    // Server-sent events: keep the last JSON payload.
    const payloads = text
      .split("\n")
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trim())
      .filter((l) => l && l !== "[DONE]");
    for (let i = payloads.length - 1; i >= 0; i--) {
      try {
        return JSON.parse(payloads[i]);
      } catch {
        // keep looking
      }
    }
    throw new Error(`unreadable model output: ${text.slice(0, 200)}`);
  }
}

/** Moondream box output: { objects: [{ x_min, y_min, x_max, y_max }] } in 0–1. */
export function parseDetectBoxes(output: unknown, label: string): PhotoBox[] {
  const root = (output && typeof output === "object" && "result" in output ? (output as { result: unknown }).result : output) as
    | { objects?: unknown }
    | null;
  const objects = root && typeof root === "object" && Array.isArray(root.objects) ? root.objects : [];
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  const boxes: PhotoBox[] = [];
  for (const o of objects) {
    if (!o || typeof o !== "object") continue;
    const { x_min, y_min, x_max, y_max } = o as Record<string, unknown>;
    if ([x_min, y_min, x_max, y_max].some((v) => typeof v !== "number" || !Number.isFinite(v))) continue;
    const x0 = clamp(x_min as number);
    const y0 = clamp(y_min as number);
    const x1 = clamp(x_max as number);
    const y1 = clamp(y_max as number);
    if (x1 - x0 <= 0.005 || y1 - y0 <= 0.005) continue;
    boxes.push({ label, x: x0, y: y0, width: x1 - x0, height: y1 - y0 });
  }
  return boxes;
}

/** Locate objects ("face", "person", "microphone") with Moondream. */
export async function runDetect(env: Env, image: string, target: string, resolve: ImageResolver): Promise<PhotoBox[]> {
  const dataUri = await inlineImage(image, resolve);
  // Without stream: false this model answers with a "processing" event and no result.
  const output = await withGateway(env, (options) =>
    (env.AI.run as (m: string, i: unknown, o?: AiOptions) => Promise<unknown>)(
      AI_DEFAULTS.detect,
      { task: "detect", image: dataUri, target, max_objects: 20, stream: false },
      options,
    ),
  );
  const result = await readOutput(output);
  try {
    return parseDetectBoxes(result, target);
  } catch (err) {
    throw new Error(`detect output unreadable: ${errorMessage(err)}`);
  }
}

/** Resolves /api/thumbnails/:id/(preview|original), /api/photos/:id/(original|preview|cutout) and /api/uploads/:key from R2. */
export function r2ImageResolver(env: Env): ImageResolver {
  return async (path) => {
    const clean = path.split("?")[0];
    let key: string | null = null;
    let m: RegExpMatchArray | null;
    if ((m = clean.match(/^\/api\/uploads\/([0-9a-f-]{36}\.(?:png|jpg|webp|gif|avif))$/))) key = `uploads/${m[1]}`;
    else if ((m = clean.match(/^\/api\/thumbnails\/([^/]+)\/(preview|original)$/))) {
      const row = await env.DB.prepare("SELECT original_key, preview_key FROM thumbnails WHERE id = ?")
        .bind(m[1])
        .first<{ original_key: string; preview_key: string | null }>();
      key = row ? (m[2] === "preview" ? (row.preview_key ?? row.original_key) : row.original_key) : null;
    } else if ((m = clean.match(/^\/api\/photos\/([^/]+)\/(preview|original|cutout)$/))) {
      const row = await env.DB.prepare("SELECT original_key, preview_key, cutout_key FROM photos WHERE id = ?")
        .bind(m[1])
        .first<{ original_key: string; preview_key: string | null; cutout_key: string | null }>();
      if (row) key = m[2] === "preview" ? (row.preview_key ?? row.original_key) : m[2] === "cutout" ? row.cutout_key : row.original_key;
    } else if ((m = clean.match(/^\/api\/projects\/([^/]+)\/preview$/))) {
      const row = await env.DB.prepare("SELECT preview_key FROM projects WHERE id = ?").bind(m[1]).first<{ preview_key: string | null }>();
      key = row?.preview_key ?? null;
    }
    if (!key) return null;
    const obj = await env.BUCKET.get(key);
    if (!obj) return null;
    return { bytes: new Uint8Array(await obj.arrayBuffer()), contentType: obj.httpMetadata?.contentType ?? "image/png" };
  };
}

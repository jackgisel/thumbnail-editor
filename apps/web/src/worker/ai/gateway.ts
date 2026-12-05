/** Default Workers AI text model routed through AI Gateway. */
export const DEFAULT_TEXT_MODEL = "@cf/meta/llama-3.1-8b-instruct";

export type GatewayRunResult = {
  text: string;
  model: string;
  gatewayId: string;
  logId: string | null;
};

/**
 * Call Workers AI with every request pinned to AI Gateway.
 * Keys stay on the Worker — clients only hit `/api/ai/*`.
 */
export async function runThroughGateway(
  env: Env,
  messages: Array<{ role: string; content: string }>,
  options?: { model?: string; maxTokens?: number },
): Promise<GatewayRunResult> {
  if (!env.AI) {
    throw new Error("AI binding is not configured");
  }

  const gatewayId = env.AI_GATEWAY_ID || "default";
  const model = options?.model ?? DEFAULT_TEXT_MODEL;

  // Model ids are Cloudflare catalog strings; cast keeps us independent of generated Ai types.
  const result = await env.AI.run(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    model as any,
    {
      messages,
      max_tokens: options?.maxTokens ?? 512,
    },
    {
      gateway: {
        id: gatewayId,
        skipCache: false,
      },
    },
  );

  const text = extractText(result);
  const logId =
    typeof env.AI.aiGatewayLogId === "string" ? env.AI.aiGatewayLogId : null;

  return { text, model, gatewayId, logId };
}

export function extractText(result: unknown): string {
  if (typeof result === "string") return result;
  if (!result || typeof result !== "object") return "";

  const record = result as Record<string, unknown>;
  if (typeof record.response === "string") return record.response;
  if (typeof record.text === "string") return record.text;

  // OpenAI-compat / chat completion shapes from some gateway routes
  const choices = record.choices;
  if (Array.isArray(choices) && choices[0] && typeof choices[0] === "object") {
    const choice = choices[0] as Record<string, unknown>;
    const message = choice.message;
    if (message && typeof message === "object") {
      const content = (message as Record<string, unknown>).content;
      if (typeof content === "string") return content;
    }
    if (typeof choice.text === "string") return choice.text;
  }

  return JSON.stringify(result);
}

/** Pull the first JSON object/array out of a model reply (handles fences). */
export function extractJson<T>(text: string): T | null {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced?.[1] ?? trimmed).trim();

  try {
    return JSON.parse(candidate) as T;
  } catch {
    const startObj = candidate.indexOf("{");
    const startArr = candidate.indexOf("[");
    const start =
      startObj === -1
        ? startArr
        : startArr === -1
          ? startObj
          : Math.min(startObj, startArr);
    if (start < 0) return null;
    const opener = candidate[start];
    const closer = opener === "[" ? "]" : "}";
    const end = candidate.lastIndexOf(closer);
    if (end <= start) return null;
    try {
      return JSON.parse(candidate.slice(start, end + 1)) as T;
    } catch {
      return null;
    }
  }
}

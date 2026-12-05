import { extractJsonObject } from "./json-extract";

export const VISION_MODEL = "@cf/meta/llama-4-scout-17b-16e-instruct";
export const TEXT_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

/** Set once the gateway rejects a call for gateway reasons, so later calls in this isolate go direct. */
let gatewayDisabled = false;

/**
 * Runs `call` through AI Gateway (for logs, caching and analytics) and falls
 * back to a direct Workers AI call if the gateway itself fails.
 */
export async function withGateway<T>(env: Env, call: (options?: AiOptions) => Promise<T>): Promise<T> {
  const id = env.AI_GATEWAY_ID;
  if (!id || gatewayDisabled) return call();
  try {
    return await call({ gateway: { id } });
  } catch (err) {
    if (isTransientAiError(err)) throw err;
    if (/gateway/i.test(errorMessage(err))) gatewayDisabled = true;
    console.warn("AI gateway call failed, retrying direct:", errorMessage(err));
    return call();
  }
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Rate limits, capacity and network errors that are worth retrying later.
 * 3040 = capacity exceeded, 3036 = daily allocation used, 3007/3008 timeouts.
 */
export function isTransientAiError(err: unknown): boolean {
  const status = typeof err === "object" && err !== null && "status" in err ? Number(err.status) : NaN;
  if (status === 429 || status >= 500) return true;
  return /\b(429|3040|3036|3007|3008)\b|(status|code|http)\D{0,3}5\d\d\b|rate.?limit|capacity|timed? ?out|timeout|overloaded|temporar|network|unavailable|ECONNRESET/i.test(
    errorMessage(err),
  );
}

/** Model output is a string, or an already-parsed object in JSON mode. */
export function responseToObject(response: unknown): Record<string, unknown> | null {
  if (typeof response === "object" && response !== null && !Array.isArray(response)) {
    return response as Record<string, unknown>;
  }
  if (typeof response === "string") return extractJsonObject(response);
  return null;
}

export function responseOf(output: unknown): unknown {
  if (typeof output === "object" && output !== null && "response" in output) {
    return (output as { response: unknown }).response;
  }
  return undefined;
}

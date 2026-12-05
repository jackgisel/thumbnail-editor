import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { ApiError } from "../../shared/api";

export type AppEnv = { Bindings: Env };
export type AppContext = Context<AppEnv>;

/** Thrown from handlers; rendered as a JSON ApiError by `errorHandler`. */
export class HttpError extends Error {
  constructor(
    readonly status: ContentfulStatusCode,
    message: string,
    readonly detail?: string,
  ) {
    super(message);
  }
}

export const badRequest = (message: string, detail?: string) => new HttpError(400, message, detail);
export const notFound = (what = "not found") => new HttpError(404, what);

export function errorHandler(err: Error, c: Context): Response {
  if (err instanceof HttpError) {
    const body: ApiError = { error: err.message, ...(err.detail ? { detail: err.detail } : {}) };
    return c.json(body, err.status);
  }
  if (err instanceof HTTPException) {
    const status = err.status as ContentfulStatusCode;
    return c.json<ApiError>({ error: err.message || "request failed" }, status);
  }
  console.error("unhandled error", err);
  return c.json<ApiError>({ error: "internal error", detail: err.message }, 500);
}

/** Reads and parses a JSON body, enforcing a byte limit. */
export async function readJson(c: AppContext, maxBytes: number): Promise<unknown> {
  const declared = Number(c.req.header("content-length") ?? "0");
  if (declared > maxBytes) throw new HttpError(413, "request body too large", `limit ${maxBytes} bytes`);
  const text = await c.req.text();
  if (text.length > maxBytes) throw new HttpError(413, "request body too large", `limit ${maxBytes} bytes`);
  if (!text.trim()) throw badRequest("expected a JSON body");
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw badRequest("invalid JSON body");
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function optionalString(obj: Record<string, unknown>, key: string, max = 2000): string | null | undefined {
  const v = obj[key];
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v !== "string") throw badRequest(`${key} must be a string`);
  if (v.length > max) throw badRequest(`${key} is too long`, `max ${max} characters`);
  return v;
}

export function stringArray(value: unknown, key: string, maxItems = 100, maxLen = 200): string[] {
  if (!Array.isArray(value)) throw badRequest(`${key} must be an array of strings`);
  if (value.length > maxItems) throw badRequest(`${key} has too many items`);
  return value.map((v) => {
    if (typeof v !== "string" || v.length > maxLen) throw badRequest(`${key} must be an array of strings`);
    return v;
  });
}

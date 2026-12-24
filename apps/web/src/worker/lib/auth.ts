import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";

export const SESSION_COOKIE = "te_session";
const SESSION_MAX_AGE = 60 * 60 * 24 * 90; // 90 days

type AppEnv = { Bindings: Env };

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function sessionValue(env: Env): Promise<string> {
  return hmacHex(env.OWNER_TOKEN, "te-session:v1");
}

export function bearerOk(c: Context<AppEnv>): boolean {
  const header = c.req.header("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return Boolean(match && c.env.OWNER_TOKEN && timingSafeEqual(match[1].trim(), c.env.OWNER_TOKEN));
}

export async function isAuthenticated(c: Context<AppEnv>): Promise<boolean> {
  if (!c.env.OWNER_TOKEN) return false;
  if (bearerOk(c)) return true;
  const cookie = getCookie(c, SESSION_COOKIE);
  return Boolean(cookie && timingSafeEqual(cookie, await sessionValue(c.env)));
}

/** Rejects unauthenticated requests. Fails closed when OWNER_TOKEN is unset. */
export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!(await isAuthenticated(c))) {
    return c.json({ error: "unauthorized" }, 401);
  }
  await next();
};

export async function login(c: Context<AppEnv>, token: string): Promise<boolean> {
  if (!c.env.OWNER_TOKEN || !timingSafeEqual(token.trim(), c.env.OWNER_TOKEN)) return false;
  setCookie(c, SESSION_COOKIE, await sessionValue(c.env), {
    httpOnly: true,
    secure: new URL(c.req.url).protocol === "https:",
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
  return true;
}

export function logout(c: Context<AppEnv>): void {
  deleteCookie(c, SESSION_COOKIE, { path: "/" });
}

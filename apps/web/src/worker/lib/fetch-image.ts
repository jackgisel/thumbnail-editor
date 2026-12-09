import { HttpError, badRequest } from "./http";
import { MAX_UPLOAD_BYTES } from "./images";
import { requireImage } from "./upload";

/** Descriptive, contact-free User-Agent (Wikimedia rejects generic ones). */
export const IMPORT_USER_AGENT = "ThumbnailEditorPhotoImporter/1.0 (personal thumbnail tool; Cloudflare Worker)";
export const MAX_REDIRECTS = 3;

function ipv4Parts(host: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.every((p) => p <= 255) ? parts : null;
}

function isPrivateIpv4([a, b]: number[]): boolean {
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

function isPrivateIpv6(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, "").toLowerCase();
  if (h === "::" || h === "::1") return true;
  // IPv4-mapped / translated: ::ffff:a.b.c.d or ::ffff:7f00:1
  if (h.startsWith("::ffff:") || h.startsWith("64:ff9b:")) return true;
  const first = Number.parseInt(h.split(":")[0] || "0", 16);
  if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link local
  if ((first & 0xff00) === 0xff00) return true; // multicast
  return false;
}

/**
 * Validates a URL the Worker is asked to download: http(s) only, no
 * credentials, no private, loopback or link-local hosts. Returns the parsed URL.
 * Hostnames that merely resolve to private addresses are not caught here;
 * Workers' fetch cannot reach the owner's network anyway.
 */
export function checkImportUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw badRequest("url is not a valid URL");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw badRequest("url must be http or https");
  if (url.username || url.password) throw badRequest("url must not contain credentials");
  if (url.port && !["80", "443"].includes(url.port)) throw badRequest("url must use the default port");
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host) throw badRequest("url has no host");
  const blocked =
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".lan") ||
    host.endsWith(".home.arpa") ||
    (host.startsWith("[") ? isPrivateIpv6(host) : false) ||
    (() => {
      const v4 = ipv4Parts(host);
      return v4 ? isPrivateIpv4(v4) : false;
    })() ||
    // A bare name without a dot (intranet host).
    (!host.includes(".") && !host.startsWith("["));
  if (blocked) throw badRequest("url points to a private or local address");
  return url;
}

/** Reads a body stream, aborting once it exceeds `maxBytes`. */
export async function readCapped(body: ReadableStream<Uint8Array> | null, maxBytes: number): Promise<ArrayBuffer> {
  if (!body) return new ArrayBuffer(0);
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new HttpError(413, "image too large", `limit ${Math.round(maxBytes / 1048576)} MB`);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out.buffer;
}

export interface FetchedImage {
  bytes: ArrayBuffer;
  contentType: string;
  /** Final URL after redirects. */
  url: string;
}

/**
 * Downloads an image from the public internet with SSRF checks on every hop,
 * a redirect limit, a streaming size cap and magic-byte sniffing.
 */
export async function fetchImage(
  raw: string,
  opts: { maxBytes?: number; allowed?: Set<string>; fetcher?: typeof fetch } = {},
): Promise<FetchedImage> {
  const maxBytes = opts.maxBytes ?? MAX_UPLOAD_BYTES;
  const doFetch = opts.fetcher ?? fetch;
  let url = checkImportUrl(raw);
  for (let hop = 0; ; hop++) {
    let res: Response;
    try {
      res = await doFetch(url.toString(), {
        redirect: "manual",
        headers: { "user-agent": IMPORT_USER_AGENT, accept: "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8" },
        signal: AbortSignal.timeout(20_000),
      });
    } catch (err) {
      throw new HttpError(502, "could not download the image", err instanceof Error ? err.message : String(err));
    }
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      await res.body?.cancel().catch(() => {});
      if (!location) throw new HttpError(502, "redirect without a location");
      if (hop >= MAX_REDIRECTS) throw new HttpError(502, "too many redirects", `limit ${MAX_REDIRECTS}`);
      url = checkImportUrl(new URL(location, url).toString());
      continue;
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw new HttpError(502, "could not download the image", `${url.hostname} answered HTTP ${res.status}`);
    }
    const declared = Number(res.headers.get("content-length") ?? "0");
    if (declared > maxBytes) {
      await res.body?.cancel().catch(() => {});
      throw new HttpError(413, "image too large", `limit ${Math.round(maxBytes / 1048576)} MB`);
    }
    const bytes = await readCapped(res.body, maxBytes);
    const contentType = requireImage(bytes, maxBytes, opts.allowed);
    return { bytes, contentType, url: url.toString() };
  }
}

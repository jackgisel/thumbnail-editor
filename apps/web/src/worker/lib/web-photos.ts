import type { WebPhoto, WebPhotoList, WebPhotoProvider } from "../../shared/api";
import { IMPORT_USER_AGENT } from "./fetch-image";
import { HttpError } from "./http";
import { MAX_UPLOAD_BYTES } from "./images";

/** Openverse allows at most 20 per page for anonymous requests. */
export const WEB_PAGE_SIZE = 20;
const IMPORTABLE_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);
const IMPORTABLE_EXT = new Set(["jpg", "jpeg", "png", "webp"]);

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Plain text from an HTML fragment (Wikimedia Artist/Credit fields). */
export function stripHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code: string) => {
      if (code[0] === "#") {
        const n = code[1].toLowerCase() === "x" ? Number.parseInt(code.slice(2), 16) : Number.parseInt(code.slice(1), 10);
        return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
      }
      return ENTITIES[code.toLowerCase()] ?? m;
    })
    .replace(/\s+/g, " ")
    .trim();
}

/** Drops utm_* tracking parameters Wikimedia appends to file URLs. */
export function stripTracking(raw: string): string {
  try {
    const url = new URL(raw);
    for (const key of [...url.searchParams.keys()]) if (key.startsWith("utm_")) url.searchParams.delete(key);
    return url.toString();
  } catch {
    return raw;
  }
}

/* ------------------------------------------------------------------ */
/* Openverse                                                            */
/* ------------------------------------------------------------------ */

interface OpenverseResult {
  title?: string | null;
  url?: string | null;
  thumbnail?: string | null;
  foreign_landing_url?: string | null;
  creator?: string | null;
  license?: string | null;
  license_version?: string | null;
  source?: string | null;
  provider?: string | null;
  filetype?: string | null;
  filesize?: number | null;
  width?: number | null;
  height?: number | null;
  mature?: boolean;
}

interface OpenversePayload {
  page?: number;
  page_count?: number;
  results?: OpenverseResult[];
}

/** "by-sa" + "2.0" → "CC BY-SA 2.0"; "cc0" → "CC0 1.0"; "pdm" → "Public Domain Mark 1.0". */
export function openverseLicense(code: string | null | undefined, version: string | null | undefined): string {
  const c = (code ?? "").toLowerCase();
  const v = version ? ` ${version}` : "";
  if (!c) return "Unknown license";
  if (c === "cc0") return `CC0${v || " 1.0"}`;
  if (c === "pdm") return `Public Domain Mark${v || " 1.0"}`;
  return `CC ${c.toUpperCase()}${v}`;
}

export function normalizeOpenverse(payload: unknown, page: number): WebPhotoList {
  const p = (payload && typeof payload === "object" ? payload : {}) as OpenversePayload;
  const items: WebPhoto[] = [];
  for (const r of Array.isArray(p.results) ? p.results : []) {
    if (!r || typeof r.url !== "string" || !/^https?:\/\//.test(r.url)) continue;
    if (r.mature) continue;
    if (r.filetype && !IMPORTABLE_EXT.has(r.filetype.toLowerCase())) continue;
    if (typeof r.filesize === "number" && r.filesize > MAX_UPLOAD_BYTES) continue;
    const title = (r.title ?? "").trim() || "Untitled";
    const source = r.source || r.provider;
    const creator = (r.creator ?? "").trim();
    items.push({
      provider: "openverse",
      title,
      thumbnailUrl: r.thumbnail || r.url,
      url: r.url,
      sourcePage: r.foreign_landing_url || r.url,
      license: openverseLicense(r.license, r.license_version),
      attribution: [creator ? `${creator}` : "Unknown creator", source ? `via ${source}` : ""].filter(Boolean).join(" "),
      width: typeof r.width === "number" ? r.width : null,
      height: typeof r.height === "number" ? r.height : null,
    });
  }
  const pageCount = typeof p.page_count === "number" ? p.page_count : 0;
  return { items, provider: "openverse", page, hasMore: page < pageCount };
}

/* ------------------------------------------------------------------ */
/* Wikimedia Commons                                                    */
/* ------------------------------------------------------------------ */

interface CommonsMetaValue {
  value?: unknown;
}

interface CommonsImageInfo {
  url?: string;
  thumburl?: string;
  descriptionurl?: string;
  width?: number;
  height?: number;
  size?: number;
  mime?: string;
  extmetadata?: Record<string, CommonsMetaValue | undefined>;
}

interface CommonsPage {
  title?: string;
  index?: number;
  imageinfo?: CommonsImageInfo[];
}

interface CommonsPayload {
  continue?: Record<string, unknown>;
  query?: { pages?: CommonsPage[] | Record<string, CommonsPage> };
}

function metaText(meta: CommonsImageInfo["extmetadata"], key: string): string {
  const v = meta?.[key]?.value;
  return typeof v === "string" ? stripHtml(v) : "";
}

export function normalizeWikimedia(payload: unknown, page: number): WebPhotoList {
  const p = (payload && typeof payload === "object" ? payload : {}) as CommonsPayload;
  const rawPages = p.query?.pages ?? [];
  const pages = (Array.isArray(rawPages) ? rawPages : Object.values(rawPages)).slice();
  // Generator results come back keyed by page id; `index` is the search rank.
  pages.sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  const items: WebPhoto[] = [];
  for (const pg of pages) {
    const info = pg.imageinfo?.[0];
    if (!info?.url || !info.mime || !IMPORTABLE_MIME.has(info.mime)) continue;
    // Very large originals import as Commons' 1920px rendition (a standard width; others are refused) instead of being skipped.
    const big = (typeof info.size === "number" && info.size > MAX_UPLOAD_BYTES) || (info.width ?? 0) > 3000;
    const scaled = big ? commonsThumb(info.thumburl, IMPORT_WIDTH) : null;
    if (big && !scaled) continue;
    const meta = info.extmetadata;
    const fileTitle = (pg.title ?? "").replace(/^File:/, "").replace(/\.[a-z0-9]+$/i, "");
    const title = metaText(meta, "ObjectName") || fileTitle || "Untitled";
    const artist = metaText(meta, "Artist");
    items.push({
      provider: "wikimedia",
      title: title.slice(0, 300),
      thumbnailUrl: stripTracking(info.thumburl || info.url),
      url: stripTracking(scaled ?? info.url),
      sourcePage: info.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(pg.title ?? "")}`,
      license: metaText(meta, "LicenseShortName") || "See file page",
      attribution: (artist || "Unknown author").slice(0, 500) + " via Wikimedia Commons",
      width: typeof info.width === "number" ? (scaled ? IMPORT_WIDTH : info.width) : null,
      height: typeof info.height === "number" ? (scaled && info.width ? Math.round((info.height * IMPORT_WIDTH) / info.width) : info.height) : null,
    });
  }
  return { items, provider: "wikimedia", page, hasMore: !!p.continue };
}

/** Width of the Commons rendition imported in place of a very large original. */
export const IMPORT_WIDTH = 1920;

/**
 * Commons thumbnail URL at another width: ".../thumb/a/ab/F.jpg/640px-F.jpg"
 * → ".../thumb/a/ab/F.jpg/1920px-F.jpg". Null when the URL isn't a thumb.
 */
export function commonsThumb(thumbUrl: string | undefined, width: number): string | null {
  if (!thumbUrl || !/\/thumb\//.test(thumbUrl)) return null;
  const next = thumbUrl.replace(/\/(\d+)px-([^/?#]+)(?=[?#]|$)/, `/${width}px-$2`);
  return next === thumbUrl ? null : next;
}

/* ------------------------------------------------------------------ */
/* Search                                                               */
/* ------------------------------------------------------------------ */

export function openverseSearchUrl(q: string, page: number): string {
  const sp = new URLSearchParams({
    q,
    page: String(page),
    page_size: String(WEB_PAGE_SIZE),
    // Thumbnails are commercial and edited: only licenses that allow both.
    license_type: "commercial,modification",
    mature: "false",
  });
  return `https://api.openverse.org/v1/images/?${sp}`;
}

export function wikimediaSearchUrl(q: string, page: number): string {
  const sp = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    generator: "search",
    gsrsearch: `${q} filetype:bitmap`,
    gsrnamespace: "6",
    gsrlimit: String(WEB_PAGE_SIZE),
    gsroffset: String((page - 1) * WEB_PAGE_SIZE),
    prop: "imageinfo",
    iiprop: "url|size|mime|extmetadata",
    iiurlwidth: "640",
    iiextmetadatafilter: "LicenseShortName|Artist|ObjectName|LicenseUrl",
    origin: "*",
  });
  return `https://commons.wikimedia.org/w/api.php?${sp}`;
}

export async function searchWebPhotos(
  q: string,
  provider: WebPhotoProvider,
  page: number,
  fetcher: typeof fetch = fetch,
): Promise<WebPhotoList> {
  const url = provider === "openverse" ? openverseSearchUrl(q, page) : wikimediaSearchUrl(q, page);
  let res: Response;
  try {
    res = await fetcher(url, {
      headers: { "user-agent": IMPORT_USER_AGENT, accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    throw new HttpError(502, `${provider} search failed`, err instanceof Error ? err.message : String(err));
  }
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 200);
    if (res.status === 429) throw new HttpError(503, `${provider} is rate limiting searches, try again shortly`, detail);
    throw new HttpError(502, `${provider} search failed`, `HTTP ${res.status} ${detail}`.trim());
  }
  const payload: unknown = await res.json().catch(() => null);
  return provider === "openverse" ? normalizeOpenverse(payload, page) : normalizeWikimedia(payload, page);
}

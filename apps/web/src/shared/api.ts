/**
 * API contract shared by the Worker (src/worker), the React app (src/react-app),
 * the CLI importer (scripts/) and the MCP server. Change it deliberately: all
 * three sides compile against it.
 *
 * Auth: every /api/* route except /api/health and /api/auth/* requires either
 *   - the `te_session` HttpOnly cookie (browser, set by POST /api/auth/login), or
 *   - `Authorization: Bearer <OWNER_TOKEN>` (CLI, Claude Code, MCP).
 * /mcp requires the Bearer token. Image URLs below are same-origin, so <img>
 * tags authenticate through the cookie.
 *
 * Routes
 *   GET    /api/health                       -> { ok: true }
 *   GET    /api/auth/me                      -> { authenticated: boolean }
 *   POST   /api/auth/login   LoginRequest    -> { authenticated: true } + Set-Cookie (401 on bad token)
 *   POST   /api/auth/logout                  -> { authenticated: false } + clears cookie
 *
 *   GET    /api/thumbnails?q=&tag=&status=&favorite=1&cursor=&limit=  -> ThumbnailList
 *   POST   /api/thumbnails  multipart/form-data:
 *            file (required, image/*), preview (optional webp/jpeg <= ~640px wide),
 *            width, height, source_url, video_title, channel, notes   -> UploadResult
 *          Duplicate files (same SHA-256) return the existing record with duplicate: true.
 *   GET    /api/thumbnails/:id               -> Thumbnail
 *   PATCH  /api/thumbnails/:id   ThumbnailPatch -> Thumbnail
 *   DELETE /api/thumbnails/:id               -> { ok: true }
 *   POST   /api/thumbnails/:id/analyze       -> Thumbnail (re-queues AI analysis)
 *   POST   /api/thumbnails/analyze-pending   -> { queued: number } (re-queues pending/failed)
 *   GET    /api/thumbnails/:id/original      -> image bytes (Cache-Control private)
 *   GET    /api/thumbnails/:id/preview       -> image bytes (falls back to original)
 *   GET    /api/tags                         -> TagCount[]
 *   GET    /api/stats                        -> LibraryStats
 *
 *   GET    /api/projects                     -> ProjectSummary[]
 *   POST   /api/projects   ProjectInput      -> Project
 *   GET    /api/projects/:id                 -> Project
 *   PUT    /api/projects/:id  ProjectInput   -> Project
 *   DELETE /api/projects/:id                 -> { ok: true }
 *   PUT    /api/projects/:id/preview  body: image/png bytes -> { previewUrl }
 *   GET    /api/projects/:id/preview         -> image/png
 *
 *   POST   /api/uploads   multipart file     -> { url } (images placed in projects; served at /api/uploads/:key)
 *   GET    /api/uploads/:key                 -> image bytes
 *
 *   POST   /api/ai/suggest-copy  { topic, referenceIds? } -> { suggestions: string[] }
 *   GET    /api/ai/models                    -> AiModelConfig (open-weight models the harness may use)
 *   POST   /api/ai/chat   AiChatRequest      -> AiChatResponse (LLM proxy, models restricted to AiModelConfig)
 *   POST   /api/ai/detect { image, target }  -> { boxes: PhotoBox[] } (Moondream detect on a data URI or same-origin URL)
 *
 *   Photo library: source photos used to build thumbnails (people, objects,
 *   backgrounds). Separate from the reference library above.
 *   GET    /api/photos?q=&tag=&cursor=&limit=&favorite=1&cutout=1  -> PhotoList
 *          (cutout=1: only photos with a background-removed cutout)
 *   GET    /api/photos/tags                  -> TagCount[] (photo library tags)
 *   POST   /api/photos  multipart/form-data:
 *            file (required), preview (optional webp/jpeg <= ~640px), width, height,
 *            title, tags (JSON string[]), source_url, source_page, license, attribution -> PhotoUploadResult
 *   POST   /api/photos/import  PhotoImportRequest -> PhotoUploadResult (Worker downloads the URL,
 *          plus previewUrl when given; http(s) only, public hosts, <= 3 redirects, 25 MB)
 *   GET    /api/photos/:id                   -> Photo
 *   PATCH  /api/photos/:id   PhotoPatch      -> Photo
 *   DELETE /api/photos/:id                   -> { ok: true }
 *   POST   /api/photos/:id/analyze           -> Photo (re-queues tagging + subject detection)
 *   PUT    /api/photos/:id/cutout  multipart: file (PNG with alpha), box (JSON PhotoBox of the opaque area) -> Photo
 *   DELETE /api/photos/:id/cutout            -> Photo
 *   GET    /api/photos/:id/original | /preview | /cutout -> image bytes
 *   GET    /api/web-photos?q=&provider=&page= -> WebPhotoList (Openverse / Wikimedia Commons search, no import)
 *
 * Errors: non-2xx responses are JSON ApiError.
 */

import type { Document } from "@thumbnail-editor/editor-core";

export type AnalysisStatus = "pending" | "analyzing" | "ready" | "failed";

export interface ThumbnailAnalysis {
  description: string;
  /** Visible text in the thumbnail, verbatim. */
  ocrText: string;
  tags: string[];
  /** Dominant colors as #rrggbb. */
  colors: string[];
  /** Short composition label, e.g. "face left, big text right". */
  layout: string;
  /** Why the thumbnail works: hooks, contrast, emotion, curiosity gap. */
  whyItWorks: string;
  /** Concrete, reusable recipe for recreating the idea. */
  recreate: string;
  emotion?: string;
  hasFace?: boolean;
  textWordCount?: number;
}

export interface Thumbnail {
  id: string;
  sha256: string;
  filename: string;
  contentType: string;
  width: number | null;
  height: number | null;
  bytes: number;
  sourceUrl: string | null;
  videoTitle: string | null;
  channel: string | null;
  notes: string;
  favorite: boolean;
  status: AnalysisStatus;
  error: string | null;
  description: string;
  ocrText: string;
  tags: string[];
  colors: string[];
  layout: string;
  analysis: ThumbnailAnalysis | null;
  model: string | null;
  createdAt: string;
  analyzedAt: string | null;
  /** Same-origin URLs, e.g. /api/thumbnails/:id/preview */
  previewUrl: string;
  originalUrl: string;
}

export interface ThumbnailList {
  items: Thumbnail[];
  nextCursor: string | null;
  total: number;
}

export interface UploadResult {
  thumbnail: Thumbnail;
  duplicate: boolean;
}

export type ThumbnailPatch = Partial<
  Pick<Thumbnail, "notes" | "favorite" | "tags" | "sourceUrl" | "videoTitle" | "channel">
>;

export interface TagCount {
  tag: string;
  count: number;
}

export interface LibraryStats {
  total: number;
  byStatus: Record<AnalysisStatus, number>;
  favorites: number;
  projects: number;
}

export interface ProjectSummary {
  id: string;
  name: string;
  referenceIds: string[];
  previewUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Project extends ProjectSummary {
  document: Document;
}

export interface ProjectInput {
  name: string;
  document: Document;
  referenceIds?: string[];
}

export interface LoginRequest {
  token: string;
}

export interface ApiError {
  error: string;
  detail?: string;
}

/** Message body for the ANALYSIS_QUEUE. Exactly one id is set. */
export interface AnalysisJob {
  thumbnailId?: string;
  photoId?: string;
}

/* ------------------------------------------------------------------ */
/* Photo library                                                        */
/* ------------------------------------------------------------------ */

/** A labelled region as fractions (0–1) of the image. */
export interface PhotoBox {
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export type PhotoSource = "upload" | "web";

export interface Photo {
  id: string;
  sha256: string;
  filename: string;
  contentType: string;
  width: number | null;
  height: number | null;
  bytes: number;
  source: PhotoSource;
  /** Direct image URL it was downloaded from (web imports). */
  sourceUrl: string | null;
  /** Human page for the image (Wikimedia file page, Openverse landing page). */
  sourcePage: string | null;
  license: string | null;
  attribution: string | null;
  title: string;
  notes: string;
  favorite: boolean;
  status: AnalysisStatus;
  error: string | null;
  /** AI caption: who/what is in the photo, expression, setting. */
  description: string;
  tags: string[];
  /** Dominant colors as #rrggbb. */
  colors: string[];
  /** Detected faces ("face") and people ("person"), fractions of the image. */
  subjects: PhotoBox[];
  /** e.g. "shocked", "smiling", "serious"; empty when there is no face. */
  expression: string;
  /** Background-removed PNG (same pixel size as the original), if made. */
  cutoutUrl: string | null;
  /** Opaque area of the cutout, fractions of the image. */
  cutoutBox: PhotoBox | null;
  createdAt: string;
  analyzedAt: string | null;
  /** Same-origin URLs. */
  url: string;
  previewUrl: string;
}

export interface PhotoList {
  items: Photo[];
  nextCursor: string | null;
  total: number;
}

export interface PhotoUploadResult {
  photo: Photo;
  duplicate: boolean;
}

export interface PhotoImportRequest {
  url: string;
  title?: string;
  sourcePage?: string;
  license?: string;
  attribution?: string;
  tags?: string[];
  /** Small copy of the same image (e.g. WebPhoto.thumbnailUrl), stored as the preview. */
  previewUrl?: string;
}

export type PhotoPatch = Partial<Pick<Photo, "title" | "notes" | "favorite" | "tags" | "license" | "attribution">>;

export type WebPhotoProvider = "openverse" | "wikimedia";

export interface WebPhoto {
  provider: WebPhotoProvider;
  title: string;
  /** Small image for the results grid (proxied by nothing; load with <img>). */
  thumbnailUrl: string;
  /** Full-size image URL to pass to POST /api/photos/import. */
  url: string;
  sourcePage: string;
  license: string;
  attribution: string;
  width: number | null;
  height: number | null;
}

export interface WebPhotoList {
  items: WebPhoto[];
  provider: WebPhotoProvider;
  page: number;
  hasMore: boolean;
}

/* ------------------------------------------------------------------ */
/* AI proxy for the thumbnail harness                                    */
/* ------------------------------------------------------------------ */

export type AiRole = "planner" | "vision" | "detect";

export interface AiModelConfig {
  /** Default model id per role. */
  defaults: Record<AiRole, string>;
  /** Every model id the proxy accepts, with what it can do. */
  models: { id: string; label: string; vision: boolean; roles: AiRole[] }[];
}

export type AiContentPart =
  | { type: "text"; text: string }
  /** url: data URI or same-origin /api/... path (the Worker inlines it). */
  | { type: "image_url"; image_url: { url: string } };

export interface AiMessage {
  role: "system" | "user" | "assistant";
  content: string | AiContentPart[];
}

export interface AiChatRequest {
  /** Model id from AiModelConfig; defaults to the role's default. */
  model?: string;
  role?: AiRole;
  messages: AiMessage[];
  /** JSON schema the reply must follow (response_format json_schema). */
  schema?: Record<string, unknown>;
  maxTokens?: number;
  temperature?: number;
  /** Let reasoning models think before answering. Default false. */
  reasoning?: boolean;
}

export interface AiChatResponse {
  model: string;
  /** Raw text reply. */
  text: string;
  /** Parsed JSON object when `schema` was given and the reply parsed. */
  json: Record<string, unknown> | null;
}

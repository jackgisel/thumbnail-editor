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

/** Message body for the ANALYSIS_QUEUE. */
export interface AnalysisJob {
  thumbnailId: string;
}

import { normalizeDocument } from "@thumbnail-editor/editor-core";
import type {
  AnalysisStatus,
  Project,
  ProjectSummary,
  Thumbnail,
  ThumbnailAnalysis,
} from "../../shared/api";

/** D1 row shapes and the single place they are mapped to contract types. */
export interface ThumbnailRow {
  id: string;
  sha256: string;
  original_key: string;
  preview_key: string | null;
  filename: string;
  content_type: string;
  width: number | null;
  height: number | null;
  bytes: number;
  source_url: string | null;
  video_title: string | null;
  channel: string | null;
  notes: string;
  favorite: number;
  status: string;
  error: string | null;
  description: string;
  ocr_text: string;
  tags: string;
  colors: string;
  layout: string;
  analysis: string | null;
  model: string | null;
  created_at: string;
  analyzed_at: string | null;
}

export interface ProjectRow {
  id: string;
  name: string;
  document: string;
  reference_ids: string;
  preview_key: string | null;
  created_at: string;
  updated_at: string;
}

export const STATUSES: readonly AnalysisStatus[] = ["pending", "analyzing", "ready", "failed"];

export function isStatus(value: unknown): value is AnalysisStatus {
  return typeof value === "string" && (STATUSES as readonly string[]).includes(value);
}

function parseJson<T>(text: string | null, fallback: T): T {
  if (!text) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

export function stringList(text: string | null): string[] {
  const v = parseJson<unknown>(text, []);
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

export function toThumbnail(row: ThumbnailRow): Thumbnail {
  return {
    id: row.id,
    sha256: row.sha256,
    filename: row.filename,
    contentType: row.content_type,
    width: row.width,
    height: row.height,
    bytes: row.bytes,
    sourceUrl: row.source_url,
    videoTitle: row.video_title,
    channel: row.channel,
    notes: row.notes,
    favorite: row.favorite === 1,
    status: isStatus(row.status) ? row.status : "pending",
    error: row.error,
    description: row.description,
    ocrText: row.ocr_text,
    tags: stringList(row.tags),
    colors: stringList(row.colors),
    layout: row.layout,
    analysis: parseJson<ThumbnailAnalysis | null>(row.analysis, null),
    model: row.model,
    createdAt: row.created_at,
    analyzedAt: row.analyzed_at,
    previewUrl: `/api/thumbnails/${row.id}/preview`,
    originalUrl: `/api/thumbnails/${row.id}/original`,
  };
}

export function toProjectSummary(row: Omit<ProjectRow, "document">): ProjectSummary {
  return {
    id: row.id,
    name: row.name,
    referenceIds: stringList(row.reference_ids),
    previewUrl: row.preview_key ? `/api/projects/${row.id}/preview?v=${encodeURIComponent(row.updated_at)}` : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toProject(row: ProjectRow): Project {
  return { ...toProjectSummary(row), document: normalizeDocument(parseJson<unknown>(row.document, null)) };
}

import type { AssetRecord, AssetRow, AssetSource } from "./types";

export function rowToRecord(row: AssetRow): AssetRecord {
  return {
    id: row.id,
    title: row.title,
    source: normalizeSource(row.source),
    sourceUrl: row.source_url,
    r2Key: row.r2_key,
    contentType: row.content_type,
    byteSize: row.byte_size,
    width: row.width,
    height: row.height,
    tags: parseTags(row.tags),
    createdAt: row.created_at,
    parentAssetId: row.parent_asset_id ?? null,
    accepted: row.accepted === null || row.accepted === undefined
      ? true
      : Boolean(row.accepted),
    contentUrl: `/api/assets/${row.id}/content`,
  };
}

export function parseTags(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) {
        return normalizeTagList(parsed);
      }
    } catch {
      // fall through to comma split
    }
  }
  return normalizeTagList(trimmed.split(","));
}

export function tagsToJson(tags: string[]): string {
  return JSON.stringify(normalizeTagList(tags));
}

export function normalizeTagList(value: unknown[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const tag = item.trim().toLowerCase();
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    out.push(tag);
    if (out.length >= 24) break;
  }
  return out;
}

function normalizeSource(value: string): AssetSource {
  if (value === "url") return "url";
  if (value === "harvest") return "harvest";
  return "upload";
}

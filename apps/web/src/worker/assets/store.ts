import { memoryGet, memoryList, memoryPut } from "./memory-store";
import { ensureAssetSchema } from "./schema";
import { parseTags, rowToRecord, tagsToJson } from "./serialize";
import type { AssetRecord, AssetRow } from "./types";

export type StorageMode = "r2+d1" | "memory";

export type StoredAsset = {
  record: AssetRecord;
  storage: StorageMode;
  reason?: string;
};

export type ListedAssets = {
  assets: AssetRecord[];
  storage: StorageMode;
  reason?: string;
};

export type AssetBytes = {
  bytes: ArrayBuffer;
  contentType: string;
  storage: StorageMode;
};

const MAX_BYTES = 15 * 1024 * 1024;

export function maxAssetBytes(): number {
  return MAX_BYTES;
}

export async function listAssets(
  env: Env,
  query?: string | null,
): Promise<ListedAssets> {
  try {
    await ensureAssetSchema(env.DB);
    const q = query?.trim() ?? "";
    let rows: AssetRow[];
    if (q) {
      const like = `%${q.toLowerCase()}%`;
      const result = await env.DB.prepare(
        `SELECT * FROM assets
         WHERE lower(title) LIKE ?1
            OR lower(tags) LIKE ?1
            OR lower(IFNULL(source_url, '')) LIKE ?1
            OR lower(source) LIKE ?1
         ORDER BY created_at DESC
         LIMIT 200`,
      )
        .bind(like)
        .all<AssetRow>();
      rows = result.results ?? [];
    } else {
      const result = await env.DB.prepare(
        `SELECT * FROM assets ORDER BY created_at DESC LIMIT 200`,
      ).all<AssetRow>();
      rows = result.results ?? [];
    }
    return {
      assets: rows.map(rowToRecord),
      storage: "r2+d1",
    };
  } catch (error) {
    return {
      assets: memoryList(query),
      storage: "memory",
      reason: errorMessage(error),
    };
  }
}

export async function getAssetBytes(
  env: Env,
  id: string,
): Promise<AssetBytes | null> {
  try {
    await ensureAssetSchema(env.DB);
    const row = await env.DB.prepare(`SELECT * FROM assets WHERE id = ?1`)
      .bind(id)
      .first<AssetRow>();
    if (!row) return null;
    const object = await env.ASSETS.get(row.r2_key);
    if (!object) return null;
    return {
      bytes: await object.arrayBuffer(),
      contentType: row.content_type,
      storage: "r2+d1",
    };
  } catch (error) {
    const mem = memoryGet(id);
    if (!mem) {
      if (error) {
        // Prefer memory miss over throwing when bindings failed.
      }
      return null;
    }
    return {
      bytes: mem.bytes,
      contentType: mem.row.content_type,
      storage: "memory",
    };
  }
}

export async function getAssetMeta(
  env: Env,
  id: string,
): Promise<StoredAsset | null> {
  try {
    await ensureAssetSchema(env.DB);
    const row = await env.DB.prepare(`SELECT * FROM assets WHERE id = ?1`)
      .bind(id)
      .first<AssetRow>();
    if (!row) return null;
    return { record: rowToRecord(row), storage: "r2+d1" };
  } catch (error) {
    const mem = memoryGet(id);
    if (!mem) return null;
    return {
      record: rowToRecord(mem.row),
      storage: "memory",
      reason: errorMessage(error),
    };
  }
}

export type IngestInput = {
  bytes: ArrayBuffer;
  contentType: string;
  title: string;
  source: "upload" | "url";
  sourceUrl?: string | null;
  tags?: string[];
  width?: number | null;
  height?: number | null;
};

export async function ingestAsset(
  env: Env,
  input: IngestInput,
): Promise<StoredAsset> {
  if (input.bytes.byteLength === 0) {
    throw new IngestError(400, "Empty image payload");
  }
  if (input.bytes.byteLength > MAX_BYTES) {
    throw new IngestError(
      413,
      `Image exceeds ${Math.round(MAX_BYTES / (1024 * 1024))}MB limit`,
    );
  }
  if (!input.contentType.startsWith("image/")) {
    throw new IngestError(415, `Unsupported content type: ${input.contentType}`);
  }

  const id = crypto.randomUUID();
  const ext = extensionFor(input.contentType);
  const r2Key = `originals/${id}${ext}`;
  const createdAt = new Date().toISOString();
  const tags = input.tags ?? [];
  const row: AssetRow = {
    id,
    title: input.title.trim() || defaultTitle(input.source, input.sourceUrl),
    source: input.source,
    source_url: input.sourceUrl ?? null,
    r2_key: r2Key,
    content_type: input.contentType,
    byte_size: input.bytes.byteLength,
    width: input.width ?? null,
    height: input.height ?? null,
    tags: tagsToJson(tags),
    created_at: createdAt,
  };

  try {
    await ensureAssetSchema(env.DB);
    await env.ASSETS.put(r2Key, input.bytes, {
      httpMetadata: { contentType: input.contentType },
      customMetadata: {
        assetId: id,
        title: row.title,
        source: row.source,
      },
    });
    await env.DB.prepare(
      `INSERT INTO assets (
        id, title, source, source_url, r2_key, content_type,
        byte_size, width, height, tags, created_at
      ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)`,
    )
      .bind(
        row.id,
        row.title,
        row.source,
        row.source_url,
        row.r2_key,
        row.content_type,
        row.byte_size,
        row.width,
        row.height,
        row.tags,
        row.created_at,
      )
      .run();

    return { record: rowToRecord(row), storage: "r2+d1" };
  } catch (error) {
    const record = memoryPut(row, input.bytes);
    return {
      record,
      storage: "memory",
      reason: errorMessage(error),
    };
  }
}

export async function fetchRemoteImage(url: string): Promise<{
  bytes: ArrayBuffer;
  contentType: string;
}> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new IngestError(400, "Invalid image URL");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new IngestError(400, "Only http(s) image URLs are allowed");
  }

  let response: Response;
  try {
    response = await fetch(parsed.toString(), {
      redirect: "follow",
      headers: { Accept: "image/*,*/*;q=0.8" },
    });
  } catch (error) {
    throw new IngestError(
      502,
      `Failed to fetch image URL: ${errorMessage(error)}`,
    );
  }

  if (!response.ok) {
    throw new IngestError(
      502,
      `Image URL returned ${response.status} ${response.statusText}`,
    );
  }

  const contentType = (
    response.headers.get("content-type") ?? "application/octet-stream"
  )
    .split(";")[0]
    .trim()
    .toLowerCase();

  const bytes = await response.arrayBuffer();
  if (!contentType.startsWith("image/")) {
    // Some CDNs omit type; sniff from magic bytes.
    const sniffed = sniffImageType(bytes);
    if (!sniffed) {
      throw new IngestError(
        415,
        `URL did not return an image (content-type: ${contentType})`,
      );
    }
    return { bytes, contentType: sniffed };
  }

  return { bytes, contentType };
}

export function parseIncomingTags(value: unknown): string[] {
  if (Array.isArray(value)) return parseTags(JSON.stringify(value));
  if (typeof value === "string") return parseTags(value);
  return [];
}

export type IngestStatus = 400 | 413 | 415 | 502;

export class IngestError extends Error {
  status: IngestStatus;
  constructor(status: IngestStatus, message: string) {
    super(message);
    this.status = status;
    this.name = "IngestError";
  }
}

function defaultTitle(source: "upload" | "url", sourceUrl?: string | null): string {
  if (source === "url" && sourceUrl) {
    try {
      const path = new URL(sourceUrl).pathname.split("/").filter(Boolean).pop();
      if (path) return decodeURIComponent(path).slice(0, 120);
    } catch {
      // ignore
    }
    return "URL image";
  }
  return "Uploaded image";
}

function extensionFor(contentType: string): string {
  switch (contentType) {
    case "image/jpeg":
    case "image/jpg":
      return ".jpg";
    case "image/png":
      return ".png";
    case "image/webp":
      return ".webp";
    case "image/gif":
      return ".gif";
    case "image/svg+xml":
      return ".svg";
    case "image/avif":
      return ".avif";
    default:
      return "";
  }
}

function sniffImageType(bytes: ArrayBuffer): string | null {
  const u8 = new Uint8Array(bytes);
  if (u8.length >= 3 && u8[0] === 0xff && u8[1] === 0xd8 && u8[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    u8.length >= 8 &&
    u8[0] === 0x89 &&
    u8[1] === 0x50 &&
    u8[2] === 0x4e &&
    u8[3] === 0x47
  ) {
    return "image/png";
  }
  if (
    u8.length >= 6 &&
    u8[0] === 0x47 &&
    u8[1] === 0x49 &&
    u8[2] === 0x46 &&
    u8[3] === 0x38
  ) {
    return "image/gif";
  }
  if (
    u8.length >= 12 &&
    u8[0] === 0x52 &&
    u8[1] === 0x49 &&
    u8[2] === 0x46 &&
    u8[3] === 0x46 &&
    u8[8] === 0x57 &&
    u8[9] === 0x45 &&
    u8[10] === 0x42 &&
    u8[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

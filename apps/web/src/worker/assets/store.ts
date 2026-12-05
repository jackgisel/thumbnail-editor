import {
  memoryDelete,
  memoryGet,
  memoryList,
  memoryPut,
  memoryUpdateRow,
} from "./memory-store";
import { ensureAssetSchema } from "./schema";
import { parseTags, rowToRecord, tagsToJson } from "./serialize";
import type { AssetRecord, AssetRow, AssetSource } from "./types";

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

export type ListAssetsOptions = {
  query?: string | null;
  includePending?: boolean;
  parentAssetId?: string | null;
};

export async function listAssets(
  env: Env,
  queryOrOptions?: string | null | ListAssetsOptions,
): Promise<ListedAssets> {
  const options: ListAssetsOptions =
    typeof queryOrOptions === "string" ||
    queryOrOptions === null ||
    queryOrOptions === undefined
      ? { query: queryOrOptions }
      : queryOrOptions;

  try {
    await ensureAssetSchema(env.DB);
    const q = options.query?.trim() ?? "";
    const includePending = Boolean(options.includePending);
    const parentAssetId = options.parentAssetId?.trim() || null;

    const clauses: string[] = [];
    const binds: unknown[] = [];

    if (!includePending) {
      clauses.push(`IFNULL(accepted, 1) != 0`);
    }
    if (parentAssetId) {
      binds.push(parentAssetId);
      clauses.push(`parent_asset_id = ?${binds.length}`);
    }
    if (q) {
      binds.push(`%${q.toLowerCase()}%`);
      const idx = binds.length;
      clauses.push(
        `(lower(title) LIKE ?${idx}
            OR lower(tags) LIKE ?${idx}
            OR lower(IFNULL(source_url, '')) LIKE ?${idx}
            OR lower(source) LIKE ?${idx}
            OR lower(IFNULL(parent_asset_id, '')) LIKE ?${idx})`,
      );
    }

    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const result = await env.DB.prepare(
      `SELECT * FROM assets ${where} ORDER BY created_at DESC LIMIT 200`,
    )
      .bind(...binds)
      .all<AssetRow>();

    return {
      assets: (result.results ?? []).map(rowToRecord),
      storage: "r2+d1",
    };
  } catch (error) {
    return {
      assets: memoryList(options),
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
  source: AssetSource;
  sourceUrl?: string | null;
  tags?: string[];
  width?: number | null;
  height?: number | null;
  parentAssetId?: string | null;
  accepted?: boolean;
  r2Prefix?: "originals" | "harvest";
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
  const prefix = input.r2Prefix ?? (input.source === "harvest" ? "harvest" : "originals");
  const r2Key = `${prefix}/${id}${ext}`;
  const createdAt = new Date().toISOString();
  const tags = input.tags ?? [];
  const accepted = input.accepted === false ? 0 : 1;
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
    parent_asset_id: input.parentAssetId ?? null,
    accepted,
  };

  try {
    await ensureAssetSchema(env.DB);
    await env.ASSETS.put(r2Key, input.bytes, {
      httpMetadata: { contentType: input.contentType },
      customMetadata: {
        assetId: id,
        title: row.title,
        source: row.source,
        parentAssetId: row.parent_asset_id ?? "",
      },
    });
    await env.DB.prepare(
      `INSERT INTO assets (
        id, title, source, source_url, r2_key, content_type,
        byte_size, width, height, tags, created_at, parent_asset_id, accepted
      ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)`,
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
        row.parent_asset_id,
        row.accepted,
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

export async function acceptHarvestPieces(
  env: Env,
  pieceIds: string[],
): Promise<{ accepted: AssetRecord[]; storage: StorageMode; reason?: string }> {
  const accepted: AssetRecord[] = [];
  let storage: StorageMode = "r2+d1";
  let reason: string | undefined;

  for (const id of pieceIds) {
    try {
      await ensureAssetSchema(env.DB);
      const row = await env.DB.prepare(`SELECT * FROM assets WHERE id = ?1`)
        .bind(id)
        .first<AssetRow>();
      if (!row || row.source !== "harvest") continue;

      const nextTags = parseTags(row.tags).filter((tag) => tag !== "pending-review");
      if (!nextTags.includes("harvested")) nextTags.push("harvested");

      await env.DB.prepare(
        `UPDATE assets SET accepted = 1, tags = ?2 WHERE id = ?1`,
      )
        .bind(id, tagsToJson(nextTags))
        .run();

      const updated = await env.DB.prepare(`SELECT * FROM assets WHERE id = ?1`)
        .bind(id)
        .first<AssetRow>();
      if (updated) accepted.push(rowToRecord(updated));
      storage = "r2+d1";
    } catch (error) {
      const mem = memoryGet(id);
      if (!mem || mem.row.source !== "harvest") {
        reason = errorMessage(error);
        continue;
      }
      const nextTags = parseTags(mem.row.tags).filter((tag) => tag !== "pending-review");
      if (!nextTags.includes("harvested")) nextTags.push("harvested");
      const record = memoryUpdateRow(id, {
        accepted: 1,
        tags: tagsToJson(nextTags),
      });
      if (record) accepted.push(record);
      storage = "memory";
      reason = errorMessage(error);
    }
  }

  return { accepted, storage, reason };
}

export async function discardHarvestPieces(
  env: Env,
  pieceIds: string[],
): Promise<{ discarded: string[]; storage: StorageMode; reason?: string }> {
  const discarded: string[] = [];
  let storage: StorageMode = "r2+d1";
  let reason: string | undefined;

  for (const id of pieceIds) {
    try {
      await ensureAssetSchema(env.DB);
      const row = await env.DB.prepare(`SELECT * FROM assets WHERE id = ?1`)
        .bind(id)
        .first<AssetRow>();
      if (!row || row.source !== "harvest") continue;
      await env.ASSETS.delete(row.r2_key);
      await env.DB.prepare(`DELETE FROM assets WHERE id = ?1`).bind(id).run();
      discarded.push(id);
      storage = "r2+d1";
    } catch (error) {
      const mem = memoryGet(id);
      if (!mem || mem.row.source !== "harvest") {
        reason = errorMessage(error);
        continue;
      }
      memoryDelete(id);
      discarded.push(id);
      storage = "memory";
      reason = errorMessage(error);
    }
  }

  return { discarded, storage, reason };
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

function defaultTitle(source: AssetSource, sourceUrl?: string | null): string {
  if (source === "harvest") return "Harvested piece";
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

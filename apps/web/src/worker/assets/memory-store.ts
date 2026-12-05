import type { AssetRecord, AssetRow } from "./types";
import { rowToRecord } from "./serialize";

type MemoryBlob = {
  row: AssetRow;
  bytes: ArrayBuffer;
};

/**
 * Process-local fallback when R2/D1 are unavailable (e.g. misconfigured
 * remote bindings). Data resets when the Worker restarts.
 */
const store = new Map<string, MemoryBlob>();

export type MemoryListOptions = {
  query?: string | null;
  /** When true, include pending (unaccepted) harvest pieces. Default false. */
  includePending?: boolean;
  parentAssetId?: string | null;
};

export function memoryList(options?: MemoryListOptions | string | null): AssetRecord[] {
  const opts: MemoryListOptions =
    typeof options === "string" || options === null || options === undefined
      ? { query: options }
      : options;

  const q = opts.query?.trim().toLowerCase() ?? "";
  const rows = [...store.values()]
    .map((entry) => entry.row)
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));

  let filtered = rows;
  if (!opts.includePending) {
    filtered = filtered.filter(
      (row) => row.accepted === null || row.accepted === undefined || row.accepted !== 0,
    );
  }
  if (opts.parentAssetId) {
    filtered = filtered.filter((row) => row.parent_asset_id === opts.parentAssetId);
  }
  if (q) {
    filtered = filtered.filter((row) => matchesQuery(row, q));
  }

  return filtered.map(rowToRecord);
}

export function memoryGet(id: string): MemoryBlob | null {
  return store.get(id) ?? null;
}

export function memoryPut(row: AssetRow, bytes: ArrayBuffer): AssetRecord {
  store.set(row.id, { row, bytes });
  return rowToRecord(row);
}

export function memoryDelete(id: string): boolean {
  return store.delete(id);
}

export function memoryUpdateRow(id: string, patch: Partial<AssetRow>): AssetRecord | null {
  const existing = store.get(id);
  if (!existing) return null;
  const row = { ...existing.row, ...patch };
  store.set(id, { row, bytes: existing.bytes });
  return rowToRecord(row);
}

export function memoryCount(): number {
  return store.size;
}

function matchesQuery(row: AssetRow, q: string): boolean {
  const haystack = [
    row.title,
    row.source,
    row.source_url ?? "",
    row.tags,
    row.content_type,
    row.parent_asset_id ?? "",
  ]
    .join(" ")
    .toLowerCase();
  return haystack.includes(q);
}

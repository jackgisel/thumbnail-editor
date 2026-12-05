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

export function memoryList(query?: string | null): AssetRecord[] {
  const q = query?.trim().toLowerCase() ?? "";
  const rows = [...store.values()]
    .map((entry) => entry.row)
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));

  const filtered = q
    ? rows.filter((row) => matchesQuery(row, q))
    : rows;

  return filtered.map(rowToRecord);
}

export function memoryGet(id: string): MemoryBlob | null {
  return store.get(id) ?? null;
}

export function memoryPut(row: AssetRow, bytes: ArrayBuffer): AssetRecord {
  store.set(row.id, { row, bytes });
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
  ]
    .join(" ")
    .toLowerCase();
  return haystack.includes(q);
}

/** Opaque pagination cursors: keyset when browsing, offset when ranking by relevance. */
export type Cursor = { kind: "keyset"; createdAt: string; id: string } | { kind: "offset"; offset: number };

export function encodeCursor(cursor: Cursor): string {
  return btoa(JSON.stringify(cursor)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeCursor(raw: string | undefined | null): Cursor | null {
  if (!raw) return null;
  try {
    const b64 = raw.replace(/-/g, "+").replace(/_/g, "/");
    const parsed: unknown = JSON.parse(atob(b64 + "===".slice((b64.length + 3) % 4)));
    if (typeof parsed !== "object" || parsed === null) return null;
    const c = parsed as Record<string, unknown>;
    if (c.kind === "keyset" && typeof c.createdAt === "string" && typeof c.id === "string") {
      return { kind: "keyset", createdAt: c.createdAt, id: c.id };
    }
    if (c.kind === "offset" && typeof c.offset === "number" && Number.isInteger(c.offset) && c.offset >= 0) {
      return { kind: "offset", offset: c.offset };
    }
    return null;
  } catch {
    return null;
  }
}

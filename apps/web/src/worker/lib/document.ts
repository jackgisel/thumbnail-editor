import { type Document, validateDocument } from "@thumbnail-editor/editor-core";

export type DocumentCheck = { ok: true; document: Document; warnings: string[] } | { ok: false; error: string };

/** Strict validation for untrusted documents (API and MCP input), via editor-core. */
export function checkDocument(input: unknown): DocumentCheck {
  const result = validateDocument(input);
  if (!result.ok) return { ok: false, error: result.errors.slice(0, 10).join("; ") || "invalid document" };
  return { ok: true, document: result.document, warnings: result.warnings };
}

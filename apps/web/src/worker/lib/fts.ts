/**
 * Turns free-form user input into a safe FTS5 MATCH expression.
 * Every token is wrapped in double quotes (internal quotes doubled), so FTS
 * operators such as AND/OR/NEAR, `*`, `:` or parentheses are matched literally.
 * Tokens are implicitly ANDed; the last token gets a prefix `*` so search-as-you-type works.
 * Returns null when the input has no searchable characters.
 */
export function buildFtsQuery(input: string, maxTokens = 12): string | null {
  const tokens = input
    .normalize("NFKC")
    .split(/[^\p{L}\p{N}_'#-]+/u)
    .map((t) => t.replace(/^[-'#]+|[-'#]+$/g, ""))
    .filter((t) => t.length > 0)
    .slice(0, maxTokens);
  if (tokens.length === 0) return null;
  return tokens
    .map((t, i) => {
      const quoted = `"${t.replace(/"/g, '""')}"`;
      return i === tokens.length - 1 ? `${quoted}*` : quoted;
    })
    .join(" ");
}

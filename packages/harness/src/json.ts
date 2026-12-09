/**
 * Pull a JSON object out of a model reply: code fences, prose before/after,
 * trailing commas, smart quotes, single-quoted strings, // comments. Returns
 * null when nothing parses.
 */
export function extractJson(input: unknown): Record<string, unknown> | null {
  if (input && typeof input === "object" && !Array.isArray(input)) return input as Record<string, unknown>;
  if (Array.isArray(input)) return { items: input };
  if (typeof input !== "string") return null;
  let text = input.trim();
  // Reasoning models sometimes leave their thinking in the reply.
  text = text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  try {
    const direct = JSON.parse(text) as unknown;
    if (direct && typeof direct === "object") return Array.isArray(direct) ? { items: direct } : (direct as Record<string, unknown>);
    if (typeof direct === "string" && direct !== text) return extractJson(direct);
  } catch {
    // not plain JSON; dig it out below
  }
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  if (fence) text = fence[1].trim();

  for (const candidate of candidates(text)) {
    for (const variant of [candidate, repair(candidate)]) {
      try {
        const v = JSON.parse(variant) as unknown;
        if (v && typeof v === "object") return Array.isArray(v) ? { items: v } : (v as Record<string, unknown>);
        if (typeof v === "string") {
          const inner = extractJson(v);
          if (inner) return inner;
        }
      } catch {
        // try the next one
      }
    }
  }
  return null;
}

/** Balanced {...} / [...] spans, longest first. */
function candidates(text: string): string[] {
  const out: string[] = [];
  for (const open of ["{", "["]) {
    const close = open === "{" ? "}" : "]";
    const start = text.indexOf(open);
    if (start < 0) continue;
    let depth = 0;
    let inStr = false;
    let quote = "";
    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      if (inStr) {
        if (ch === "\\") i++;
        else if (ch === quote) inStr = false;
        continue;
      }
      if (ch === '"') {
        inStr = true;
        quote = ch;
      } else if (ch === open) depth++;
      else if (ch === close) {
        depth--;
        if (depth === 0) {
          out.push(text.slice(start, i + 1));
          break;
        }
      }
    }
    // Truncated reply: try closing it.
    if (depth > 0) out.push(closeTruncated(text.slice(start)));
  }
  if (!out.length) out.push(text);
  return out.sort((a, b) => b.length - a.length);
}

function repair(s: string): string {
  return s
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\/\/[^\n"]*$/gm, "")
    .replace(/,\s*([}\]])/g, "$1")
    .replace(/([{,]\s*)([A-Za-z_][A-Za-z0-9_]*)\s*:/g, '$1"$2":')
    .replace(/'([^'"\\\n]*)'/g, '"$1"')
    .replace(/\bNone\b/g, "null")
    .replace(/\bTrue\b/g, "true")
    .replace(/\bFalse\b/g, "false");
}

/** Close strings/brackets of a reply that hit the token limit. */
function closeTruncated(s: string): string {
  const stack: string[] = [];
  let inStr = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inStr) {
      if (ch === "\\") i++;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === "{" || ch === "[") stack.push(ch === "{" ? "}" : "]");
    else if (ch === "}" || ch === "]") stack.pop();
  }
  let out = s;
  if (inStr) out += '"';
  out = out.replace(/,\s*$/, "").replace(/:\s*$/, ": null");
  return out + stack.reverse().join("");
}

/* Small coercion helpers for normalizing model output. */

export function str(v: unknown, max = 200): string {
  if (typeof v === "string") return v.trim().slice(0, max);
  if (typeof v === "number") return String(v);
  return "";
}

export function num(v: unknown, fallback: number, min: number, max: number): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? parseFloat(v) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

export function strList(v: unknown, maxItems = 10, maxLen = 60): string[] {
  if (typeof v === "string") v = v.split(/[,;]/);
  if (!Array.isArray(v)) return [];
  return v.map((x) => str(x, maxLen)).filter(Boolean).slice(0, maxItems);
}

export function obj(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

/** Loose enum match: case, spaces, underscores and dashes ignored. */
export function pick<T extends string>(v: unknown, options: readonly T[], fallback: T): T {
  return match(v, options) ?? fallback;
}

export function match<T extends string>(v: unknown, options: readonly T[]): T | null {
  const flat = (x: string) => x.toLowerCase().replace(/[\s_+\-]+/g, "");
  const key = flat(str(v));
  if (!key) return null;
  return options.find((o) => flat(o) === key) ?? null;
}

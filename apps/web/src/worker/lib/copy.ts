import { TEXT_MODEL, responseOf, responseToObject, withGateway } from "./ai";

export interface CopyReference {
  ocrText: string;
  layout: string;
  whyItWorks: string;
}

const SYSTEM = `You write YouTube thumbnail text. Thumbnail text is NOT the title: it is 1-5 huge words that add tension, emotion or a curiosity gap the title does not already give. Great examples: "I WAS WRONG", "$0 → $10K", "DON'T BUY THIS", "IT WORKED?!", "24 HOURS LATER". Use numbers, contrast, stakes and open loops. Never use hashtags, emojis or quotes. Respond with JSON only: {"suggestions": ["..."]}.`;

export function wordCount(s: string): number {
  return s.split(/\s+/).filter(Boolean).length;
}

/** Cleans model suggestions: strips quotes/numbering, keeps 1-5 words, dedupes. */
export function cleanSuggestions(values: unknown, max = 10): string[] {
  if (!Array.isArray(values)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const v of values) {
    if (typeof v !== "string") continue;
    const s = v
      .replace(/^\s*(\d+[.)]|[-*•])\s*/, "")
      .replace(/^["'“”‘’]+|["'“”‘’]+$/g, "")
      .trim();
    const key = s.toLowerCase();
    if (!s || wordCount(s) > 5 || s.length > 48 || seen.has(key)) continue;
    seen.add(key);
    out.push(s);
    if (out.length >= max) break;
  }
  return out;
}

export async function suggestCopy(env: Env, topic: string, references: CopyReference[]): Promise<string[]> {
  const refText = references.length
    ? `\n\nReference thumbnails the creator likes (match their energy, do not copy them):\n${references
        .map((r, i) => `${i + 1}. text: "${r.ocrText || "(none)"}"; layout: ${r.layout}; why it works: ${r.whyItWorks}`)
        .join("\n")}`
    : "";
  const output = await withGateway(env, (options) =>
    env.AI.run(
      TEXT_MODEL,
      {
        messages: [
          { role: "system", content: SYSTEM },
          { role: "user", content: `Video topic: ${topic}${refText}\n\nGive 10 different thumbnail text options, each at most 5 words.` },
        ],
        max_tokens: 400,
        temperature: 0.9,
        response_format: {
          type: "json_schema",
          json_schema: {
            type: "object",
            properties: { suggestions: { type: "array", items: { type: "string" } } },
            required: ["suggestions"],
          },
        },
      },
      options,
    ),
  );
  const obj = responseToObject(responseOf(output));
  return cleanSuggestions(obj?.suggestions);
}

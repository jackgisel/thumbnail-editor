import { ARCHETYPE_IDS, FIX_TYPES, type AiContentPart, type AiMessage, type Brief, type Concept, type Critique, type CritiqueScores, type Fix } from "./types";
import { extractJson, match, num, obj, str } from "./json";
import { toAccent } from "./plan";

export const CRITIC_SYSTEM = `You are a strict YouTube thumbnail critic. You see a thumbnail at small size, as it appears in the feed. Judge it like a viewer scrolling past.

Score each 0–10 (10 = best in class, 5 = mediocre, be harsh):
- readability: can every word of the text be read instantly at this size?
- focus: is there ONE clear focal point (a face or object) that reads at a glance?
- contrast: do subject and text pop from the background?
- emotion: does it trigger curiosity or a feeling?
- titleSynergy: does the text ADD to the video title (10) rather than repeat it (≤3)?

Packaging rules (from 1of10's thumbnail guide); break one and the score that covers it drops:
- One main subject the eye lands on first. A second person or object may support it but must be clearly secondary (focus).
- About three elements at most: subject, text, and one supporting item. Each extra element costs focus.
- Text is short (≤5 words) and readable on a phone (readability).
- Nothing important in the bottom-right corner: YouTube covers it with the video length (readability).

Then list at most 3 fixes, most important first, ONLY from these types:
- headline: value = a better headline (≤5 words) — when the text is weak, too long or repeats the title
- accent: value = one headline word to color, color = yellow|red|green|white
- enlarge_subject / shrink_subject: the face is too small / crowds the text
- enlarge_text: the text is too small to read
- brighten_background / darken_background
- flip_subject: value = photo slot; the person looks away from the text
- swap_side: put the person on the other side
- change_photo: value = photo slot; the photo is weak (blurry, no emotion, wrong subject)
- change_archetype: value = one of ${ARCHETYPE_IDS.join(", ")}
- change_font: value = impact | condensed | tall | wide
If it is already strong, return no fixes. Also copy the text you can read in readText, exactly. Return JSON only.`;

export const CRITIQUE_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    readText: { type: "string" },
    scores: {
      type: "object",
      properties: {
        readability: { type: "number" },
        focus: { type: "number" },
        contrast: { type: "number" },
        emotion: { type: "number" },
        titleSynergy: { type: "number" },
      },
      required: ["readability", "focus", "contrast", "emotion", "titleSynergy"],
    },
    notes: { type: "string" },
    fixes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          type: { type: "string", enum: [...FIX_TYPES] },
          value: { type: "string" },
          color: { type: "string" },
          reason: { type: "string" },
        },
        required: ["type"],
      },
    },
  },
  required: ["readText", "scores", "notes", "fixes"],
};

export const SCORE_WEIGHTS: CritiqueScores = { readability: 0.3, focus: 0.2, contrast: 0.15, emotion: 0.15, titleSynergy: 0.2 };

export function buildCritiqueMessages(
  render: string,
  brief: Brief,
  concept: Concept,
  opts: { slots?: string[]; reference?: string } = {},
): AiMessage[] {
  const text = [
    `Video title: ${brief.videoTitle}`,
    brief.angle ? `Angle: ${brief.angle}` : "",
    `Intended text: "${[concept.headline, concept.secondary, ...(concept.labels ?? [])].filter(Boolean).join(" / ")}"`,
    `Layout: ${concept.archetype}. Photo slots: ${(opts.slots ?? Object.keys(concept.photos)).join(", ") || "none"}.`,
    opts.reference ? "The second image is a reference thumbnail the creator likes; compare quality against it." : "",
    "Critique the first image.",
  ]
    .filter(Boolean)
    .join("\n");
  const parts: AiContentPart[] = [{ type: "text", text }, { type: "image_url", image_url: { url: render } }];
  if (opts.reference) parts.push({ type: "image_url", image_url: { url: opts.reference } });
  return [
    { role: "system", content: CRITIC_SYSTEM },
    { role: "user", content: parts },
  ];
}

export function overallScore(s: CritiqueScores): number {
  const total = (Object.keys(SCORE_WEIGHTS) as (keyof CritiqueScores)[]).reduce((sum, k) => sum + s[k] * SCORE_WEIGHTS[k], 0);
  return Math.round(total * 10) / 10;
}

function norm(s: string) {
  return s
    .toUpperCase()
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}$%\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
}

/** Fraction (0–1) of the intended words the critic actually read. */
export function readMatch(intended: string, read: string): number {
  const want = norm(intended);
  if (!want.length) return 1;
  const got = new Set(norm(read));
  return want.filter((w) => got.has(w)).length / want.length;
}

/**
 * Normalize a critic reply. Scores are clamped 0–10 (a 0–1 or 0–100 scale is
 * rescaled), unknown fix types are dropped, and when the critic could not
 * read the intended text, readability is capped and an enlarge_text fix added.
 */
export function parseCritique(reply: unknown, concept: Concept, model?: string): Critique {
  const root = extractJson(reply) ?? {};
  const rawScores = obj(root.scores ?? root.score ?? root);
  const vals = ["readability", "focus", "contrast", "emotion", "titleSynergy"].map((k) => {
    const v = rawScores[k] ?? rawScores[k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)];
    return typeof v === "number" || typeof v === "string" ? parseFloat(String(v)) : NaN;
  });
  const finite = vals.filter((v) => Number.isFinite(v));
  const scale = finite.length && Math.max(...finite) <= 1 ? 10 : finite.length && Math.max(...finite) > 10 ? 0.1 : 1;
  const [readability, focus, contrast, emotion, titleSynergy] = vals.map((v) => num(Number.isFinite(v) ? v * scale : NaN, 5, 0, 10));
  const scores: CritiqueScores = { readability, focus, contrast, emotion, titleSynergy };

  const fixes: Fix[] = [];
  const rawFixes = Array.isArray(root.fixes) ? root.fixes : Array.isArray(root.suggestions) ? root.suggestions : [];
  for (const f of rawFixes.slice(0, 6)) {
    const o = typeof f === "string" ? { type: f } : obj(f);
    const type = match(o.type ?? o.fix ?? o.action, FIX_TYPES);
    if (!type) continue;
    const fix: Fix = { type };
    const value = str(o.value ?? o.word ?? o.text ?? o.slot, 80);
    if (value) fix.value = value;
    if (type === "accent") fix.color = toAccent(o.color, "yellow");
    const reason = str(o.reason, 200);
    if (reason) fix.reason = reason;
    if ((type === "headline" || type === "change_archetype") && !fix.value) continue;
    if (!fixes.some((x) => x.type === fix.type && x.value === fix.value)) fixes.push(fix);
  }

  const readText = str(root.readText ?? root.read_text ?? root.text, 300);
  const intended = [concept.headline, concept.secondary, ...(concept.labels ?? [])].filter(Boolean).join(" ");
  const matched = readMatch(intended, readText);
  if (readText && matched < 0.5) {
    scores.readability = Math.min(scores.readability, 4);
    if (!fixes.some((f) => f.type === "enlarge_text" || f.type === "headline")) fixes.unshift({ type: "enlarge_text", reason: `critic read "${readText}"` });
  }
  return {
    scores,
    overall: overallScore(scores),
    readText,
    notes: str(root.notes ?? root.summary ?? root.feedback, 600),
    fixes: fixes.slice(0, 3),
    model,
  };
}


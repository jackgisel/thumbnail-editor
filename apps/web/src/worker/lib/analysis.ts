import type { ThumbnailAnalysis } from "../../shared/api";
import { isRecord } from "./http";

export const ANALYSIS_SYSTEM_PROMPT = `You are a senior YouTube packaging strategist and thumbnail designer. You have studied thousands of top-performing thumbnails and know why they get clicked: a clear single focal point, extreme contrast, a readable face with a strong emotion, 0-4 words of huge text that adds to (never repeats) the title, a curiosity gap, and colour psychology (warm vs cool, saturated accents against dark or desaturated backgrounds).

Analyse the thumbnail image you are given and return ONLY a JSON object with these fields:
- description: 2-3 sentences describing exactly what is shown (subjects, objects, setting, style, and what the viewer is meant to wonder).
- ocrText: all visible text, verbatim, in reading order, separated by " / ". Empty string if there is no text.
- tags: 6-15 lowercase search tags (subject, niche, emotion, style, composition, techniques such as "red arrow", "before after", "big number", "split screen", "face close-up").
- colors: 3-6 dominant colours as #rrggbb hex, most prominent first.
- layout: a short composition label, e.g. "face left, big text right", "centered object, arrow pointing".
- whyItWorks: 2-4 sentences on the psychology: the curiosity gap, contrast, focal point, emotion, text economy, colour choices.
- recreate: numbered, concrete steps to rebuild this idea in a 1280x720 layer editor. The editor supports: a background colour; image layers (a background photo or a cut-out subject, with fit cover/contain, crop and brightness/contrast/saturation); text layers (fontSize in px, fontWeight, fill colour, alignment, lineHeight, an outline via stroke colour + strokeWidth, a drop shadow, and an optional background pill behind the text); and rect/ellipse shape layers (fill, stroke colour, strokeWidth, rect corner radius). Give positions and sizes in pixels measured on the 1280x720 canvas (thumbnail headline text is usually 100-220px with fontWeight 800-900 and an 8-14px black stroke; a face usually fills 40-60% of the height), hex colours, and say what photo to shoot or find for image layers.
- emotion: the dominant emotion conveyed (e.g. "shock", "curiosity", "joy"), or "none".
- hasFace: true if a human face is a main element.
- textWordCount: number of words of visible text.

Be specific and factual. Do not invent text that is not visible.`;

export const ANALYSIS_USER_PROMPT =
  "Analyse this YouTube thumbnail and respond with the JSON object only. The image may be a downscaled copy: express every position and size in the recreate steps on the full 1280x720 canvas (something spanning half the width is 640px wide; a headline filling a third of the height is about 200px).";

/** JSON schema handed to the model's JSON mode. */
export const ANALYSIS_JSON_SCHEMA = {
  type: "object",
  properties: {
    description: { type: "string" },
    ocrText: { type: "string" },
    tags: { type: "array", items: { type: "string" } },
    colors: { type: "array", items: { type: "string" } },
    layout: { type: "string" },
    whyItWorks: { type: "string" },
    recreate: { type: "string" },
    emotion: { type: "string" },
    hasFace: { type: "boolean" },
    textWordCount: { type: "integer" },
  },
  required: ["description", "ocrText", "tags", "colors", "layout", "whyItWorks", "recreate"],
} as const;

function str(v: unknown, max = 4000): string {
  if (typeof v === "string") return v.trim().slice(0, max);
  if (Array.isArray(v)) return v.filter((x) => typeof x === "string").join("\n").trim().slice(0, max);
  return "";
}

export function normalizeTags(values: unknown, max = 20): string[] {
  const raw = Array.isArray(values) ? values : typeof values === "string" ? values.split(",") : [];
  const out = new Set<string>();
  for (const v of raw) {
    if (typeof v !== "string") continue;
    const tag = v.trim().toLowerCase().replace(/^#/, "").replace(/\s+/g, " ").slice(0, 40);
    if (tag) out.add(tag);
    if (out.size >= max) break;
  }
  return [...out];
}

export function normalizeHexColor(value: string): string | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
  if (!m) return null;
  const hex = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
  return `#${hex.toLowerCase()}`;
}

/** Coerces loose model output into a ThumbnailAnalysis; null if it lacks a description. */
export function normalizeAnalysis(raw: unknown): ThumbnailAnalysis | null {
  if (!isRecord(raw)) return null;
  const description = str(raw.description);
  if (!description) return null;
  const colors = (Array.isArray(raw.colors) ? raw.colors : [])
    .filter((c): c is string => typeof c === "string")
    .map(normalizeHexColor)
    .filter((c): c is string => c !== null)
    .slice(0, 8);
  const ocrText = str(raw.ocrText ?? raw.ocr_text ?? raw.text, 1000);
  const wordCount =
    typeof raw.textWordCount === "number" && Number.isFinite(raw.textWordCount)
      ? Math.max(0, Math.round(raw.textWordCount))
      : ocrText.split(/[\s/]+/).filter(Boolean).length;
  const analysis: ThumbnailAnalysis = {
    description,
    ocrText,
    tags: normalizeTags(raw.tags),
    colors: [...new Set(colors)],
    layout: str(raw.layout, 300),
    whyItWorks: str(raw.whyItWorks ?? raw.why_it_works),
    recreate: str(raw.recreate),
    textWordCount: wordCount,
  };
  const emotion = str(raw.emotion, 60);
  if (emotion) analysis.emotion = emotion.toLowerCase();
  if (typeof raw.hasFace === "boolean") analysis.hasFace = raw.hasFace;
  return analysis;
}

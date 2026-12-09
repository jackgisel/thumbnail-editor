import type { Shadow, TextHighlight, TextLayer } from "@thumbnail-editor/editor-core/schema";
import { capBand, fontWeight, measureText, type HeadlineFont } from "./fonts";
import { BADGE_ZONE } from "./archetypes/calibration";
import { baseLayer, clamp, intersect, round, type Rect } from "./geometry";
import { ACCENT_COLORS, type AccentName, type Slots, type TypeStyle } from "./types";

/** Planner type style → real font (all loaded by apps/web/index.html). */
export function fontFor(style: TypeStyle | undefined, fallback: HeadlineFont): HeadlineFont {
  switch (style) {
    case "impact":
      return "Anton";
    case "condensed":
      return "Bebas Neue";
    case "tall":
      return "League Gothic";
    case "wide":
      return "Montserrat";
    default:
      return fallback;
  }
}

/** Fonts that only have capitals or read best in capitals. */
const UPPERCASE_FONTS = new Set<HeadlineFont>(["Anton", "Bebas Neue", "League Gothic", "Oswald", "Barlow Condensed"]);

/** Text with no outline, only a soft shadow: how most reference headlines are set. */
export const NO_OUTLINE = { stroke: null, shadow: { color: "rgba(0,0,0,0.55)", blur: 18, offsetX: 0, offsetY: 4 } } as const;

export const SOFT_SHADOW: Shadow = { color: "rgba(0,0,0,0.6)", blur: 22, offsetX: 0, offsetY: 8 };

export function strokeFor(fontSize: number): number {
  return Math.round(clamp(fontSize * 0.085, 6, 14));
}

export interface HeadlineSpec {
  name?: string;
  text: string;
  font: HeadlineFont;
  region: Rect;
  align?: "left" | "center" | "right";
  valign?: "top" | "center" | "bottom";
  maxLines?: number;
  /** Fewest lines to break into (when there are enough words). */
  minLines?: number;
  /** Two-line breaks put only the last word on line 2 (the punchline). */
  punchlineLast?: boolean;
  maxFontSize?: number;
  /** Largest cap height in px (caps the size like a reference measurement). */
  maxCapHeight?: number;
  minFontSize?: number;
  lineHeight?: number;
  fill?: string;
  /** Black outline by default; null for none. */
  stroke?: string | null;
  strokeWidth?: number;
  shadow?: Shadow | null;
  highlights?: TextHighlight[];
  letterSpacing?: number;
  uppercase?: boolean;
  rotation?: number;
}

export interface HeadlineResult {
  layer: TextLayer;
  /** Visual bounds of the glyphs incl. outline, canvas px. */
  bounds: Rect;
  fontSize: number;
  lines: string[];
}

/** Every way to split `words` into `n` consecutive lines. */
function breakings(words: string[], n: number): string[][] {
  if (n === 1) return [[words.join(" ")]];
  const out: string[][] = [];
  for (let i = 1; i <= words.length - n + 1; i++) {
    const head = words.slice(0, i).join(" ");
    for (const rest of breakings(words.slice(i), n - 1)) out.push([head, ...rest]);
  }
  return out;
}

export function normalizeHeadline(text: string, font: HeadlineFont, uppercase?: boolean): string {
  const clean = text.replace(/\s+/g, " ").trim();
  const upper = uppercase ?? UPPERCASE_FONTS.has(font);
  return upper ? clean.toUpperCase() : clean;
}

/**
 * Lay out a short headline as large as it fits in `region`: tries every line
 * split up to `maxLines`, picks the biggest font size (ties → fewer lines),
 * and positions the box so the cap glyphs sit inside the region. The layer
 * also has autoFit on, so the renderer shrinks it if real metrics differ.
 */
/**
 * Lay out a headline in its region, kept clear of YouTube's video-length
 * badge (bottom-right). When the text would reach under the badge, the region
 * is narrowed to end left of it or raised to end above it, whichever keeps the
 * text larger.
 */
export function layoutHeadline(spec: HeadlineSpec): HeadlineResult {
  const first = layoutIn(spec);
  if (!intersect(first.bounds, BADGE_ZONE)) return first;
  const r = spec.region;
  const gap = 12;
  const tries: Rect[] = [
    { ...r, width: BADGE_ZONE.x - gap - r.x },
    { ...r, height: BADGE_ZONE.y - gap - r.y },
  ];
  // A short region low on the canvas can move up whole instead of shrinking.
  const liftedY = Math.max(16, Math.min(r.y, BADGE_ZONE.y - gap - r.height));
  tries.push({ ...r, y: liftedY, height: Math.min(r.height, BADGE_ZONE.y - gap - liftedY) });
  const usable = tries.filter((t) => t.width > 40 && t.height > 20);
  const options = usable.map((region) => layoutIn({ ...spec, region })).filter((o) => !intersect(o.bounds, BADGE_ZONE));
  if (!options.length) return first;
  return options.reduce((a, b) => (b.fontSize > a.fontSize ? b : a));
}

function layoutIn(spec: HeadlineSpec): HeadlineResult {
  const font = spec.font;
  const text = normalizeHeadline(spec.text, font, spec.uppercase);
  const words = text.split(" ").filter(Boolean);
  const lh = spec.lineHeight ?? (UPPERCASE_FONTS.has(font) ? 0.98 : 1.02);
  const maxLines = Math.max(1, Math.min(spec.maxLines ?? 3, words.length || 1));
  const ls = spec.letterSpacing ?? 0;
  const band = capBand(font, 100);
  const capH = (band.bottom - Math.min(0, band.top) - Math.max(0, band.top)) / 100;
  const capLimit = spec.maxCapHeight ? spec.maxCapHeight / ((band.bottom - band.top) / 100) : Infinity;
  const maxFont = Math.min(spec.maxFontSize ?? 260, 400, capLimit);
  const minFont = Math.min(spec.minFontSize ?? 28, maxFont);

  let best: { lines: string[]; size: number; score: number } | null = null;
  const minLines = Math.max(1, Math.min(spec.minLines ?? 1, maxLines));
  for (let n = minLines; n <= maxLines; n++) {
    const all = breakings(words.length ? words : [text], n);
    const options = spec.punchlineLast && n === 2 && words.length >= 2 ? [[words.slice(0, -1).join(" "), words[words.length - 1]]] : all;
    for (const lines of options) {
      // Stroke and a little slack for metric differences take width.
      const fit = (size: number) => {
        const stroke = spec.stroke === null ? 0 : (spec.strokeWidth ?? strokeFor(size));
        const widest = Math.max(...lines.map((l) => measureText(l, font, size, ls)));
        const height = ((n - 1) * lh + capH) * size;
        return widest + stroke * 2 <= spec.region.width * 0.97 && height + stroke * 2 <= spec.region.height;
      };
      // Binary search the largest size that fits.
      let lo = minFont;
      let hi = maxFont;
      if (!fit(lo)) {
        lo = 4;
      }
      for (let i = 0; i < 18; i++) {
        const mid = (lo + hi) / 2;
        if (fit(mid)) lo = mid;
        else hi = mid;
      }
      const size = Math.floor(lo);
      // Balanced lines read better; prefer fewer lines when sizes are close.
      const widths = lines.map((l) => measureText(l, font, size, ls));
      const balance = Math.min(...widths) / Math.max(...widths);
      const score = size * (1 - 0.06 * (n - 1)) * (n > 1 ? 0.85 + 0.15 * balance : 1);
      if (!best || score > best.score) best = { lines, size, score };
    }
  }
  const { lines, size } = best!;
  const stroke = spec.stroke === null ? 0 : (spec.strokeWidth ?? strokeFor(size));
  const cap = capBand(font, size);
  const blockH = (lines.length - 1) * lh * size + (cap.bottom - cap.top);
  const align = spec.align ?? "center";
  const valign = spec.valign ?? "center";
  const r = spec.region;
  const visualTop =
    valign === "top" ? r.y + stroke : valign === "bottom" ? r.y + r.height - blockH - stroke : r.y + (r.height - blockH) / 2;
  const boxY = visualTop - cap.top;
  const boxH = lines.length * lh * size + size * 0.25;
  const widest = Math.max(...lines.map((l) => measureText(l, font, size, ls)));
  const left = align === "left" ? r.x + stroke : align === "right" ? r.x + r.width - stroke - widest : r.x + (r.width - widest) / 2;

  // Box: the region's width (so the renderer never wraps) positioned for the alignment.
  const box: Rect = { x: r.x + (align === "left" ? stroke : align === "right" ? -stroke : 0), y: boxY, width: r.width, height: boxH };
  const layer: TextLayer = {
    ...baseLayer(spec.name ?? "Headline", box),
    type: "text",
    text: lines.join("\n"),
    fontSize: size,
    fontFamily: font,
    fontWeight: fontWeight(font),
    fill: spec.fill ?? "#FFFFFF",
    align,
    lineHeight: lh,
    autoFit: true,
  };
  if (spec.stroke !== null) {
    layer.stroke = spec.stroke ?? "#000000";
    layer.strokeWidth = stroke;
  }
  if (spec.shadow !== null) layer.shadow = spec.shadow ?? SOFT_SHADOW;
  if (spec.highlights?.length) layer.highlights = spec.highlights;
  if (ls) layer.letterSpacing = ls;
  if (spec.rotation) layer.rotation = spec.rotation;
  return {
    layer,
    bounds: {
      x: round(left - stroke),
      y: round(visualTop - stroke),
      width: round(widest + stroke * 2),
      height: round(blockH + stroke * 2),
    },
    fontSize: size,
    lines,
  };
}

export function accentHex(name: AccentName | undefined, fallback: string = ACCENT_COLORS.yellow): string {
  return name && name in ACCENT_COLORS ? ACCENT_COLORS[name] : fallback;
}

/**
 * Per-word highlights from the slots: `wordColors` wins, else `accentWords`
 * in `accentColor`. Words not in the headline are dropped. When the base
 * fill equals the accent, the accent is swapped to keep it visible.
 */
export function highlightsFor(slots: Slots, headline: string, baseFill: string): TextHighlight[] {
  const words = new Set(
    headline
      .toUpperCase()
      .split(/\s+/)
      .map((w) => w.replace(/^[^\p{L}\p{N}$]+|[^\p{L}\p{N}%]+$/gu, ""))
      .filter(Boolean),
  );
  const out: TextHighlight[] = [];
  const add = (word: string, fill: string) => {
    const w = word.trim();
    const key = w.toUpperCase().replace(/^[^\p{L}\p{N}$]+|[^\p{L}\p{N}%]+$/gu, "");
    if (!key || !words.has(key)) return;
    if (fill.toUpperCase() === baseFill.toUpperCase()) return;
    if (!out.some((h) => h.text.toUpperCase() === w.toUpperCase())) out.push({ text: w, fill });
  };
  if (slots.wordColors && Object.keys(slots.wordColors).length) {
    for (const [word, color] of Object.entries(slots.wordColors)) add(word, accentHex(color));
  } else {
    let accent = accentHex(slots.accentColor);
    if (accent.toUpperCase() === baseFill.toUpperCase()) accent = baseFill.toUpperCase() === "#FFFFFF" ? ACCENT_COLORS.yellow : "#FFFFFF";
    for (const w of slots.accentWords ?? []) add(w, accent);
  }
  return out;
}

/** Visual bounds (cap band incl. outline) of a text layer laid out by this module. */
export function textBounds(layer: TextLayer): Rect {
  const font = (layer.fontFamily as HeadlineFont) ?? "Anton";
  const lines = layer.text.split("\n");
  const size = layer.fontSize;
  const lh = layer.lineHeight ?? 1.2;
  const stroke = layer.stroke ? (layer.strokeWidth ?? 0) : 0;
  const widest = Math.max(...lines.map((l) => measureText(l, font, size, layer.letterSpacing ?? 0)));
  const cap = capBand(font, size);
  const left = layer.align === "left" ? layer.x : layer.align === "right" ? layer.x + layer.width - widest : layer.x + (layer.width - widest) / 2;
  const top = layer.y + cap.top;
  const height = (lines.length - 1) * lh * size + (cap.bottom - cap.top);
  return { x: left - stroke, y: top - stroke, width: widest + stroke * 2, height: height + stroke * 2 };
}

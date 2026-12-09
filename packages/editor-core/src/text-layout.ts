import type { TextHighlight } from "./types";

/*
 * DOM-free text layout: highlight matching, word wrapping with per-run
 * styles, and auto-fit. render.ts supplies a `measure` backed by canvas;
 * tests supply a fake one.
 */

/** A styled slice of a word. `style` is an index into highlights, or -1 for the base style. */
export type TextRun = { text: string; style: number; x: number; width: number };
export type TextLine = { runs: TextRun[]; width: number };

/** measure(text) → advance width in px, including any letter spacing. */
export type Measure = (text: string) => number;

const WORD_CHAR = "[\\p{L}\\p{N}_]";

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * For each character of `text`, the index of the highlight that colors it
 * (-1 = none). Matching is case-insensitive; a match may not start or end
 * inside a word, so "LOTUS" matches "Lotus," but not "LOTUSES". Whitespace
 * inside a phrase matches any run of whitespace (including line breaks).
 * When highlights overlap, the earlier one wins.
 */
export function matchHighlights(text: string, highlights: readonly TextHighlight[] | undefined): Int16Array {
  const styles = new Int16Array(text.length).fill(-1);
  if (!highlights || highlights.length === 0) return styles;
  highlights.forEach((h, index) => {
    const needle = h.text.trim();
    if (!needle) return;
    const body = needle.split(/\s+/).map(escapeRegExp).join("\\s+");
    let re: RegExp;
    try {
      re = new RegExp(`(?<!${WORD_CHAR})${body}(?!${WORD_CHAR})`, "giu");
    } catch {
      return;
    }
    for (const m of text.matchAll(re)) {
      const start = m.index ?? 0;
      for (let i = start; i < start + m[0].length; i += 1) {
        if (styles[i] === -1) styles[i] = index;
      }
    }
  });
  return styles;
}

type Word = { width: number; runs: Omit<TextRun, "x">[] };

/**
 * Lay out text into lines of styled runs. "\n" forces a break, paragraphs
 * wrap on spaces to `maxWidth`, and a single word wider than maxWidth gets
 * its own line. Run `x` is relative to the line start.
 */
export function layoutStyledText(
  text: string,
  highlights: readonly TextHighlight[] | undefined,
  maxWidth: number,
  measure: Measure,
): TextLine[] {
  const styles = matchHighlights(text, highlights);
  const space = measure(" ");
  const lines: TextLine[] = [];
  const re = /[^\S\r\n]+|\r?\n|[^\s]+/g;
  let current: Word[] = [];
  let currentWidth = 0;

  const flush = () => {
    const runs: TextRun[] = [];
    let x = 0;
    current.forEach((word, i) => {
      if (i > 0) x += space;
      for (const run of word.runs) {
        runs.push({ ...run, x });
        x += run.width;
      }
    });
    lines.push({ runs, width: currentWidth });
    current = [];
    currentWidth = 0;
  };

  for (const m of text.matchAll(re)) {
    const token = m[0];
    const start = m.index ?? 0;
    if (token === "\n" || token === "\r\n") {
      flush();
      continue;
    }
    if (/^\s+$/.test(token)) continue;
    const runs: Omit<TextRun, "x">[] = [];
    let i = start;
    const end = start + token.length;
    while (i < end) {
      const style = styles[i];
      let j = i + 1;
      while (j < end && styles[j] === style) j += 1;
      const part = text.slice(i, j);
      runs.push({ text: part, style, width: measure(part) });
      i = j;
    }
    const width = runs.reduce((sum, r) => sum + r.width, 0);
    const word: Word = { width, runs };
    const next = current.length ? currentWidth + space + width : width;
    if (current.length && next > maxWidth) {
      flush();
      current.push(word);
      currentWidth = width;
    } else {
      current.push(word);
      currentWidth = next;
    }
  }
  // Every paragraph (including an empty last one) is at least one line.
  flush();
  return lines;
}

/** Height of a block of `lineCount` lines (last line counts as one fontSize). */
export function textBlockHeight(lineCount: number, fontSize: number, lineHeight: number): number {
  return Math.max(0, lineCount - 1) * fontSize * lineHeight + fontSize;
}

/**
 * Largest font size ≤ `maxSize` (and ≥ `minSize`) at which the text fits:
 * every line no wider than `width` and the block no taller than `height`.
 * `layoutAt(size)` lays the text out at that size. Never grows the text.
 */
export function fitFontSize(
  maxSize: number,
  minSize: number,
  width: number,
  height: number,
  lineHeight: number,
  layoutAt: (size: number) => TextLine[],
): number {
  const fits = (size: number) => {
    const lines = layoutAt(size);
    if (textBlockHeight(lines.length, size, lineHeight) > height + 0.5) return false;
    return lines.every((l) => l.width <= width + 0.5);
  };
  if (maxSize <= minSize || fits(maxSize)) return maxSize;
  let lo = minSize;
  let hi = maxSize;
  for (let i = 0; i < 14 && hi - lo > 0.25; i += 1) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) lo = mid;
    else hi = mid;
  }
  return Math.floor(lo * 4) / 4;
}

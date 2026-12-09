import { ARCHETYPES } from "./archetypes";
import { match } from "./json";
import { cleanHeadline, retarget } from "./plan";
import { ARCHETYPE_IDS, TYPE_STYLES, type ArchetypeId, type Concept, type Critique, type Fix, type Slots, type Tweaks } from "./types";

/** Everything the loop varies for one variant. */
export interface VariantState {
  concept: Concept;
  /** Photo slot → photo id actually used. */
  photoIds: Record<string, string>;
  tweaks: Tweaks;
}

export interface FixOutcome {
  state: VariantState;
  /** Slots whose photo should be replaced by the loop (change_photo). */
  replacePhotos: string[];
  /** Fixes that changed something. */
  applied: Fix[];
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const DEFAULT_BG_BRIGHTNESS = 0.6;

function mainSlot(c: Concept): string {
  return ARCHETYPES[c.archetype].photoSlots[0]?.key ?? "subject";
}

/** Apply critic fixes as slot-level edits. Pure: returns a new state. */
export function applyFixes(state: VariantState, fixes: Fix[]): FixOutcome {
  let concept: Concept = { ...state.concept, photos: { ...state.concept.photos } };
  const tweaks: Tweaks = { ...state.tweaks, flip: { ...(state.tweaks.flip ?? {}) } };
  let photoIds = { ...state.photoIds };
  const replacePhotos: string[] = [];
  const applied: Fix[] = [];

  for (const fix of fixes) {
    const spec = ARCHETYPES[concept.archetype];
    switch (fix.type) {
      case "headline": {
        if (!fix.value || spec.headlineWords[1] === 0) break;
        const headline = cleanHeadline(fix.value, Math.max(1, spec.headlineWords[1]));
        if (!headline || headline.toUpperCase() === concept.headline.toUpperCase()) break;
        const words = new Set(headline.toUpperCase().split(/\s+/));
        concept = {
          ...concept,
          headline,
          accentWords: concept.accentWords.filter((w) => words.has(w.toUpperCase())),
        };
        if (!concept.accentWords.length) {
          // Keep one accent: the longest word.
          const longest = headline.split(/\s+/).sort((a, b) => b.length - a.length)[0];
          if (longest && headline.split(/\s+/).length > 1) concept.accentWords = [longest];
        }
        delete concept.wordColors;
        applied.push(fix);
        break;
      }
      case "accent": {
        const word = fix.value?.trim();
        if (!word || !concept.headline.toUpperCase().split(/\s+/).includes(word.toUpperCase())) break;
        concept = { ...concept, accentWords: [word], accentColor: fix.color ?? concept.accentColor };
        delete concept.wordColors;
        applied.push(fix);
        break;
      }
      case "enlarge_subject":
        tweaks.subjectScale = clamp((tweaks.subjectScale ?? 1) * 1.15, 0.7, 1.4);
        applied.push(fix);
        break;
      case "shrink_subject":
        tweaks.subjectScale = clamp((tweaks.subjectScale ?? 1) * 0.87, 0.7, 1.4);
        applied.push(fix);
        break;
      case "enlarge_text":
        tweaks.textScale = clamp((tweaks.textScale ?? 1) * 1.15, 0.7, 1.3);
        // Text already fills its region; give it room by shrinking the subject a bit.
        tweaks.subjectScale = clamp((tweaks.subjectScale ?? 1) * 0.93, 0.7, 1.4);
        applied.push(fix);
        break;
      case "brighten_background":
        tweaks.backgroundBrightness = clamp((tweaks.backgroundBrightness ?? DEFAULT_BG_BRIGHTNESS) + 0.15, 0.3, 1.2);
        applied.push(fix);
        break;
      case "darken_background":
        tweaks.backgroundBrightness = clamp((tweaks.backgroundBrightness ?? DEFAULT_BG_BRIGHTNESS) - 0.15, 0.3, 1.2);
        applied.push(fix);
        break;
      case "flip_subject": {
        const slot = spec.photoSlots.find((s) => s.key === fix.value)?.key ?? mainSlot(concept);
        tweaks.flip![slot] = !tweaks.flip![slot];
        applied.push(fix);
        break;
      }
      case "swap_side":
        concept = { ...concept, side: concept.side === "right" ? "left" : "right" };
        applied.push(fix);
        break;
      case "change_photo": {
        const slot = spec.photoSlots.find((s) => s.key === fix.value)?.key ?? mainSlot(concept);
        if (!replacePhotos.includes(slot)) replacePhotos.push(slot);
        applied.push(fix);
        break;
      }
      case "change_archetype": {
        const id = match(fix.value, ARCHETYPE_IDS);
        if (!id || id === concept.archetype) break;
        // Carry the photos over by slot order.
        const oldKeys = spec.photoSlots.map((s) => s.key);
        const nextSpec = ARCHETYPES[id];
        const nextIds: Record<string, string> = {};
        nextSpec.photoSlots.forEach((s, i) => {
          const id0 = photoIds[oldKeys[i]];
          if (id0) nextIds[s.key] = id0;
        });
        concept = retarget(concept, id);
        photoIds = nextIds;
        tweaks.flip = {};
        applied.push(fix);
        break;
      }
      case "change_font": {
        const t = match(fix.value, TYPE_STYLES);
        if (!t || t === concept.type) break;
        concept = { ...concept, type: t };
        applied.push(fix);
        break;
      }
    }
  }
  return { state: { concept, photoIds, tweaks }, replacePhotos, applied };
}

/** Slots for the compiler from a variant state. */
export function toSlots(state: VariantState): Slots {
  const c = state.concept;
  const flip: Record<string, boolean> = { ...(state.tweaks.flip ?? {}) };
  for (const k of c.flip ?? []) if (flip[k] === undefined) flip[k] = true;
  const slots: Slots = {
    headline: c.headline,
    accentWords: c.accentWords,
    accentColor: c.accentColor,
    photos: { ...state.photoIds },
    tone: c.tone,
    type: c.type,
    tweaks: { ...state.tweaks, flip },
  };
  if (c.wordColors) slots.wordColors = c.wordColors;
  if (c.secondary) slots.secondary = c.secondary;
  if (c.kicker) slots.kicker = c.kicker;
  if (c.labels) slots.labels = c.labels;
  if (c.labelColors) slots.labelColors = c.labelColors;
  if (c.side) slots.side = c.side;
  return slots;
}

/**
 * Deterministic fixes from the critic's scores, for when a weak model scores
 * a problem but doesn't name the fix: low emotion → another photo of the
 * person; no focal point in a multi-photo layout → a single-face layout.
 */
export function deriveFixes(critique: Critique, concept: Concept, usedArchetypes: ArchetypeId[] = []): Fix[] {
  const out: Fix[] = [];
  const spec = ARCHETYPES[concept.archetype];
  const lead = spec.photoSlots[0];
  if (critique.scores.emotion <= 4 && lead?.wantsFace) {
    out.push({ type: "change_photo", value: lead.key, reason: "low emotion: try a more expressive photo" });
  }
  const multi = ["three-panel", "versus-split", "subject-labels"].includes(concept.archetype);
  if (critique.scores.focus <= 4 && multi) {
    const target = (["face-text", "dramatic-duo", "inset-quote"] as ArchetypeId[]).find((a) => !usedArchetypes.includes(a)) ?? "face-text";
    out.push({ type: "change_archetype", value: target, reason: "no single focal point" });
  }
  if (critique.scores.readability <= 5 && !critique.fixes.some((f) => f.type === "enlarge_text" || f.type === "headline")) {
    out.push({ type: "enlarge_text", reason: "text hard to read at feed size" });
  }
  return out;
}

/** Critic fixes first, then derived ones of a type not already present; at most `max`. */
export function mergeFixes(critic: Fix[], derived: Fix[], max = 2): Fix[] {
  const out = [...critic];
  for (const f of derived) if (!out.some((x) => x.type === f.type)) out.push(f);
  // A layout change makes most other fixes moot; do it on its own.
  const arch = out.find((f) => f.type === "change_archetype");
  if (arch) return [arch, ...out.filter((f) => f.type === "headline" || f.type === "change_photo").slice(0, max - 1)];
  return out.slice(0, max);
}

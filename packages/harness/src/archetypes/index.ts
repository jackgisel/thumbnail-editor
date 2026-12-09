import type { Document } from "@thumbnail-editor/editor-core/schema";
import { hasCutout, hasFace } from "../geometry";
import type { ArchetypeId, ArchetypeSpec, CompileOptions, PhotoMeta, Slots } from "../types";
import { dramaticDuo } from "./dramatic-duo";
import { faceText } from "./face-text";
import { insetQuote } from "./inset-quote";
import { posterText } from "./poster-text";
import { seriesPoster } from "./series-poster";
import { stickerCutout } from "./sticker-cutout";
import { subjectLabels } from "./subject-labels";
import { threePanel } from "./three-panel";
import { titleBehind } from "./title-behind";
import { versusSplit } from "./versus-split";

export const ARCHETYPES: Record<ArchetypeId, ArchetypeSpec> = {
  "face-text": faceText,
  "versus-split": versusSplit,
  "three-panel": threePanel,
  "subject-labels": subjectLabels,
  "dramatic-duo": dramaticDuo,
  "sticker-cutout": stickerCutout,
  "inset-quote": insetQuote,
  "poster-text": posterText,
  "series-poster": seriesPoster,
  "title-behind": titleBehind,
};

export function getArchetype(id: string): ArchetypeSpec | null {
  return (ARCHETYPES as Record<string, ArchetypeSpec>)[id] ?? null;
}

export function compileArchetype(id: ArchetypeId, slots: Slots, photos: PhotoMeta[], options?: CompileOptions): Document {
  const spec = ARCHETYPES[id];
  if (!spec) throw new Error(`unknown archetype ${id}`);
  return spec.compile(slots, photos, options);
}

/**
 * How well a set of photos suits an archetype, 0–1: required slots filled,
 * faces where faces are wanted, cutouts where they are required/preferred.
 */
export function archetypeFit(id: ArchetypeId, photos: PhotoMeta[], options: CompileOptions = {}): number {
  const spec = ARCHETYPES[id];
  const required = spec.photoSlots.filter((s) => !s.optional);
  if (!required.length) return 1;
  const pool = [...photos];
  let score = 0;
  for (const slot of required) {
    const i = pool.findIndex((p) => (!slot.wantsFace || hasFace(p)) && (slot.cutout !== "required" || (options.useCutouts !== false && hasCutout(p))));
    if (i >= 0) {
      score += 1;
      pool.splice(i, 1);
    } else if (pool.length) {
      score += slot.cutout === "required" ? 0.3 : 0.6;
      pool.splice(0, 1);
    }
  }
  return score / required.length;
}

/** Markdown catalog for prompts and the MCP list_archetypes tool. */
export function archetypeCatalog(): string {
  return Object.values(ARCHETYPES)
    .map((a) => {
      const slots = a.photoSlots
        .map((s) => `\`${s.key}\`${s.optional ? " (optional)" : ""}: ${s.role}${s.cutout === "required" ? " [needs cutout]" : ""}`)
        .join("; ");
      const text = [
        a.headlineWords[1] > 0 ? `headline ${a.headlineWords[0]}–${a.headlineWords[1]} words` : "no headline (labels only)",
        a.secondary ? `secondary = ${a.secondary}` : "",
        a.kicker ? `kicker = ${a.kicker}` : "",
        a.labels ? `labels = ${a.labels} short labels (1–2 words each) + labelColors` : "",
      ]
        .filter(Boolean)
        .join("; ");
      return `- **${a.id}** — ${a.look}\n  When: ${a.whenToUse}\n  Photos: ${slots}\n  Text: ${text}`;
    })
    .join("\n");
}

export { dramaticDuo, faceText, insetQuote, posterText, seriesPoster, stickerCutout, subjectLabels, threePanel, titleBehind, versusSplit };

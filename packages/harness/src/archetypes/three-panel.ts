import type { Layer, TextHighlight } from "@thumbnail-editor/editor-core/schema";
import { placePanel, type Rect } from "../geometry";
import { highlightsFor, layoutHeadline } from "../text";
import { ACCENT_COLORS, type ArchetypeSpec, type PhotoMeta } from "../types";
import { REF } from "./calibration";
import { H, W, backdrop, doc, flipped, headlineOf, rect, resolvePhotos, scrim, textScale } from "./common";

const GAP = 8;

/**
 * Three vertical photo panels (steps, stages, examples) with a one-line
 * headline across the top in per-word colors (THE / LOTUS / METHOD).
 */
export const threePanel: ArchetypeSpec = {
  id: "three-panel",
  name: "Three panels",
  look: "Three vertical photo panels side by side, one-line headline across the top with each word in its own color.",
  whenToUse: "Methods, steps, routines, lists, transformations over time, 'X things' videos, anything with three beats or examples.",
  photoSlots: [
    { key: "panel1", role: "first step/example", kind: "any", wantsFace: false, cutout: "no" },
    { key: "panel2", role: "second step/example (the most striking one goes here, it is in the middle)", kind: "any", wantsFace: false, cutout: "no" },
    { key: "panel3", role: "third step/example", kind: "any", wantsFace: false, cutout: "no" },
  ],
  headlineWords: [1, 4],
  compile(slots, photos, options) {
    const p = resolvePhotos(threePanel.photoSlots, slots, photos, options);
    const layers: Layer[] = [backdrop(slots.tone)];
    const pw = (W - GAP * 2) / 3;
    const keys = ["panel1", "panel2", "panel3"] as const;
    const available = keys.map((k) => p[k]).filter((x): x is PhotoMeta => !!x);
    keys.forEach((key, i) => {
      // Too few photos: reuse one, mirrored, so the grid stays full.
      const photo = p[key] ?? available[i % Math.max(1, available.length)];
      if (!photo) return;
      const reused = !p[key];
      const box: Rect = { x: i * (pw + GAP), y: 0, width: pw, height: H };
      // Subjects sit below the headline band.
      const placed = placePanel(photo, box, { at: { x: 0.5, y: 0.6 }, faceFrac: 0.26, flip: flipped(slots, key) !== reused, name: `Panel ${i + 1}` });
      placed.layer.filter = { contrast: 1.08, saturation: 1.2 };
      layers.push(placed.layer);
    });
    for (let i = 1; i < 3; i++) layers.push(rect(`Divider ${i}`, { x: i * (pw + GAP) - GAP, y: 0, width: GAP, height: H }, "#000000"));
    layers.push(scrim("top", H * 0.42, 0.8));

    // The reference uses a heavy geometric sans; the font is part of the look.
    const font = "Montserrat" as const;
    const head = layoutHeadline({
      text: headlineOf(slots, "THE METHOD"),
      font,
      region: { x: 48, y: 26, width: W - 96, height: 170 * textScale(slots) },
      align: "center",
      valign: "top",
      maxLines: 1,
      maxFontSize: 150 * textScale(slots),
      maxCapHeight: H * REF.threePanel.capHeight * textScale(slots),
      uppercase: true,
      fill: "#FFFFFF",
    });
    const words = head.layer.text.split(/\s+/);
    let hl: TextHighlight[] = highlightsFor(slots, words.join(" "), "#FFFFFF");
    if (!hl.length && words.length >= 2) {
      // Default palette: first word white, then red, then yellow.
      const palette = [ACCENT_COLORS.red, ACCENT_COLORS.yellow];
      hl = words.slice(1).map((w, i) => ({ text: w, fill: palette[i % 2] }));
    }
    if (hl.length) head.layer.highlights = hl;
    layers.push(head.layer);
    return doc("#000000", layers);
  },
};

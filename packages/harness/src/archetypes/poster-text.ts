import type { Layer } from "@thumbnail-editor/editor-core/schema";
import { coverCrop, faceBox, focusPoint, largest, mapToCanvas, overlapArea, type Rect } from "../geometry";
import { accentHex, fontFor, highlightsFor, layoutHeadline } from "../text";
import { ACCENT_COLORS, type ArchetypeSpec, type PhotoMeta } from "../types";
import { REF } from "./calibration";
import { H, W, backdrop, doc, flipped, photoBackground, resolvePhotos, scrim, textScale } from "./common";

type Corner = "top-right" | "top-left" | "bottom-left" | "bottom-right" | "top" | "bottom" | "left" | "right";

const REGIONS: Record<Corner, Rect> = {
  "top-right": { x: W * 0.46, y: 30, width: W * 0.54 - 36, height: H * 0.5 },
  "top-left": { x: 36, y: 30, width: W * 0.54 - 36, height: H * 0.5 },
  "bottom-left": { x: 36, y: H * 0.5 - 30, width: W * 0.54 - 36, height: H * 0.5 },
  "bottom-right": { x: W * 0.46, y: H * 0.5 - 30, width: W * 0.54 - 36, height: H * 0.5 },
  // Fallbacks when every corner has a subject in it: a band or a column.
  top: { x: 36, y: 24, width: W - 72, height: H * 0.3 },
  bottom: { x: 36, y: H * 0.7 - 24, width: W - 72, height: H * 0.3 },
  left: { x: 36, y: 30, width: W * 0.36, height: H - 60 },
  right: { x: W * 0.64 - 36, y: 30, width: W * 0.36, height: H - 60 },
};

/** The corner whose text region covers the least of the photo's subjects. */
export function emptiestCorner(bg: { crop?: Rect } & Rect, photo: PhotoMeta | null): Corner {
  const boxes: Rect[] = [];
  if (photo) {
    const face = faceBox(photo);
    const person = largest(photo, "person");
    const cut = photo.cutoutBox ?? null;
    for (const b of [face, person, cut]) if (b) boxes.push(mapToCanvas(bg, b));
    if (!boxes.length) {
      // No subject data: assume the subject sits around the focus point.
      const f = focusPoint(photo);
      boxes.push(mapToCanvas(bg, { x: f.x - 0.15, y: f.y - 0.2, width: 0.3, height: 0.4 }));
    }
  }
  const order: Corner[] = ["top-right", "top-left", "bottom-left", "bottom-right", "top", "bottom", "left", "right"];
  // Faces weigh heavily; corners beat bands, and top beats bottom on ties
  // (titles read first). Small penalties only break ties.
  const penalty = (c: Corner, i: number) => i * 1500 + (c.startsWith("bottom") ? 2000 : 0);
  const cost = (c: Corner) => boxes.reduce((s, b, i) => s + overlapArea(REGIONS[c], b) * (i === 0 ? 20 : 1), 0) + penalty(c, order.indexOf(c));
  return order.reduce((a, c) => (cost(c) < cost(a) ? c : a));
}

/**
 * The image is the art (illustration, landscape, scene); a huge condensed
 * yellow/white text block with a heavy black outline sits in its emptiest
 * corner ("WAITING FOR WW3").
 */
export const posterText: ArchetypeSpec = {
  id: "poster-text",
  name: "Poster text",
  look: "One striking full-bleed image with a huge condensed yellow (or white) text block, heavy black outline, in its emptiest corner.",
  whenToUse: "The image itself is the hook (illustration, place, object, map, disaster, landscape): history, geography, science, mystery, essays without a host.",
  photoSlots: [{ key: "image", role: "one striking image that tells the story on its own", kind: "scene", wantsFace: false, cutout: "no" }],
  headlineWords: [2, 5],
  compile(slots, photos, options) {
    const p = resolvePhotos(posterText.photoSlots, slots, photos, options);
    const layers: Layer[] = [];
    let corner: Corner = "top-right";
    if (p.image) {
      const flip = flipped(slots, "image");
      const crop = coverCrop(p.image, W, H, focusPoint(p.image), { x: 0.5, y: 0.5 }, 1);
      const bg = photoBackground(p.image, { crop, flip, contrast: 1.1, saturation: 1.15, brightness: slots.tweaks?.backgroundBrightness, vignette: 0.35 });
      layers.push(bg);
      corner = emptiestCorner(bg, p.image);
    } else {
      layers.push(backdrop(slots.tone));
    }
    layers.push(scrim(corner === "left" || corner === "right" ? corner : corner.startsWith("top") ? "top" : "bottom", corner === "left" || corner === "right" ? W * 0.45 : H * 0.45, 0.35));
    const accent = slots.accentColor === "white" ? "#FFFFFF" : accentHex(slots.accentColor, ACCENT_COLORS.yellow);
    const region = REGIONS[corner];
    const head = layoutHeadline({
      text: (slots.headline ?? "").trim() || "THE STORY",
      font: fontFor(slots.type, "Anton"),
      region,
      align: corner.endsWith("right") ? "right" : corner === "top" || corner === "bottom" ? "center" : "left",
      valign: corner.startsWith("top") ? "top" : corner.startsWith("bottom") ? "bottom" : "center",
      maxLines: 3,
      maxFontSize: 200 * textScale(slots),
      maxCapHeight: H * REF.posterText.capHeight * textScale(slots),
      fill: accent,
      strokeWidth: 14,
      shadow: { color: "rgba(0,0,0,0.7)", blur: 24, offsetX: 0, offsetY: 10 },
    });
    const hl = highlightsFor(slots, head.layer.text.replace(/\n/g, " "), accent);
    if (hl.length) head.layer.highlights = hl;
    layers.push(head.layer);
    return doc("#000000", layers);
  },
};

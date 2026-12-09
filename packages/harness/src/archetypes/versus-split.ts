import type { Layer } from "@thumbnail-editor/editor-core/schema";
import { placePanel, type Rect } from "../geometry";
import { highlightsFor, layoutHeadline } from "../text";
import type { ArchetypeSpec } from "../types";
import { REF } from "./calibration";
import { H, W, backdrop, doc, flipped, headlineOf, polygon, resolvePhotos, textScale } from "./common";

const R = REF.versusSplit;
/** Slash runs from (TOP_X, 0) to (BOTTOM_X, H). */
const TOP_X = W * R.slashTopX;
const BOTTOM_X = W * R.slashBottomX;
const SLASH = R.slashWidth;

/**
 * Two photos side by side split by a thin white slash, a two-line quote
 * right-aligned against the slash in the lower left (the "bar rescue" look).
 * The left panel is wider: the host and the quote share it.
 */
export const versusSplit: ArchetypeSpec = {
  id: "versus-split",
  name: "Versus split",
  look: "Two photo panels split by a thin white slash, a short quote in white/yellow against the slash, lower left.",
  whenToUse: "Conflict, confrontation, before/after, A vs B, two people reacting to each other, debates.",
  photoSlots: [
    { key: "left", role: "first person or side A (face visible)", kind: "person", wantsFace: true, cutout: "no" },
    { key: "right", role: "second person or side B (face visible)", kind: "person", wantsFace: true, cutout: "no" },
  ],
  headlineWords: [1, 5],
  compile(slots, photos, options) {
    const p = resolvePhotos(versusSplit.photoSlots, slots, photos, options);
    const layers: Layer[] = [backdrop(slots.tone)];
    const leftBox: Rect = { x: 0, y: 0, width: TOP_X + SLASH, height: H };
    let leftFaceBottom = 0;
    if (p.left) {
      // Face in the upper left; the quote takes the lower right of this panel.
      const placed = placePanel(p.left, leftBox, { at: { x: 0.3, y: R.headCy }, faceFrac: R.head, flip: flipped(slots, "left"), name: "Left photo" });
      placed.layer.filter = { contrast: 1.1, saturation: 1.1 };
      layers.push(placed.layer);
      if (placed.face) leftFaceBottom = placed.face.y + placed.face.height;
    }
    const rightBox: Rect = { x: BOTTOM_X - SLASH, y: 0, width: W - BOTTOM_X + SLASH, height: H };
    if (p.right) {
      const placed = placePanel(p.right, rightBox, {
        at: { x: (W * 0.82 - rightBox.x) / rightBox.width, y: R.headCy },
        faceFrac: R.head * 0.94,
        flip: flipped(slots, "right"),
        name: "Right photo",
      });
      placed.layer.filter = { contrast: 1.1, saturation: 1.1 };
      // Diagonal left edge matching the slash.
      const fx = (x: number) => (x - rightBox.x) / rightBox.width;
      placed.layer.mask = { shape: "polygon", points: [[fx(TOP_X), 0], [1, 0], [1, 1], [fx(BOTTOM_X), 1]] };
      layers.push(placed.layer);
    }

    // Thin white slash on the seam.
    const slashBox: Rect = { x: BOTTOM_X - SLASH, y: -10, width: TOP_X - BOTTOM_X + SLASH * 2, height: H + 20 };
    const sx = (x: number) => (x - slashBox.x) / slashBox.width;
    layers.push(
      polygon(
        "Slash",
        slashBox,
        [
          [sx(TOP_X - SLASH / 2), 0],
          [sx(TOP_X + SLASH / 2), 0],
          [sx(BOTTOM_X + SLASH / 2), 1],
          [sx(BOTTOM_X - SLASH / 2), 1],
        ],
        "#FFFFFF",
        { shadow: { color: "rgba(0,0,0,0.45)", blur: 14, offsetX: 0, offsetY: 0 } },
      ),
    );

    // Quote: right-aligned, ending just left of the slash where it crosses the text band.
    const capPx = H * R.capHeight * textScale(slots);
    // Start under the left face when a close-up reaches into the text band.
    const top = Math.min(Math.max(H * R.textTop, leftFaceBottom + 8), H - 24 - capPx * 2.6);
    const slashXAt = (y: number) => TOP_X + (BOTTOM_X - TOP_X) * (y / H);
    const rightEdge = slashXAt(H * R.textBottom) - SLASH - 6;
    const region: Rect = { x: 40, y: top, width: rightEdge - 40, height: Math.max(capPx * 2.6, H * R.textBottom - top) };
    const head = layoutHeadline({
      text: headlineOf(slots, "Who's right?"),
      font: "Poppins",
      region,
      align: "right",
      valign: "center",
      maxLines: 2,
      // The reference breaks the quote over two lines, punchline second.
      minLines: 2,
      punchlineLast: true,
      maxCapHeight: capPx,
      lineHeight: 1.12,
      uppercase: false,
      fill: "#FFFFFF",
      stroke: "#151515",
      strokeWidth: 3,
      shadow: { color: "rgba(0,0,0,0.75)", blur: 16, offsetX: 0, offsetY: 4 },
    });
    let hl = highlightsFor(slots, head.layer.text.replace(/\n/g, " "), "#FFFFFF");
    // Default: the second line in yellow, like the reference's punchline.
    const lines = head.layer.text.split("\n");
    if (!hl.length && lines.length === 2) hl = [{ text: lines[1], fill: "#FFE14A" }];
    if (hl.length) head.layer.highlights = hl;
    layers.push(head.layer);
    return doc("#000000", layers);
  },
};

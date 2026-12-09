import type { Layer } from "@thumbnail-editor/editor-core/schema";
import { placeCutout, placePanel, type Rect } from "../geometry";
import { accentHex, layoutHeadline } from "../text";
import type { AccentName, ArchetypeSpec } from "../types";
import { REF } from "./calibration";
import { H, W, backdrop, cutoutUsable, doc, edgeFade, flipped, glow, photoBackground, polygon, rect, resolvePhotos, subjectScale } from "./common";

const R = REF.subjectLabels;
const ITEM_W = Math.round(W * R.itemWidth);
const ITEM_H = Math.round(H * R.itemHeight);
const ITEM_Y = Math.round(H * R.itemTop);

/**
 * A central reacting subject between two labelled items (OPEN / CLOSED):
 * each item is a framed photo with a colored label box and a small white
 * triangle pointing down at it. Dark, vignetted backdrop.
 */
export const subjectLabels: ArchetypeSpec = {
  id: "subject-labels",
  name: "Subject + labels",
  look: "Person in the middle, two labelled photos left and right (colored label boxes with pointers), dark backdrop.",
  whenToUse: "Comparisons with a verdict (open vs closed, real vs fake, cheap vs expensive, win vs fail) where a host reacts to two things.",
  photoSlots: [
    { key: "subject", role: "host or person reacting, face visible", kind: "person", wantsFace: true, cutout: "preferred" },
    { key: "itemA", role: "left item (thing being compared)", kind: "object", wantsFace: false, cutout: "no" },
    { key: "itemB", role: "right item (thing being compared)", kind: "object", wantsFace: false, cutout: "no" },
    { key: "background", role: "optional texture or place behind everything", kind: "scene", wantsFace: false, cutout: "no", optional: true },
  ],
  headlineWords: [0, 0],
  labels: 2,
  compile(slots, photos, options) {
    const p = resolvePhotos(subjectLabels.photoSlots, slots, photos, options);
    const layers: Layer[] = [];
    if (p.background) {
      layers.push(photoBackground(p.background, { brightness: slots.tweaks?.backgroundBrightness ?? 0.35, blur: 4, saturation: 0.7, vignette: 0.8 }));
    } else {
      layers.push(backdrop(slots.tone, ["#2A2A2E", "#050506"]));
    }

    const s = subjectScale(slots);
    if (p.subject && cutoutUsable(p.subject, options)) {
      layers.push(glow("Glow", { x: W / 2 - 380, y: -60, width: 760, height: 760 }, "#FFFFFF", 0.1));
      // The face dominates: head ≈ 3/4 of the frame, crown near the top edge.
      const placed = placeCutout(p.subject, { faceHeight: H * R.head * s, cx: W / 2, cy: H * R.headCy, flip: flipped(slots, "subject"), name: "Subject" });
      placed.layer.shadow = { color: "rgba(0,0,0,0.7)", blur: 40, offsetX: 0, offsetY: 12 };
      placed.layer.filter = { contrast: 1.08, saturation: 1.1 };
      layers.push(placed.layer);
      const fade = edgeFade(placed.floatingEdge, "#050506");
      if (fade) layers.push(fade);
    } else if (p.subject) {
      const box: Rect = { x: W / 2 - 300, y: 0, width: 600, height: H };
      const placed = placePanel(p.subject, box, { at: { x: 0.5, y: R.headCy }, faceFrac: R.head * s, flip: flipped(slots, "subject"), name: "Subject" });
      placed.layer.mask = { shape: "rect", feather: 60 };
      layers.push(placed.layer);
    }

    const labels = (slots.labels ?? []).map((l) => l.trim()).filter(Boolean);
    const defaults: AccentName[] = ["green", "red"];
    const items = [
      { key: "itemA", x: Math.round(W * R.labelCx[0] - ITEM_W / 2), rot: -2 },
      { key: "itemB", x: Math.round(W * R.labelCx[1] - ITEM_W / 2), rot: 2 },
    ];
    items.forEach((item, i) => {
      const photo = p[item.key];
      const box: Rect = { x: item.x, y: ITEM_Y, width: ITEM_W, height: ITEM_H };
      if (photo) {
        const placed = placePanel(photo, box, { at: { x: 0.5, y: 0.5 }, name: i === 0 ? "Item A" : "Item B" });
        placed.layer.mask = { shape: "rect", radius: 10, stroke: { color: "#FFFFFF", width: 5 } };
        placed.layer.shadow = { color: "rgba(0,0,0,0.65)", blur: 30, offsetX: 0, offsetY: 12 };
        placed.layer.rotation = item.rot;
        placed.layer.filter = { saturation: 1.15, contrast: 1.05 };
        layers.push(placed.layer);
      }
      const label = labels[i];
      if (!label) return;
      const color = accentHex(slots.labelColors?.[i] ?? defaults[i]);
      const dark = color.toUpperCase() === "#FFFFFF" || color.toUpperCase() === "#FFD400";
      // Label text sized to a fixed-height pill, then the pill hugs the text.
      const head = layoutHeadline({
        name: `Label ${i + 1}`,
        text: label,
        font: "Archivo Black",
        region: { x: 0, y: 0, width: ITEM_W - 20, height: 92 },
        maxLines: 1,
        maxCapHeight: H * R.labelCap,
        uppercase: true,
        stroke: null,
        shadow: null,
        fill: dark ? "#111111" : "#FFFFFF",
      });
      const padX = 18;
      const padY = 12;
      const pillW = head.bounds.width + padX * 2;
      const pillH = head.bounds.height + padY * 2;
      const cx = item.x + ITEM_W / 2;
      const pillY = H * R.labelTop - padY;
      const pill: Rect = { x: cx - pillW / 2, y: pillY, width: pillW, height: pillH };
      // Flat sign: solid colour, thin white border, no glossy shadow.
      layers.push(rect(`Label ${i + 1} box`, pill, color, { radius: 4, stroke: "#FFFFFF", strokeWidth: 4, shadow: { color: "rgba(0,0,0,0.35)", blur: 10, offsetX: 0, offsetY: 3 } }));
      // Re-anchor the text inside the pill.
      const dy = pill.y + padY - head.bounds.y;
      head.layer.x = pill.x;
      head.layer.width = pillW;
      head.layer.y += dy;
      layers.push(head.layer);
      const tri: Rect = { x: cx - 20, y: pill.y + pillH + 8, width: 40, height: 26 };
      layers.push(polygon(`Pointer ${i + 1}`, tri, [[0, 0], [1, 0], [0.5, 1]], "#FFFFFF", { shadow: { color: "rgba(0,0,0,0.5)", blur: 10, offsetX: 0, offsetY: 3 } }));
    });
    return doc("#050506", layers);
  },
};

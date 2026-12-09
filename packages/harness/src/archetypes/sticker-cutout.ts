import type { Layer } from "@thumbnail-editor/editor-core/schema";
import { placeCutout, placePanel, right, type Rect } from "../geometry";
import { highlightsFor, layoutHeadline } from "../text";
import type { ArchetypeSpec } from "../types";
import { REF } from "./calibration";
import { H, W, cutoutUsable, doc, edgeFade, flipped, rect, resolvePhotos, subjectScale, textScale } from "./common";

/**
 * Editorial / satire look: plain light background, the subject as a sticker
 * (white outline + drop shadow), short dark text on the other side, optional
 * small name-tag stuck on the forehead.
 */
export const stickerCutout: ArchetypeSpec = {
  id: "sticker-cutout",
  name: "Sticker cutout",
  look: "Plain white background, the person as a white-outlined sticker with a drop shadow, short black text beside them, optional name-tag on the forehead.",
  whenToUse: "Commentary, satire, politics, explainers about one public figure, essays with a dry or mocking tone.",
  photoSlots: [{ key: "subject", role: "the person the video is about, face visible", kind: "person", wantsFace: true, cutout: "required" }],
  headlineWords: [1, 5],
  secondary: "optional 1-word name-tag stuck on the forehead (e.g. idiot)",
  compile(slots, photos, options) {
    const p = resolvePhotos(stickerCutout.photoSlots, slots, photos, options);
    const R = REF.stickerCutout;
    const bg = slots.tweaks?.background ?? "#FFFFFF";
    const side = slots.side ?? "left";
    const layers: Layer[] = [rect("Backdrop", { x: 0, y: 0, width: W, height: H }, bg)];
    const s = subjectScale(slots);
    let face: Rect | null = null;
    let edge = side === "left" ? W * 0.5 : W * 0.5;

    if (p.subject && cutoutUsable(p.subject, options)) {
      const placed = placeCutout(p.subject, { faceHeight: H * R.head * s, cx: side === "left" ? W * R.headCx : W * (1 - R.headCx), cy: H * R.headCy, maxGrow: 1.2, flip: flipped(slots, "subject"), name: "Subject" });
      // On white the reference shows no visible border, only a soft lift.
      placed.layer.outline = { color: "#FFFFFF", width: 8 };
      placed.layer.shadow = { color: "rgba(0,0,0,0.22)", blur: 22, offsetX: 0, offsetY: 6 };
      placed.layer.filter = { contrast: 1.1, saturation: 1.15 };
      layers.push(placed.layer);
      const fade = edgeFade(placed.floatingEdge, bg);
      if (fade) layers.push(fade);
      face = placed.face;
      edge = side === "left" ? Math.max(W * 0.5, face ? right(face) + 60 : 0) : Math.min(W * 0.5, face ? face.x - 60 : W);
    } else if (p.subject) {
      // No cutout: a tilted photo print with a white border.
      const box: Rect = side === "left" ? { x: 70, y: 70, width: 500, height: 580 } : { x: W - 570, y: 70, width: 500, height: 580 };
      const placed = placePanel(p.subject, box, { at: { x: 0.5, y: 0.4 }, faceFrac: 0.42 * s, flip: flipped(slots, "subject"), name: "Subject" });
      placed.layer.mask = { shape: "rect", radius: 6, stroke: { color: "#FFFFFF", width: 16 } };
      placed.layer.shadow = { color: "rgba(0,0,0,0.3)", blur: 30, offsetX: 6, offsetY: 14 };
      placed.layer.rotation = side === "left" ? -3 : 3;
      layers.push(placed.layer);
      face = placed.face;
      edge = side === "left" ? right(box) + 50 : box.x - 50;
    }

    const tag = (slots.secondary ?? "").trim();
    if (tag && face) {
      // "Hello my name is" style sticker on the forehead: red frame, marker text.
      const tw = face.width * 0.72;
      const th = Math.max(46, face.height * 0.22);
      const tagRect: Rect = { x: face.x + (face.width - tw) / 2, y: face.y + face.height * 0.12, width: tw, height: th };
      layers.push(rect("Name tag", tagRect, "#FFFFFF", { radius: 6, stroke: "#D8232A", strokeWidth: Math.round(th * 0.16), rotation: -6, shadow: { color: "rgba(0,0,0,0.3)", blur: 8, offsetX: 2, offsetY: 4 } }));
      const t = layoutHeadline({
        name: "Name tag text",
        text: tag.toLowerCase(),
        font: "Permanent Marker",
        region: { x: tagRect.x + th * 0.2, y: tagRect.y + th * 0.18, width: tagRect.width - th * 0.4, height: tagRect.height - th * 0.36 },
        maxLines: 1,
        maxFontSize: 70,
        uppercase: false,
        stroke: null,
        shadow: null,
        fill: "#111111",
        rotation: -6,
      });
      layers.push(t.layer);
    }

    // One modest line of plain black sans, beside the face (not as big as fits).
    const margin = 48;
    const capPx = H * R.capHeight * textScale(slots);
    const bandY = H * R.textCy - capPx * 2;
    const region: Rect = side === "left" ? { x: edge, y: bandY, width: W - margin - edge, height: capPx * 4 } : { x: margin, y: bandY, width: edge - margin, height: capPx * 4 };
    const head = layoutHeadline({
      text: (slots.headline ?? "").trim() || "Explained.",
      font: "Inter",
      region,
      align: "left",
      valign: "center",
      maxLines: 2,
      maxCapHeight: capPx,
      letterSpacing: -1,
      uppercase: false,
      stroke: null,
      shadow: null,
      fill: "#111111",
    });
    // The reference is plain black; colour words only when given explicit word colours.
    const hl = slots.wordColors ? highlightsFor(slots, head.layer.text.replace(/\n/g, " "), "#111111") : [];
    if (hl.length) head.layer.highlights = hl;
    layers.push(head.layer);
    return doc(bg, layers);
  },
};

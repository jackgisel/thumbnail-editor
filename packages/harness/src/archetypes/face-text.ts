import type { Layer } from "@thumbnail-editor/editor-core/schema";
import { placeCutout, placePanel, right, type Rect } from "../geometry";
import { accentHex, fontFor, highlightsFor, layoutHeadline } from "../text";
import type { ArchetypeSpec } from "../types";
import {
  H,
  W,
  backdrop,
  cutoutUsable,
  doc,
  edgeFade,
  flipped,
  glow,
  headlineOf,
  linear,
  photoBackground,
  rect,
  resolvePhotos,
  subjectScale,
  textScale,
  toneBackdrop,
  withAlpha,
} from "./common";

/**
 * Big reaction face on one side, 1–4 word headline on the other.
 * Cutout: the face is ~46% of the canvas height on a toned backdrop (or a
 * darkened, blurred background photo) with a colored glow behind the head.
 * No cutout: the photo fills the subject half and fades into the backdrop.
 */
export const faceText: ArchetypeSpec = {
  id: "face-text",
  name: "Face + text",
  look: "Huge expressive face on one side, 1–4 huge words on the other.",
  whenToUse: "Default for personality-driven videos, reactions, opinions, challenges, any brief where a person's emotion sells the click.",
  photoSlots: [
    { key: "subject", role: "the host or main person, strong emotion, face clearly visible", kind: "person", wantsFace: true, cutout: "preferred" },
    { key: "background", role: "optional scene behind the person (place, object)", kind: "scene", wantsFace: false, cutout: "no", optional: true },
  ],
  headlineWords: [1, 4],
  compile(slots, photos, options) {
    const p = resolvePhotos(faceText.photoSlots, slots, photos, options);
    const subject = p.subject;
    const side = slots.side ?? "left";
    const accent = accentHex(slots.accentColor);
    const layers: Layer[] = [];
    const [, edge] = toneBackdrop(slots.tone);

    if (p.background) {
      layers.push(
        photoBackground(p.background, { brightness: (slots.tweaks?.backgroundBrightness ?? 0.55), blur: 6, saturation: 1.1, vignette: 0.6 }),
      );
    } else {
      layers.push(backdrop(slots.tone));
    }

    const s = subjectScale(slots);
    const faceCx = side === "left" ? W * 0.27 : W * 0.73;
    let subjectRight = side === "left" ? W * 0.5 : W;
    let subjectLeft = side === "left" ? 0 : W * 0.5;
    let face: Rect | null = null;

    if (subject && cutoutUsable(subject, options)) {
      layers.push(glow("Glow", { x: faceCx - 420, y: -120, width: 840, height: 840 }, accent, 0.45));
      const placed = placeCutout(subject, {
        faceHeight: H * 0.46 * s,
        cx: faceCx,
        cy: H * 0.42,
        flip: flipped(slots, "subject"),
        name: "Subject",
      });
      placed.layer.shadow = { color: "rgba(0,0,0,0.55)", blur: 40, offsetX: 0, offsetY: 10 };
      placed.layer.filter = { contrast: 1.08, saturation: 1.1 };
      layers.push(placed.layer);
      const fade = edgeFade(placed.floatingEdge, edge);
      if (fade) layers.push(fade);
      face = placed.face;
      if (face) {
        subjectRight = side === "left" ? Math.max(right(face) + 28, W * 0.44) : subjectRight;
        subjectLeft = side === "right" ? Math.min(face.x - 28, W * 0.56) : subjectLeft;
      }
    } else if (subject) {
      const panel: Rect = side === "left" ? { x: 0, y: 0, width: W * 0.56, height: H } : { x: W * 0.44, y: 0, width: W * 0.56, height: H };
      const placed = placePanel(subject, panel, { at: { x: side === "left" ? 0.45 : 0.55, y: 0.42 }, faceFrac: 0.42 * s, flip: flipped(slots, "subject"), name: "Subject" });
      placed.layer.filter = { contrast: 1.08, saturation: 1.1 };
      layers.push(placed.layer);
      // Fade the panel's inner edge into the backdrop.
      const fadeW = 260;
      layers.push(
        rect(
          "Fade",
          side === "left" ? { x: panel.width - fadeW, y: 0, width: fadeW + 2, height: H } : { x: panel.x - 2, y: 0, width: fadeW, height: H },
          "transparent",
          { gradient: linear(side === "left" ? 0 : 180, [[0, withAlpha(edge, 0)], [1, edge]]) },
        ),
      );
      face = placed.face;
      subjectRight = side === "left" ? panel.width - fadeW * 0.35 : W;
      subjectLeft = side === "right" ? panel.x + fadeW * 0.35 : 0;
      if (face) {
        subjectRight = side === "left" ? Math.max(subjectRight, right(face) + 28) : subjectRight;
        subjectLeft = side === "right" ? Math.min(subjectLeft, face.x - 28) : subjectLeft;
      }
    }

    const margin = 44;
    const region: Rect =
      side === "left"
        ? { x: subjectRight, y: margin, width: W - margin - subjectRight, height: H - margin * 2 }
        : { x: margin, y: margin, width: subjectLeft - margin, height: H - margin * 2 };
    const font = fontFor(slots.type, "Anton");
    const text = headlineOf(slots, "WATCH THIS");
    const head = layoutHeadline({
      text,
      font,
      region,
      align: "center",
      valign: "center",
      maxLines: 3,
      maxFontSize: 230 * textScale(slots),
      fill: "#FFFFFF",
      highlights: [],
    });
    const hl = highlightsFor(slots, head.layer.text.replace(/\n/g, " "), "#FFFFFF");
    if (hl.length) head.layer.highlights = hl;
    layers.push(head.layer);

    return doc(edge, layers);
  },
};

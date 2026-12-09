import type { Layer } from "@thumbnail-editor/editor-core/schema";
import { bottom, clamp, coverCrop, faceBox, focusPoint, mapToCanvas, placePanel, zoomForFace, type Rect } from "../geometry";
import { accentHex, highlightsFor, layoutHeadline, NO_OUTLINE } from "../text";
import { ACCENT_COLORS, type ArchetypeSpec } from "../types";
import { REF } from "./calibration";
import { H, W, doc, flipped, photoBackground, resolvePhotos, scrim, textScale } from "./common";

/**
 * News/event look: a full-bleed photo of the moment, a circular inset of a
 * second person (white ring) at the top, a short condensed callout beside the
 * main face, and a yellow quote caption in the bottom corner.
 */
export const insetQuote: ArchetypeSpec = {
  id: "inset-quote",
  name: "Inset + quote",
  look: "Full-bleed event photo, circular inset portrait with a white ring, short white callout, yellow quote caption bottom corner.",
  whenToUse: "Real moments, interviews, viral clips, news, someone said something: a quote and a reply, or a person reacting to another person.",
  photoSlots: [
    { key: "main", role: "the scene: person speaking or reacting (event, stage, interview)", kind: "person", wantsFace: true, cutout: "no" },
    { key: "inset", role: "portrait of the second person being talked about", kind: "person", wantsFace: true, cutout: "no", optional: true },
  ],
  headlineWords: [1, 3],
  secondary: "the quote caption, ≤5 words, without quote marks",
  compile(slots, photos, options) {
    const R = REF.insetQuote;
    const p = resolvePhotos(insetQuote.photoSlots, slots, photos, options);
    const layers: Layer[] = [];
    let face: Rect | null = null;
    // The main face goes right of center; the inset and quote take the left.
    const faceSide: "left" | "right" = slots.side === "left" ? "left" : "right";
    if (p.main) {
      const flip = flipped(slots, "main");
      const at = { x: faceSide === "right" ? 0.7 : 0.3, y: 0.3 };
      // Zoom so the speaker's head is ≈ the reference size, when the photo has the pixels.
      const zoom = zoomForFace(p.main, W, H, R.head);
      const crop = coverCrop(p.main, W, H, focusPoint(p.main), flip ? { x: 1 - at.x, y: at.y } : at, zoom);
      const bg = photoBackground(p.main, { crop, brightness: slots.tweaks?.backgroundBrightness ?? 0.9, contrast: 1.1, saturation: 1.1, vignette: 0.45, flip });
      layers.push(bg);
      const fb = faceBox(p.main);
      face = fb ? mapToCanvas(bg, fb) : null;
    }
    layers.push(scrim("bottom", H * 0.32, 0.55));

    const insetSide = faceSide === "right" ? "left" : "right";
    const d = Math.round(H * R.insetD);
    if (p.inset) {
      const cx = insetSide === "left" ? W * 0.43 : W * 0.57;
      const box: Rect = { x: cx - d / 2, y: H * R.insetCy - d / 2, width: d, height: d };
      const placed = placePanel(p.inset, box, { at: { x: 0.5, y: 0.45 }, faceFrac: 0.55, flip: flipped(slots, "inset"), name: "Inset" });
      placed.layer.mask = { shape: "ellipse", stroke: { color: "#FFFFFF", width: 6 } };
      placed.layer.shadow = { color: "rgba(0,0,0,0.6)", blur: 26, offsetX: 0, offsetY: 8 };
      layers.push(placed.layer);
    }

    // Callout: condensed white, no outline, under the main face on its side.
    const capPx = H * R.capHeight * textScale(slots);
    // Under the face; a close-up pushes it lower (the quote sits on the other side).
    const bandTop = face ? clamp(bottom(face) + 10, H * R.textCy - capPx, H - 20 - capPx * 1.3) : H * R.textCy - capPx;
    const region: Rect =
      faceSide === "right"
        ? { x: W * 0.45, y: bandTop, width: W * 0.55 - 28, height: Math.min(capPx * 2.6, H - 16 - bandTop) }
        : { x: 28, y: bandTop, width: W * 0.55 - 28, height: Math.min(capPx * 2.6, H - 16 - bandTop) };
    const head = layoutHeadline({
      text: (slots.headline ?? "").trim() || "NO WAY",
      font: "Oswald",
      region,
      align: faceSide === "right" ? "right" : "left",
      valign: "top",
      maxLines: 2,
      maxCapHeight: capPx,
      fill: "#FFFFFF",
      ...NO_OUTLINE,
    });
    const hl = highlightsFor(slots, head.layer.text.replace(/\n/g, " "), "#FFFFFF");
    if (hl.length) head.layer.highlights = hl;
    layers.push(head.layer);

    const quote = (slots.secondary ?? "").trim().replace(/^["“'‘]+|["”'’]+$/g, "");
    if (quote) {
      const qCap = H * R.quoteCap;
      const q = layoutHeadline({
        name: "Quote",
        text: `“${quote}”`,
        font: "Oswald",
        region: insetSide === "left" ? { x: 32, y: H * R.quoteCy - qCap, width: W * 0.55, height: qCap * 2 } : { x: W * 0.45 - 32, y: H * R.quoteCy - qCap, width: W * 0.55, height: qCap * 2 },
        align: insetSide === "left" ? "left" : "right",
        valign: "center",
        maxLines: 1,
        maxCapHeight: qCap,
        fill: accentHex(slots.accentColor === "white" ? "yellow" : slots.accentColor, ACCENT_COLORS.yellow),
        stroke: null,
        shadow: { color: "rgba(0,0,0,0.8)", blur: 12, offsetX: 0, offsetY: 3 },
      });
      layers.push(q.layer);
    }
    return doc("#000000", layers);
  },
};

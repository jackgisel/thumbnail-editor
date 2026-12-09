import type { Layer } from "@thumbnail-editor/editor-core/schema";
import { placeCutout, placePanel, right, type Rect } from "../geometry";
import { accentHex, highlightsFor, layoutHeadline, NO_OUTLINE } from "../text";
import { ACCENT_COLORS, type ArchetypeSpec } from "../types";
import { REF } from "./calibration";
import { H, W, cutoutUsable, doc, edgeFade, flipped, glow, linear, photoBackground, rect, resolvePhotos, subjectScale, textScale, withAlpha } from "./common";

/**
 * Dark, cinematic: a big serious face in the middle, a second person behind
 * on the left in red duotone, a fire-red glow from below, and one big word
 * or number on each side ("$65B" … "GONE.").
 */
export const dramaticDuo: ArchetypeSpec = {
  id: "dramatic-duo",
  name: "Dramatic duo",
  look: "Black backdrop with a red glow, big serious face center, second person behind in red duotone, a big number/word left and one right.",
  whenToUse: "Downfalls, scandals, money lost or made, investigations, documentaries about a person or company; when a number tells the story.",
  photoSlots: [
    { key: "subject", role: "main person, serious or intense face", kind: "person", wantsFace: true, cutout: "preferred" },
    { key: "secondary", role: "second person tied to the story (rival, partner, victim)", kind: "person", wantsFace: true, cutout: "preferred", optional: true },
    { key: "background", role: "optional moody scene (city, fire, office)", kind: "scene", wantsFace: false, cutout: "no", optional: true },
  ],
  headlineWords: [1, 2],
  secondary: "the right-hand word, 1–2 words (e.g. GONE.)",
  compile(slots, photos, options) {
    const R = REF.dramaticDuo;
    const p = resolvePhotos(dramaticDuo.photoSlots, slots, photos, options);
    const accent = accentHex(slots.accentColor, ACCENT_COLORS.red);
    const glowColor = accent.toUpperCase() === "#FFFFFF" ? ACCENT_COLORS.red : accent;
    const layers: Layer[] = [rect("Backdrop", { x: 0, y: 0, width: W, height: H }, "#070707")];
    if (p.background) {
      layers.push(photoBackground(p.background, { brightness: slots.tweaks?.backgroundBrightness ?? 0.35, saturation: 0.6, blur: 3, vignette: 0.9 }));
    }
    // Fire glow rising from the bottom.
    // Kept faint: the reference is mostly black with a low ember glow.
    layers.push({ ...glow("Fire glow", { x: -200, y: H * 0.45, width: W + 400, height: H * 1.0 }, glowColor, 0.35), blendMode: "screen" });

    const s = subjectScale(slots);
    let face: Rect | null = null;
    if (p.secondary) {
      if (cutoutUsable(p.secondary, options)) {
        const sec = placeCutout(p.secondary, { faceHeight: H * R.secondHead, cx: W * R.secondCx, cy: H * R.secondCy, maxFaceCy: H * 0.66, maxGrow: 1.15, flip: flipped(slots, "secondary"), name: "Second person" });
        // High-key red duotone: near-white highlights, deep red shadows.
        sec.layer.tint = { mode: "duotone", color: "#FFE6DE", shadowColor: "#9E0B00", amount: 1 };
        sec.layer.filter = { contrast: 1.25 };
        layers.push(sec.layer);
        // The main subject usually covers it; fade any floating edge to black anyway.
        const secFade = edgeFade(sec.floatingEdge, "#070707", sec.layer.x, sec.layer.width);
        if (secFade) layers.push(secFade);
      } else {
        const box: Rect = { x: 0, y: 0, width: W * 0.45, height: H };
        const sec = placePanel(p.secondary, box, { at: { x: R.secondCx / 0.45, y: R.secondCy }, faceFrac: R.secondHead, flip: flipped(slots, "secondary"), name: "Second person" });
        sec.layer.tint = { mode: "duotone", color: "#FFE6DE", shadowColor: "#9E0B00", amount: 1 };
        sec.layer.filter = { contrast: 1.25 };
        sec.layer.mask = { shape: "rect", feather: 120 };
        layers.push(sec.layer);
      }
    }
    if (p.subject) {
      if (cutoutUsable(p.subject, options)) {
        const main = placeCutout(p.subject, { faceHeight: H * R.head * s, cx: W * R.headCx, cy: H * R.headCy, maxFaceCy: H * 0.66, flip: flipped(slots, "subject"), name: "Subject" });
        main.layer.shadow = { color: "rgba(0,0,0,0.85)", blur: 50, offsetX: 0, offsetY: 0 };
        main.layer.filter = { contrast: 1.15, saturation: 0.9 };
        layers.push(main.layer);
        const fade = edgeFade(main.floatingEdge, "#070707");
        if (fade) layers.push(fade);
        face = main.face;
      } else {
        const box: Rect = { x: W * 0.3, y: 0, width: W * 0.54, height: H };
        const main = placePanel(p.subject, box, { at: { x: 0.5, y: R.headCy }, faceFrac: R.head * s, flip: flipped(slots, "subject"), name: "Subject" });
        main.layer.mask = { shape: "rect", feather: 90 };
        main.layer.filter = { contrast: 1.15, saturation: 0.9 };
        layers.push(main.layer);
        face = main.face;
      }
    }
    layers.push(rect("Bottom fade", { x: 0, y: H * 0.7, width: W, height: H * 0.3 }, "transparent", { gradient: linear(90, [[0, withAlpha("#000000", 0)], [1, withAlpha("#000000", 0.55)]]) }));

    // One word each side of the face, vertically centred, plain bold sans.
    const gap = 22;
    const faceL = face ? face.x - gap : W * 0.36;
    const faceR = face ? right(face) + gap : W * 0.64;
    const capPx = H * R.capHeight * textScale(slots);
    const band: [number, number] = [H * R.textCy - capPx * 1.6, capPx * 3.2];
    const words: [string, Rect, "left" | "right", string][] = [
      ["left", { x: 24, y: band[0], width: Math.max(150, faceL - 24), height: band[1] }, "left", (slots.headline ?? "").trim()],
      ["right", { x: faceR, y: band[0], width: Math.max(150, W - 24 - faceR), height: band[1] }, "right", (slots.secondary ?? "").trim()],
    ];
    for (const [name, region, align, text] of words) {
      if (!text) continue;
      const head = layoutHeadline({
        name: name === "left" ? "Headline" : "Secondary",
        text,
        font: "Inter",
        region,
        align,
        valign: "center",
        maxLines: 2,
        maxCapHeight: capPx,
        uppercase: true,
        letterSpacing: -2,
        fill: "#FFFFFF",
        ...NO_OUTLINE,
      });
      const hl = highlightsFor(slots, head.layer.text.replace(/\n/g, " "), "#FFFFFF");
      if (hl.length) head.layer.highlights = hl;
      layers.push(head.layer);
    }
    return doc("#070707", layers);
  },
};

import type { Layer, TextLayer } from "@thumbnail-editor/editor-core/schema";
import { placeCutout, placePanel, type Rect } from "../geometry";
import { layoutHeadline } from "../text";
import type { ArchetypeSpec } from "../types";
import { REF } from "./calibration";
import { H, W, cutoutUsable, doc, flipped, isBackdrop, linear, photoBackground, rect, resolvePhotos, subjectScale, textScale, withAlpha } from "./common";

const R = REF.titleBehind;

/**
 * One huge black word across the top (the company or person the video is
 * about) with the subject's head cut out in front of its lower edge, and a
 * red banner with a short verdict at the bottom ("ANTHROPIC" / "IT'S OVER...").
 * The word sits under the cutout, so the head overlaps it like a magazine cover.
 */
export const titleBehind: ArchetypeSpec = {
  id: "title-behind",
  name: "Title behind head",
  look: "Light paper background, one huge black word (brand or name) across the top with the person's head cut out in front of it, red banner with a short white verdict at the bottom.",
  whenToUse: "Business, tech and news about one company or person: a verdict on them (IT'S OVER..., IN TROUBLE, EXPOSED).",
  photoSlots: [
    { key: "subject", role: "the person the video is about (CEO, founder), worried or serious face", kind: "person", wantsFace: true, cutout: "required" },
    { key: "background", role: "optional scene for the lower half (crowd, office, chaos), or a grid backdrop", kind: "scene", wantsFace: false, cutout: "no", optional: true },
  ],
  headlineWords: [1, 2],
  secondary: "the verdict on the red banner, 1–3 words (e.g. IT'S OVER...)",
  compile(slots, photos, options) {
    const p = resolvePhotos(titleBehind.photoSlots, slots, photos, options);
    const layers: Layer[] = [];
    let paper: string = R.paper;
    layers.push(rect("Paper", { x: 0, y: 0, width: W, height: H }, R.paper));
    if (p.background && isBackdrop(p.background)) {
      layers.push(photoBackground(p.background));
      paper = "#1A1A1A";
    } else if (p.background) {
      // A scene fills the lower half and fades up into the paper.
      const lower: Rect = { x: 0, y: H * 0.42, width: W, height: H * 0.58 };
      const bg = photoBackground(p.background, { brightness: 0.85, contrast: 1.1 });
      Object.assign(bg, lower);
      layers.push(bg);
      layers.push(rect("Fade", { x: 0, y: lower.y - 2, width: W, height: 140 }, "transparent", { gradient: linear(90, [[0, R.paper], [1, withAlpha(R.paper, 0)]]) }));
    }
    const ink = paper === R.paper ? "#111111" : "#FFFFFF";
    const t = textScale(slots);

    // The word, with cyan/pink glitch copies, goes under the subject.
    const cap = H * R.wordCap * t;
    const word = layoutHeadline({
      name: "Title",
      text: (slots.headline ?? "").trim() || "BREAKING",
      font: "Archivo Black",
      region: { x: (W * (1 - R.wordWidth)) / 2, y: H * R.wordTop - 4, width: W * R.wordWidth, height: cap * 1.6 },
      align: "center",
      valign: "top",
      maxLines: 1,
      maxCapHeight: cap,
      uppercase: true,
      fill: ink,
      stroke: null,
      shadow: null,
    });
    const glitch = (color: string, dx: number): TextLayer => ({ ...word.layer, id: `${word.layer.id}-${dx < 0 ? "c" : "m"}`, name: `Title glitch ${dx < 0 ? "cyan" : "pink"}`, x: word.layer.x + dx, fill: color, highlights: undefined });
    layers.push(glitch("rgba(40,220,240,0.9)", -R.glitchOffset), glitch("rgba(255,60,110,0.9)", R.glitchOffset), word.layer);

    const subject = p.subject;
    const s = subjectScale(slots);
    if (subject && cutoutUsable(subject, options)) {
      const placed = placeCutout(subject, { faceHeight: H * R.head * s, cx: W * R.headCx, cy: H * R.headCy, flip: flipped(slots, "subject"), name: "Subject", maxGrow: 1.3 });
      placed.layer.shadow = { color: "rgba(0,0,0,0.35)", blur: 24, offsetX: 0, offsetY: 8 };
      placed.layer.filter = { contrast: 1.08 };
      layers.push(placed.layer);
    } else if (subject) {
      // No cutout: a photo panel under the word, so the word stays whole.
      const top = word.bounds.y + word.bounds.height + 16;
      const placed = placePanel(subject, { x: W * 0.2, y: top, width: W * 0.6, height: H - top }, { at: { x: 0.5, y: 0.4 }, faceFrac: 0.55 * s, flip: flipped(slots, "subject"), name: "Subject" });
      layers.push(placed.layer);
    }

    const verdict = (slots.secondary ?? "").trim();
    if (verdict) {
      const bannerH = H * (R.bannerBottom - R.bannerTop);
      const bcap = H * R.bannerCap * t;
      const padX = bcap * 0.45;
      const maxW = W * 0.62;
      const text = layoutHeadline({
        name: "Verdict",
        text: verdict,
        font: "Montserrat",
        region: { x: W * R.bannerCx - maxW / 2 + padX, y: H * R.bannerTop, width: maxW - padX * 2, height: bannerH },
        align: "center",
        valign: "center",
        maxLines: 1,
        maxCapHeight: bcap,
        uppercase: true,
        fill: "#FFFFFF",
        stroke: null,
        shadow: null,
      });
      const bw = text.bounds.width + padX * 2;
      layers.push(rect("Banner", { x: text.bounds.x - padX, y: H * R.bannerTop, width: bw, height: bannerH }, R.bannerFill));
      layers.push(text.layer);
    }
    return doc(paper, layers);
  },
};

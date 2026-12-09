import type { Layer } from "@thumbnail-editor/editor-core/schema";
import { coverCrop, faceBox, focusPoint, largest, mapToCanvas } from "../geometry";
import { layoutHeadline } from "../text";
import type { ArchetypeSpec, PhotoMeta } from "../types";
import { REF } from "./calibration";
import { H, W, backdrop, doc, flipped, linear, photoBackground, rect, resolvePhotos, scrim, textScale } from "./common";

const R = REF.seriesPoster;
const SHADOW = { color: "rgba(0,0,0,0.75)", blur: 14, offsetX: 0, offsetY: 5 };

/** Where the figure is: the face, else the person, else the photo's focus point. */
function figure(p: PhotoMeta): { x: number; y: number } {
  const f = faceBox(p);
  if (f) return { x: f.x + f.width / 2, y: f.y + f.height / 2 };
  const person = largest(p, "person");
  if (person) return { x: person.x + person.width / 2, y: person.y + person.height * 0.2 };
  return focusPoint(p);
}

/**
 * A documentary series look: a black-and-white scene with the person small in
 * the middle, a small white year on top, the name huge in yellow condensed
 * caps, and a white subtitle along the bottom ("1945 / AUDIE MURPHY / FARM BOY
 * TURNED HERO").
 */
export const seriesPoster: ArchetypeSpec = {
  id: "series-poster",
  name: "Series poster",
  look: "Black-and-white scene, the person small in the middle; small white year on top, their NAME huge in yellow condensed caps, a white subtitle along the bottom.",
  whenToUse: "Biographies and history: the story of one named person, war, crime, true story, documentary series.",
  photoSlots: [{ key: "image", role: "the person in a scene from their story (full figure, small), or the place it happened", kind: "scene", wantsFace: false, cutout: "no" }],
  headlineWords: [1, 3],
  secondary: "the subtitle along the bottom, 3–5 words (e.g. FARM BOY TURNED HERO)",
  kicker: "the year or date shown above the name (e.g. 1945), optional",
  compile(slots, photos, options) {
    const p = resolvePhotos(seriesPoster.photoSlots, slots, photos, options);
    const layers: Layer[] = [];
    const nameCap = H * R.nameCap * textScale(slots);
    const nameBottom = H * R.nameTop + nameCap;
    if (p.image) {
      const look = { flip: flipped(slots, "image"), saturation: 0, contrast: R.contrast, brightness: slots.tweaks?.backgroundBrightness ?? 0.92, vignette: 0.35 };
      const crop = coverCrop(p.image, W, H, figure(p.image), R.subjectAt, 1);
      const full = photoBackground(p.image, { ...look, crop });
      const face = faceBox(p.image) ? mapToCanvas(full, faceBox(p.image)!) : null;
      if (!face || face.y > nameBottom + 8) {
        layers.push(full);
      } else {
        // A close-up: the style wants a small figure under the name, so the
        // photo starts below the name and fades up into black.
        const top = nameBottom - 40;
        const lower = photoBackground(p.image, { ...look, crop: coverCrop(p.image, W, H - top, figure(p.image), { x: 0.5, y: 0.4 }, 1) });
        Object.assign(lower, { y: top, height: H - top });
        layers.push(lower, rect("Fade", { x: 0, y: top - 2, width: W, height: 160 }, "transparent", { gradient: linear(90, [[0, "#000000"], [1, "rgba(0,0,0,0)"]]) }));
      }
    } else {
      layers.push(backdrop("serious", ["#5A5A5A", "#151515"]));
    }
    // Light scrims keep white and yellow text readable on bright skies.
    layers.push(scrim("top", H * 0.42, 0.35));
    layers.push(scrim("bottom", H * 0.28, 0.45));
    const t = textScale(slots);

    const kicker = (slots.kicker ?? "").trim();
    if (kicker) {
      const cap = H * R.kickerCap * t;
      layers.push(
        layoutHeadline({
          name: "Year",
          text: kicker,
          font: "Oswald",
          region: { x: W * 0.3, y: H * R.kickerTop, width: W * 0.4, height: cap * 1.5 },
          align: "center",
          valign: "top",
          maxLines: 1,
          maxCapHeight: cap,
          fill: "#FFFFFF",
          stroke: null,
          shadow: SHADOW,
        }).layer,
      );
    }

    const name = layoutHeadline({
      name: "Name",
      text: (slots.headline ?? "").trim() || "THE STORY",
      font: "Anton",
      region: { x: (W * (1 - R.nameWidth * 1.06)) / 2, y: H * R.nameTop - 4, width: W * R.nameWidth * 1.06, height: nameCap * 2.2 },
      align: "center",
      valign: "top",
      maxLines: 2,
      maxCapHeight: nameCap,
      fill: R.nameFill,
      stroke: "#151515",
      strokeWidth: 4,
      shadow: { color: "rgba(0,0,0,0.6)", blur: 18, offsetX: 0, offsetY: 6 },
    });
    layers.push(name.layer);

    const sub = (slots.secondary ?? "").trim();
    if (sub) {
      const cap = H * R.subCap * t;
      layers.push(
        layoutHeadline({
          name: "Subtitle",
          text: sub,
          font: "Oswald",
          region: { x: W * 0.08, y: H * R.subTop - 4, width: W * 0.84, height: cap * 1.4 },
          align: "center",
          valign: "top",
          maxLines: 1,
          maxCapHeight: cap,
          fill: "#FFFFFF",
          stroke: null,
          shadow: SHADOW,
        }).layer,
      );
    }
    return doc("#000000", layers);
  },
};

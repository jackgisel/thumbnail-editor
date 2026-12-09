import type { Document, Gradient, ImageLayer, Layer, PolygonLayer, ShapeLayer, TextLayer } from "@thumbnail-editor/editor-core/schema";
import { baseLayer, H, hasCutout, hasFace, W, type Rect } from "../geometry";
import type { CompileOptions, PhotoMeta, PhotoSlotSpec, Slots, Tone } from "../types";

export { H, W };

/**
 * Resolve each photo slot to a photo: the id the planner chose, else the
 * best unused photo for the slot's needs (face, cutout), else null.
 */
export function resolvePhotos(
  specs: PhotoSlotSpec[],
  slots: Slots,
  photos: PhotoMeta[],
  options: CompileOptions = {},
): Record<string, PhotoMeta | null> {
  const used = new Set<string>();
  const out: Record<string, PhotoMeta | null> = {};
  for (const spec of specs) {
    const id = slots.photos?.[spec.key];
    const p = id ? photos.find((ph) => ph.id === id) : undefined;
    if (p && !used.has(p.id)) {
      out[spec.key] = p;
      used.add(p.id);
    }
  }
  for (const spec of specs) {
    if (out[spec.key]) continue;
    // Optional slots (backgrounds, second people) stay empty unless assigned.
    if (spec.optional) {
      out[spec.key] = null;
      continue;
    }
    const pool = photos.filter((p) => !used.has(p.id));
    const score = (p: PhotoMeta) =>
      (spec.wantsFace && hasFace(p) ? 2 : 0) + (spec.cutout !== "no" && options.useCutouts !== false && hasCutout(p) ? 1 : 0);
    const pick = pool.sort((a, b) => score(b) - score(a))[0] ?? null;
    out[spec.key] = pick;
    if (pick) used.add(pick.id);
  }
  return out;
}

export function cutoutUsable(p: PhotoMeta | null, options: CompileOptions = {}): p is PhotoMeta {
  return !!p && options.useCutouts !== false && hasCutout(p);
}

export function doc(background: string, layers: Layer[]): Document {
  return { width: W, height: H, background, layers };
}

export function rect(name: string, r: Rect, fill: string, extra: Partial<ShapeLayer> = {}): ShapeLayer {
  return { ...baseLayer(name, r), type: "rect", fill, stroke: "transparent", strokeWidth: 0, ...extra };
}

export function ellipse(name: string, r: Rect, fill: string, extra: Partial<ShapeLayer> = {}): ShapeLayer {
  return { ...baseLayer(name, r), type: "ellipse", fill, stroke: "transparent", strokeWidth: 0, ...extra };
}

export function polygon(name: string, r: Rect, points: [number, number][], fill: string, extra: Partial<PolygonLayer> = {}): PolygonLayer {
  return { ...baseLayer(name, r), type: "polygon", points, fill, stroke: "transparent", strokeWidth: 0, ...extra };
}

export function linear(angle: number, stops: [number, string][]): Gradient {
  return { type: "linear", angle, stops: stops.map(([offset, color]) => ({ offset, color })) };
}

export function radial(stops: [number, string][]): Gradient {
  return { type: "radial", stops: stops.map(([offset, color]) => ({ offset, color })) };
}

/** Full-bleed photo background, cover-cropped on its focus point. */
/** A designed thumbnail backdrop (grid, texture), as tagged on import, rather than a photo of a place. */
export function isBackdrop(photo: PhotoMeta): boolean {
  return (photo.tags ?? []).some((t) => t.toLowerCase() === "backdrop");
}

export function photoBackground(
  photo: PhotoMeta,
  opts: { brightness?: number; blur?: number; saturation?: number; contrast?: number; vignette?: number; crop?: ImageLayer["crop"]; flip?: boolean } = {},
): ImageLayer {
  const layer: ImageLayer = {
    ...baseLayer("Background photo", { x: 0, y: 0, width: W, height: H }),
    type: "image",
    src: photo.url,
    fit: "cover",
    photoId: photo.id,
  };
  if (opts.crop) {
    layer.crop = opts.crop;
    layer.fit = "stretch";
  }
  // A designed backdrop (grid, texture) is shown as made: blurring or darkening hides its pattern.
  if (isBackdrop(photo)) opts = { ...opts, blur: 0, brightness: 1, saturation: 1, contrast: 1, vignette: Math.min(opts.vignette ?? 0, 0.3) };
  const filter: NonNullable<ImageLayer["filter"]> = {};
  if (opts.brightness !== undefined && opts.brightness !== 1) filter.brightness = opts.brightness;
  if (opts.contrast !== undefined && opts.contrast !== 1) filter.contrast = opts.contrast;
  if (opts.saturation !== undefined && opts.saturation !== 1) filter.saturation = opts.saturation;
  if (opts.blur) filter.blur = opts.blur;
  if (Object.keys(filter).length) layer.filter = filter;
  if (opts.vignette) layer.vignette = opts.vignette;
  if (opts.flip) layer.flipX = true;
  return layer;
}

/** Dark backdrop colors per tone: [center, edge]. */
export function toneBackdrop(tone: Tone | undefined): [string, string] {
  switch (tone) {
    case "funny":
      return ["#2B3A8C", "#0B1033"];
    case "hype":
      return ["#4C1D95", "#12052B"];
    case "mystery":
      return ["#12303B", "#03090C"];
    case "serious":
      return ["#2A2A2A", "#070707"];
    case "shock":
    default:
      return ["#3A1016", "#0A0304"];
  }
}

/** Radial backdrop rect filling the canvas. */
export function backdrop(tone: Tone | undefined, colors?: [string, string]): ShapeLayer {
  const [c, e] = colors ?? toneBackdrop(tone);
  return rect("Backdrop", { x: 0, y: 0, width: W, height: H }, e, { gradient: radial([[0, c], [1, e]]) });
}

/** Soft colored glow (radial gradient to transparent), e.g. behind a subject. */
export function glow(name: string, r: Rect, color: string, strength = 0.7): ShapeLayer {
  return ellipse(name, r, "transparent", {
    gradient: radial([
      [0, withAlpha(color, strength)],
      [0.55, withAlpha(color, strength * 0.35)],
      [1, withAlpha(color, 0)],
    ]),
  });
}

/** Darkening scrim along one edge, for text legibility over photos. */
export function scrim(edge: "top" | "bottom" | "left" | "right", size: number, strength = 0.75, color = "#000000"): ShapeLayer {
  const r: Rect =
    edge === "top"
      ? { x: 0, y: 0, width: W, height: size }
      : edge === "bottom"
        ? { x: 0, y: H - size, width: W, height: size }
        : edge === "left"
          ? { x: 0, y: 0, width: size, height: H }
          : { x: W - size, y: 0, width: size, height: H };
  // Gradient runs from the edge (opaque) inward (clear).
  const angle = edge === "top" ? 90 : edge === "bottom" ? 270 : edge === "left" ? 0 : 180;
  return rect(`Scrim ${edge}`, r, "transparent", {
    gradient: linear(angle, [
      [0, withAlpha(color, strength)],
      [0.6, withAlpha(color, strength * 0.4)],
      [1, withAlpha(color, 0)],
    ]),
  });
}

/** #rrggbb + alpha → rgba(). Leaves other CSS colors alone. */
export function withAlpha(hex: string, alpha: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.round(alpha * 1000) / 1000})`;
}

export function textLayers(layers: Layer[]): TextLayer[] {
  return layers.filter((l): l is TextLayer => l.type === "text");
}

/** The subject's size tweak, clamped. */
export function subjectScale(slots: Slots): number {
  const s = slots.tweaks?.subjectScale ?? 1;
  return Math.min(1.4, Math.max(0.7, s));
}

export function textScale(slots: Slots): number {
  const s = slots.tweaks?.textScale ?? 1;
  return Math.min(1.3, Math.max(0.7, s));
}

export function flipped(slots: Slots, key: string): boolean {
  return slots.tweaks?.flip?.[key] === true;
}

/** Short fallback headline when the planner left it empty. */
export function headlineOf(slots: Slots, fallback = ""): string {
  const t = (slots.headline ?? "").replace(/\s+/g, " ").trim();
  return t || fallback;
}

/**
 * When a cutout's cut-off bottom edge ends above the canvas bottom, fade it
 * into the background so it doesn't read as a floating torso.
 */
export function edgeFade(edgeY: number | null | undefined, color: string, x = 0, width = W): ShapeLayer | null {
  if (edgeY === null || edgeY === undefined || edgeY >= H) return null;
  const top = Math.max(0, edgeY - 140);
  return rect("Edge fade", { x, y: top, width, height: H - top }, "transparent", {
    gradient: linear(90, [
      [0, withAlpha(color, 0)],
      [Math.min(0.95, (edgeY - top) / (H - top)), withAlpha(color, 1)],
      [1, withAlpha(color, 1)],
    ]),
  });
}

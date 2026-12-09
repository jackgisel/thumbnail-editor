import type { ImageCrop, ImageLayer, Layer } from "@thumbnail-editor/editor-core/schema";
import type { PhotoBox, PhotoMeta } from "./types";

export const W = 1280;
export const H = 720;

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const round = (v: number) => Math.round(v * 10) / 10;

export function right(r: Rect) {
  return r.x + r.width;
}
export function bottom(r: Rect) {
  return r.y + r.height;
}

export function intersects(a: Rect, b: Rect, margin = 0): boolean {
  return a.x < b.x + b.width + margin && b.x < a.x + a.width + margin && a.y < b.y + b.height + margin && b.y < a.y + a.height + margin;
}

export function overlapArea(a: Rect, b: Rect): number {
  const w = Math.min(right(a), right(b)) - Math.max(a.x, b.x);
  const h = Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** Pixel size of a photo; unknown sizes are treated as 16:9 so layouts still work. */
export function pixelSize(photo: PhotoMeta): { w: number; h: number } {
  const w = photo.width && photo.width > 0 ? photo.width : 1600;
  const h = photo.height && photo.height > 0 ? photo.height : 900;
  return { w, h };
}

const area = (b: PhotoBox) => b.width * b.height;

function sane(b: PhotoBox | null | undefined): b is PhotoBox {
  return (
    !!b &&
    [b.x, b.y, b.width, b.height].every((v) => typeof v === "number" && Number.isFinite(v)) &&
    b.width > 0.005 &&
    b.height > 0.005
  );
}

/**
 * Detector output that is really "no answer": a box covering the whole
 * image, or a "face" as tall as the photo.
 */
function plausible(b: PhotoBox): boolean {
  if (b.width >= 0.97 && b.height >= 0.97) return false;
  if (b.label === "face" && b.height >= 0.95) return false;
  return true;
}

export function largest(photo: PhotoMeta, label: string): PhotoBox | null {
  const boxes = (photo.subjects ?? []).filter((b) => b.label === label && sane(b) && plausible(b));
  return boxes.length ? boxes.reduce((a, b) => (area(b) > area(a) ? b : a)) : null;
}

export function hasFace(photo: PhotoMeta): boolean {
  return largest(photo, "face") !== null;
}

export function hasCutout(photo: PhotoMeta): boolean {
  return !!photo.cutoutUrl && sane(photo.cutoutBox ?? null);
}

/**
 * The main face as fractions of the image: the detected face, or an
 * estimate from the person / cutout box (head ≈ top of the figure), or null.
 */
export function faceBox(photo: PhotoMeta): PhotoBox | null {
  const face = largest(photo, "face");
  if (face) return face;
  const { w, h } = pixelSize(photo);
  const body = largest(photo, "person") ?? (sane(photo.cutoutBox) ? photo.cutoutBox! : null);
  if (!body) return null;
  // A head is roughly as wide as 40% of the shoulders; make it square in pixels.
  const fw = body.width * 0.42;
  const fh = Math.min(body.height * 0.4, (fw * w) / h);
  return { label: "face", x: body.x + (body.width - fw) / 2, y: body.y + body.height * 0.02, width: fw, height: fh };
}

/** Center of interest: the face, else the person, else the cutout, else the image center. */
export function focusPoint(photo: PhotoMeta): { x: number; y: number } {
  const face = faceBox(photo);
  if (face) return { x: face.x + face.width / 2, y: face.y + face.height / 2 };
  // No face box: a person or cutout box spans the whole body, so aim at
  // where the head usually is (upper fifth) instead of the chest.
  const b = largest(photo, "person") ?? (sane(photo.cutoutBox) ? photo.cutoutBox! : null);
  if (!b) return { x: 0.5, y: 0.45 };
  const headY = b.height > b.width * 0.9 ? b.y + Math.min(b.height * 0.2, b.width * 0.45) : b.y + b.height / 2;
  return { x: b.x + b.width / 2, y: headY };
}

/**
 * Crop (fractions) with the aspect of a boxW×boxH box, zoomed in by `zoom`,
 * placed so that `focus` (fractions of the image) lands at `at` (fractions of
 * the box) as nearly as the image edges allow.
 */
export function coverCrop(
  photo: PhotoMeta,
  boxW: number,
  boxH: number,
  focus: { x: number; y: number },
  at: { x: number; y: number } = { x: 0.5, y: 0.45 },
  zoom = 1,
): ImageCrop {
  const { w, h } = pixelSize(photo);
  const boxAspect = boxW / boxH;
  let cw: number;
  let ch: number;
  if (w / h > boxAspect) {
    ch = 1;
    cw = (h * boxAspect) / w;
  } else {
    cw = 1;
    ch = w / boxAspect / h;
  }
  const z = Math.max(1, zoom);
  cw /= z;
  ch /= z;
  const x = clamp(focus.x - at.x * cw, 0, 1 - cw);
  const y = clamp(focus.y - at.y * ch, 0, 1 - ch);
  return { x: round4(x), y: round4(y), width: round4(cw), height: round4(ch) };
}

function round4(v: number) {
  return Math.round(v * 10000) / 10000;
}

/**
 * Zoom for coverCrop so the face fills about `faceFrac` of the box height,
 * never upscaling the source more than `maxUpscale`.
 */
export function zoomForFace(photo: PhotoMeta, boxW: number, boxH: number, faceFrac: number, maxUpscale = 2.2): number {
  const face = faceBox(photo);
  if (!face) return 1;
  const base = coverCrop(photo, boxW, boxH, { x: 0.5, y: 0.5 });
  const want = (faceFrac * base.height) / face.height;
  const { h } = pixelSize(photo);
  // Source pixels per output pixel at zoom z: base.height*h/z/boxH; keep ≥ 1/maxUpscale.
  const zMaxRes = (base.height * h * maxUpscale) / boxH;
  return clamp(want, 1, Math.max(1, Math.min(4, zMaxRes)));
}

/** Map a box in image fractions to canvas pixels through an image layer's crop, box and flip. */
export function mapToCanvas(layer: Pick<ImageLayer, "x" | "y" | "width" | "height" | "crop" | "flipX">, b: PhotoBox | Rect): Rect {
  const crop = layer.crop ?? { x: 0, y: 0, width: 1, height: 1 };
  const fx = (b.x - crop.x) / crop.width;
  const fy = (b.y - crop.y) / crop.height;
  const fw = b.width / crop.width;
  const fh = b.height / crop.height;
  const x = layer.flipX ? layer.x + layer.width * (1 - fx - fw) : layer.x + layer.width * fx;
  return { x, y: layer.y + layer.height * fy, width: layer.width * fw, height: layer.height * fh };
}

export interface Placement {
  layer: ImageLayer;
  /** Face (or estimated face) in canvas px, if known. */
  face: Rect | null;
  /** Visible figure (cutout box) in canvas px. */
  body: Rect;
  /** Canvas y of a cut-off bottom edge that could not reach the canvas bottom, else null. */
  floatingEdge?: number | null;
}

let seq = 0;
export function layerId(prefix: string): string {
  seq = (seq + 1) % 1_000_000;
  return `${prefix}-${seq.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function baseLayer(name: string, rect: Rect) {
  return {
    id: layerId(name.toLowerCase().replace(/[^a-z0-9]+/g, "-")),
    name,
    x: round(rect.x),
    y: round(rect.y),
    width: round(Math.max(1, rect.width)),
    height: round(Math.max(1, rect.height)),
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
  };
}

/**
 * Place a background-removed subject so its face is `faceHeight` px tall
 * with its center at (cx, cy). The figure is pushed down (and if needed
 * enlarged) so the cut-off edge of the body sits on the bottom of the canvas
 * instead of floating. Falls back to the person box when there is no face.
 */
export function placeCutout(
  photo: PhotoMeta,
  opts: {
    faceHeight: number;
    cx: number;
    cy: number;
    flip?: boolean;
    name?: string;
    maxFaceCy?: number;
    /** Max enlargement to hide a floating body edge (default 1.6; 1 = never grow). */
    maxGrow?: number;
  },
): Placement {
  const { w, h } = pixelSize(photo);
  const cut = sane(photo.cutoutBox) ? photo.cutoutBox! : { label: "cutout", x: 0, y: 0, width: 1, height: 1 };
  // Pad the crop a little so outlines and glows have room inside the box.
  const padX = 0.01;
  const padY = 0.01;
  const crop: ImageCrop = {
    x: round4(clamp(cut.x - padX, 0, 1)),
    y: round4(clamp(cut.y - padY, 0, 1)),
    width: 0,
    height: 0,
  };
  crop.width = round4(clamp(cut.x + cut.width + padX, 0, 1) - crop.x);
  crop.height = round4(clamp(cut.y + cut.height + padY, 0, 1) - crop.y);

  const face = faceBox(photo);
  // Scale: face height in px, or (no face) the figure fills 90% of the height.
  let scale = face ? opts.faceHeight / (face.height * h) : (H * 0.9) / (cut.height * h);
  const faceC = face ? { x: face.x + face.width / 2, y: face.y + face.height / 2 } : { x: cut.x + cut.width / 2, y: cut.y + cut.height * 0.2 };

  const make = () => {
    const bw = crop.width * w * scale;
    const bh = crop.height * h * scale;
    // Position so the face center lands on (cx, cy); flip mirrors around the box.
    const fxInBox = ((faceC.x - crop.x) / crop.width) * bw;
    const fyInBox = ((faceC.y - crop.y) / crop.height) * bh;
    const x = opts.flip ? opts.cx - (bw - fxInBox) : opts.cx - fxInBox;
    const y = opts.cy - fyInBox;
    return { x, y, bw, bh };
  };

  let g = make();
  // If the cutout's bottom is the photo's bottom edge (body cut off by the
  // frame), that edge must sit on the canvas bottom, not float mid-air.
  const bodyCutOff = cut.y + cut.height > 0.97;
  const maxCy = opts.maxFaceCy ?? H * 0.62;
  // Push the cut edge a little past the canvas so outlines don't show on it.
  const floor = H + 24;
  // Never blow a face past ~56% of the canvas height to hide a floating edge.
  const maxScale = face ? (H * 0.56) / (face.height * h) : Infinity;
  if (bodyCutOff && g.y + g.bh < floor) {
    const gap = floor - (g.y + g.bh);
    const shift = Math.min(gap, Math.max(0, maxCy - opts.cy));
    const cy = opts.cy + shift;
    g.y += shift;
    if (g.y + g.bh < floor) {
      // Still floating: enlarge (≤1.6×, face ≤56%) around the face until the edge reaches the bottom.
      const belowFrac = crop.y + crop.height - faceC.y;
      const want = (floor - cy) / (belowFrac * h);
      if (want > scale) {
        scale = Math.max(scale, Math.min(want, scale * (opts.maxGrow ?? 1.6), maxScale));
        g = make();
        g.y += cy - opts.cy;
      }
    }
  }

  const layer: ImageLayer = {
    ...baseLayer(opts.name ?? "Subject", { x: g.x, y: g.y, width: g.bw, height: g.bh }),
    type: "image",
    src: photo.cutoutUrl ?? photo.url,
    fit: "stretch",
    crop,
    photoId: photo.id,
  };
  if (opts.flip) layer.flipX = true;
  const edge = g.y + g.bh;
  return {
    layer,
    face: face ? mapToCanvas(layer, face) : null,
    body: mapToCanvas(layer, cut),
    floatingEdge: bodyCutOff && edge < H ? edge : null,
  };
}

/**
 * Fill a rect with a photo (cover), keeping the face/subject at `at` inside
 * the rect and the face about `faceFrac` of the rect height when possible.
 */
export function placePanel(
  photo: PhotoMeta,
  rect: Rect,
  opts: { at?: { x: number; y: number }; faceFrac?: number; flip?: boolean; name?: string } = {},
): Placement {
  const zoom = opts.faceFrac ? zoomForFace(photo, rect.width, rect.height, opts.faceFrac) : 1;
  const at = opts.at ?? { x: 0.5, y: 0.42 };
  // With flipX the image is mirrored inside the box, so mirror the target too.
  const atSrc = opts.flip ? { x: 1 - at.x, y: at.y } : at;
  const crop = coverCrop(photo, rect.width, rect.height, focusPoint(photo), atSrc, zoom);
  const layer: ImageLayer = {
    ...baseLayer(opts.name ?? "Photo", rect),
    type: "image",
    src: photo.url,
    fit: "stretch",
    crop,
    photoId: photo.id,
  };
  if (opts.flip) layer.flipX = true;
  const face = faceBox(photo);
  return {
    layer,
    face: face ? mapToCanvas(layer, face) : null,
    body: { ...rect },
  };
}

/** Canvas rects of every face in the document's image layers, given the photos used. */
export function facesInDocument(layers: Layer[], photos: PhotoMeta[]): Rect[] {
  const out: Rect[] = [];
  for (const l of layers) {
    if (l.type !== "image" || !l.photoId || !l.visible || l.role === "reference") continue;
    // Blurred backdrops are texture, not a focal face.
    if ((l.filter?.blur ?? 0) >= 3) continue;
    const p = photos.find((ph) => ph.id === l.photoId);
    if (!p) continue;
    const face = faceBox(p);
    if (!face) continue;
    const r = mapToCanvas(l, face);
    // Clip to the layer box and canvas: a face cropped out of a panel is not visible.
    const clipped = intersect(r, { x: l.x, y: l.y, width: l.width, height: l.height });
    const onCanvas = clipped && intersect(clipped, { x: 0, y: 0, width: W, height: H });
    if (onCanvas && onCanvas.width > 4 && onCanvas.height > 4) out.push(onCanvas);
  }
  return out;
}

export function intersect(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const r = Math.min(right(a), right(b));
  const bt = Math.min(bottom(a), bottom(b));
  return r > x && bt > y ? { x, y, width: r - x, height: bt - y } : null;
}

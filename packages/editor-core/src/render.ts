import { fitRect } from "./document";
import { availableHandles, handleAnchors, HANDLE_SIZE, type SnapGuides } from "./hit-test";
import { fitFontSize, layoutStyledText, textBlockHeight, type TextLine } from "./text-layout";
import {
  LIMITS,
  type Document,
  type Gradient,
  type ImageFilter,
  type ImageLayer,
  type ImageMask,
  type Layer,
  type PolygonLayer,
  type Rect,
  type Shadow,
  type ShapeLayer,
  type TextLayer,
} from "./types";

/* ------------------------------------------------------------------ */
/* Image cache with load notifications                                 */
/* ------------------------------------------------------------------ */
// Nothing here touches the DOM at module load, so editor-core can be
// imported by the Worker and by tests running in Node.

type ImageEntry = {
  img: HTMLImageElement;
  status: "loading" | "loaded" | "error";
  promise: Promise<HTMLImageElement | null>;
};

const imageCache = new Map<string, ImageEntry>();
const imageListeners = new Set<(src: string) => void>();

/**
 * Subscribe to image load completion (success or failure). The canvas uses
 * this to repaint once an image it drew as a placeholder is ready.
 * Returns an unsubscribe function.
 */
export function onImageLoaded(listener: (src: string) => void): () => void {
  imageListeners.add(listener);
  return () => {
    imageListeners.delete(listener);
  };
}

function needsCors(src: string): boolean {
  if (!/^https?:/i.test(src)) return false;
  try {
    const origin = (globalThis as { location?: Location }).location?.origin;
    return !origin || new URL(src).origin !== origin;
  } catch {
    return false;
  }
}

/**
 * Load (or reuse) an image. Resolves with the element, or null when it
 * fails to load. Never rejects.
 */
export function loadImage(src: string): Promise<HTMLImageElement | null> {
  const cached = imageCache.get(src);
  if (cached) return cached.promise;

  const img = new Image();
  // Cross-origin images must be CORS-enabled or PNG export would be blocked
  // by a tainted canvas.
  if (needsCors(src)) img.crossOrigin = "anonymous";
  const entry = { img, status: "loading" } as ImageEntry;
  entry.promise = new Promise((resolve) => {
    const done = (ok: boolean) => {
      entry.status = ok && img.naturalWidth > 0 ? "loaded" : "error";
      resolve(entry.status === "loaded" ? img : null);
      for (const listener of [...imageListeners]) listener(src);
    };
    img.onload = () => done(true);
    img.onerror = () => done(false);
  });
  imageCache.set(src, entry);
  img.src = src;
  return entry.promise;
}

/** @deprecated use loadImage */
export const preloadImage = loadImage;

export function getImageStatus(src: string): "idle" | "loading" | "loaded" | "error" {
  return imageCache.get(src)?.status ?? "idle";
}

/** Natural size of a loaded image, or null. */
export async function getImageSize(src: string): Promise<{ width: number; height: number } | null> {
  const img = await loadImage(src);
  return img ? { width: img.naturalWidth, height: img.naturalHeight } : null;
}

function drawableImage(src: string): HTMLImageElement | null {
  const entry = imageCache.get(src);
  if (!entry) {
    void loadImage(src);
    return null;
  }
  const { img } = entry;
  // A broken image is `complete` with naturalWidth 0; drawImage would throw.
  if (entry.status !== "loaded" || !img.complete || img.naturalWidth === 0) return null;
  return img;
}

/* ------------------------------------------------------------------ */
/* Fonts                                                               */
/* ------------------------------------------------------------------ */

function fontString(layer: Pick<TextLayer, "fontWeight" | "fontSize" | "fontFamily">): string {
  return `${layer.fontWeight} ${layer.fontSize}px "${layer.fontFamily}", system-ui, sans-serif`;
}

/**
 * Ask the browser to load every font face the document's text uses.
 * Canvas text alone does not trigger a webfont download.
 */
export async function loadDocumentFonts(doc: Document): Promise<void> {
  const fonts = (globalThis as { document?: { fonts?: FontFaceSet } }).document?.fonts;
  if (!fonts) return;
  const specs = new Set<string>();
  for (const layer of doc.layers) {
    if (layer.type === "text") specs.add(`${layer.fontWeight} 32px "${layer.fontFamily}"`);
  }
  await Promise.all(
    [...specs].map((spec) => fonts.load(spec).catch(() => undefined)),
  );
  await fonts.ready.catch(() => undefined);
}

/* ------------------------------------------------------------------ */
/* Text layout                                                          */
/* ------------------------------------------------------------------ */

/**
 * Split text into lines: "\n" forces a break and each paragraph wraps on
 * spaces to `maxWidth`. A single word wider than maxWidth gets its own line.
 */
export function layoutTextLines(
  text: string,
  maxWidth: number,
  measure: (s: string) => number,
): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    const words = paragraph.split(/[ \t]+/).filter((w) => w.length > 0);
    if (words.length === 0) {
      lines.push("");
      continue;
    }
    let line = "";
    for (const word of words) {
      const test = line ? `${line} ${word}` : word;
      if (line && measure(test) > maxWidth) {
        lines.push(line);
        line = word;
      } else {
        line = test;
      }
    }
    lines.push(line);
  }
  return lines;
}

/* ------------------------------------------------------------------ */
/* Drawing helpers                                                      */
/* ------------------------------------------------------------------ */

const DEG = Math.PI / 180;

function roundRectPath(ctx: CanvasRenderingContext2D, r: Rect, radius: number): void {
  const rad = Math.max(0, Math.min(radius, r.width / 2, r.height / 2));
  ctx.beginPath();
  if (rad === 0) {
    ctx.rect(r.x, r.y, r.width, r.height);
    return;
  }
  ctx.moveTo(r.x + rad, r.y);
  ctx.arcTo(r.x + r.width, r.y, r.x + r.width, r.y + r.height, rad);
  ctx.arcTo(r.x + r.width, r.y + r.height, r.x, r.y + r.height, rad);
  ctx.arcTo(r.x, r.y + r.height, r.x, r.y, rad);
  ctx.arcTo(r.x, r.y, r.x + r.width, r.y, rad);
  ctx.closePath();
}

function polygonPath(ctx: CanvasRenderingContext2D, points: readonly (readonly [number, number])[], r: Rect): void {
  ctx.beginPath();
  points.forEach(([px, py], i) => {
    const x = r.x + px * r.width;
    const y = r.y + py * r.height;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
}

function drawPlaceholder(ctx: CanvasRenderingContext2D, layer: Layer, broken: boolean): void {
  ctx.fillStyle = "#1e293b";
  ctx.fillRect(layer.x, layer.y, layer.width, layer.height);
  if (broken) {
    ctx.strokeStyle = "#f43f5e";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(layer.x, layer.y);
    ctx.lineTo(layer.x + layer.width, layer.y + layer.height);
    ctx.moveTo(layer.x + layer.width, layer.y);
    ctx.lineTo(layer.x, layer.y + layer.height);
    ctx.stroke();
  }
}

/** Device pixels per document unit for the current transform (rotation-safe). */
function transformScale(ctx: CanvasRenderingContext2D): number {
  try {
    const m = ctx.getTransform();
    const s = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
    return Number.isFinite(s) && s > 0 ? s : 1;
  } catch {
    return 1;
  }
}

/** ctx.shadow* live in device pixels, so scale them with the transform. */
function applyShadow(ctx: CanvasRenderingContext2D, shadow: Shadow | undefined | null): void {
  if (shadow && shadow.color && shadow.color !== "transparent") {
    const k = transformScale(ctx);
    ctx.shadowColor = shadow.color;
    ctx.shadowBlur = shadow.blur * k;
    ctx.shadowOffsetX = shadow.offsetX * k;
    ctx.shadowOffsetY = shadow.offsetY * k;
  } else {
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
  }
}

/** Fill style for a gradient spanning the box `r`. Invalid colors are skipped. */
function makeGradient(ctx: CanvasRenderingContext2D, g: Gradient, r: Rect, radialToEdge = false): CanvasGradient {
  const cx = r.x + r.width / 2;
  const cy = r.y + r.height / 2;
  let grad: CanvasGradient;
  if (g.type === "radial") {
    // Built in a space squashed to the box aspect (see fillWithGradient), so
    // the radial reaches every corner: an elliptical vignette.
    // On an ellipse, offset 1 is the ellipse edge (so a glow fades out
    // completely); elsewhere it is the box corner.
    grad = ctx.createRadialGradient(0, 0, 0, 0, 0, (Math.max(r.width, 1) / 2) * (radialToEdge ? 1 : Math.SQRT2));
  } else {
    const a = (g.angle ?? 90) * DEG;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const half = Math.abs((r.width / 2) * dx) + Math.abs((r.height / 2) * dy);
    grad = ctx.createLinearGradient(cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half);
  }
  const stops = [...g.stops].sort((a, b) => a.offset - b.offset);
  for (const stop of stops) {
    try {
      grad.addColorStop(Math.min(1, Math.max(0, stop.offset)), stop.color);
    } catch {
      // Unparseable color: leave the stop out rather than failing the render.
    }
  }
  return grad;
}

/** Fill the current path with a solid color or a gradient over box `r`. */
function fillPath(
  ctx: CanvasRenderingContext2D,
  fill: string,
  gradient: Gradient | undefined,
  r: Rect,
  radialToEdge = false,
): boolean {
  if (gradient && gradient.stops.length > 0) {
    if (gradient.type === "radial") {
      ctx.save();
      ctx.translate(r.x + r.width / 2, r.y + r.height / 2);
      ctx.scale(1, r.width > 0 ? r.height / r.width : 1);
      ctx.fillStyle = makeGradient(ctx, gradient, r, radialToEdge);
      ctx.fill();
      ctx.restore();
    } else {
      ctx.fillStyle = makeGradient(ctx, gradient, r);
      ctx.fill();
    }
    return true;
  }
  if (fill && fill !== "transparent") {
    ctx.fillStyle = fill;
    ctx.fill();
    return true;
  }
  return false;
}

function hasStrokeColor(stroke: string | undefined, width: number | undefined): stroke is string {
  return !!stroke && stroke !== "transparent" && (width ?? 0) > 0;
}

/* ------------------------------------------------------------------ */
/* Image effects pipeline                                               */
/* ------------------------------------------------------------------ */

type Placement = {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  /** Destination relative to the layer box's top-left, in document units. */
  dx: number;
  dy: number;
  dw: number;
  dh: number;
};

function imagePlacement(layer: ImageLayer, nw: number, nh: number): Placement | null {
  const crop = layer.crop;
  let sx = crop ? crop.x * nw : 0;
  let sy = crop ? crop.y * nh : 0;
  let sw = crop ? crop.width * nw : nw;
  let sh = crop ? crop.height * nh : nh;
  let dest: Rect = { x: 0, y: 0, width: layer.width, height: layer.height };
  const fit = layer.fit ?? "stretch";
  if (fit === "contain") {
    dest = fitRect(sw, sh, dest, "contain");
  } else if (fit === "cover" && sw > 0 && sh > 0) {
    // Take the centered slice of the source that matches the box aspect.
    const scale = Math.max(layer.width / sw, layer.height / sh);
    const vw = layer.width / scale;
    const vh = layer.height / scale;
    sx += (sw - vw) / 2;
    sy += (sh - vh) / 2;
    sw = vw;
    sh = vh;
  }
  if (sw <= 0 || sh <= 0 || dest.width <= 0 || dest.height <= 0) return null;
  return { sx, sy, sw, sh, dx: dest.x, dy: dest.y, dw: dest.width, dh: dest.height };
}

let ctxFilterSupport: boolean | null = null;
/** Older Safari has no ctx.filter: effects then fall back to pixel math (blur is skipped). */
function supportsCtxFilter(): boolean {
  if (ctxFilterSupport !== null) return ctxFilterSupport;
  try {
    const ctx = createCanvas(1, 1).getContext("2d");
    if (!ctx || !("filter" in ctx)) {
      ctxFilterSupport = false;
    } else {
      ctx.filter = "blur(2px)";
      ctxFilterSupport = ctx.filter === "blur(2px)";
    }
  } catch {
    ctxFilterSupport = false;
  }
  return ctxFilterSupport;
}

function createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

function context(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no 2d context");
  return ctx;
}

/** CSS filter for brightness/contrast/saturation/grayscale/hue/blur, or "none". */
function cssFilter(f: ImageFilter | undefined, pixelScale: number, includeBlur = true): string {
  if (!f) return "none";
  const parts: string[] = [];
  if (f.brightness !== undefined && f.brightness !== 1) parts.push(`brightness(${f.brightness})`);
  if (f.contrast !== undefined && f.contrast !== 1) parts.push(`contrast(${f.contrast})`);
  if (f.saturation !== undefined && f.saturation !== 1) parts.push(`saturate(${f.saturation})`);
  if (f.grayscale) parts.push(`grayscale(${f.grayscale})`);
  if (f.hueRotate) parts.push(`hue-rotate(${f.hueRotate}deg)`);
  if (includeBlur && f.blur) parts.push(`blur(${(f.blur * pixelScale).toFixed(2)}px)`);
  return parts.length ? parts.join(" ") : "none";
}

function hasColorFilter(f: ImageFilter | undefined): boolean {
  return cssFilter(f, 1, false) !== "none";
}

/** True when the image needs the offscreen pipeline instead of a direct draw. */
function needsPipeline(layer: ImageLayer): boolean {
  const f = layer.filter;
  return !!(
    layer.flipX ||
    (layer.tint && layer.tint.amount > 0) ||
    (layer.vignette ?? 0) > 0 ||
    layer.mask ||
    (layer.outline && layer.outline.width > 0) ||
    (f && ((f.grayscale ?? 0) > 0 || (f.blur ?? 0) > 0 || (f.hueRotate ?? 0) !== 0)) ||
    (hasColorFilter(f) && !supportsCtxFilter())
  );
}

type Processed = { canvas: HTMLCanvasElement; pad: number; pixels: number };

const PROCESSED_MAX_ENTRIES = 40;
/** Total cached pixels (~4 bytes each): 48 MP ≈ 190 MB worst case. */
const PROCESSED_MAX_PIXELS = 48_000_000;
const MAX_BITMAP_SIDE = 4096;
const processedCache = new Map<string, Processed | null>();
let processedPixels = 0;

function cachePut(key: string, value: Processed | null): void {
  processedCache.set(key, value);
  if (value) processedPixels += value.pixels;
  while (
    processedCache.size > PROCESSED_MAX_ENTRIES ||
    (processedPixels > PROCESSED_MAX_PIXELS && processedCache.size > 1)
  ) {
    const oldest = processedCache.keys().next().value as string;
    const v = processedCache.get(oldest);
    if (v) {
      processedPixels -= v.pixels;
      // Release the backing store now instead of waiting for GC.
      v.canvas.width = 0;
      v.canvas.height = 0;
    }
    processedCache.delete(oldest);
  }
}

/** Drop every cached processed bitmap (e.g. after a big zoom change). */
export function clearRenderCache(): void {
  for (const v of processedCache.values()) {
    if (v) {
      v.canvas.width = 0;
      v.canvas.height = 0;
    }
  }
  processedCache.clear();
  processedPixels = 0;
}

/** Bucket the pixel scale to quarter-octave steps (rounded up) so zooming reuses entries. */
function bucketScale(s: number): number {
  return 2 ** (Math.ceil(Math.log2(Math.max(s, 1 / 64)) * 4) / 4);
}

function luminance(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function parseColor(color: string): [number, number, number] | null {
  try {
    const ctx = context(createCanvas(1, 1));
    ctx.fillStyle = "#000000";
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2]];
  } catch {
    return null;
  }
}

/**
 * Per-pixel color work: the filter fallback for browsers without ctx.filter,
 * then tint / duotone. Runs once per cached bitmap.
 */
function applyPixelEffects(ctx: CanvasRenderingContext2D, w: number, h: number, layer: ImageLayer, fallbackFilter: boolean): void {
  const tint = layer.tint && layer.tint.amount > 0 ? layer.tint : null;
  if (!tint && !fallbackFilter) return;
  const image = ctx.getImageData(0, 0, w, h);
  const d = image.data;
  const f = layer.filter ?? {};
  const bright = f.brightness ?? 1;
  const contrast = f.contrast ?? 1;
  const sat = f.saturation ?? 1;
  const gray = f.grayscale ?? 0;
  const hue = (f.hueRotate ?? 0) * DEG;
  // Hue-rotate matrix (same as the CSS filter).
  const cosH = Math.cos(hue);
  const sinH = Math.sin(hue);
  const hm = [
    0.213 + cosH * 0.787 - sinH * 0.213, 0.715 - cosH * 0.715 - sinH * 0.715, 0.072 - cosH * 0.072 + sinH * 0.928,
    0.213 - cosH * 0.213 + sinH * 0.143, 0.715 + cosH * 0.285 + sinH * 0.14, 0.072 - cosH * 0.072 - sinH * 0.283,
    0.213 - cosH * 0.213 - sinH * 0.787, 0.715 - cosH * 0.715 + sinH * 0.715, 0.072 + cosH * 0.928 + sinH * 0.072,
  ];
  const col = tint ? parseColor(tint.color) ?? [255, 0, 0] : [0, 0, 0];
  const shadowCol = tint ? parseColor(tint.shadowColor ?? "#000000") ?? [0, 0, 0] : [0, 0, 0];
  const amount = tint ? Math.min(1, Math.max(0, tint.amount)) : 0;

  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    let r = d[i];
    let g = d[i + 1];
    let b = d[i + 2];
    if (fallbackFilter) {
      r *= bright;
      g *= bright;
      b *= bright;
      if (contrast !== 1) {
        r = (r - 127.5) * contrast + 127.5;
        g = (g - 127.5) * contrast + 127.5;
        b = (b - 127.5) * contrast + 127.5;
      }
      if (sat !== 1 || gray > 0) {
        const L = luminance(r, g, b);
        const s = sat * (1 - gray);
        r = L + (r - L) * s;
        g = L + (g - L) * s;
        b = L + (b - L) * s;
      }
      if (hue) {
        const nr = r * hm[0] + g * hm[1] + b * hm[2];
        const ng = r * hm[3] + g * hm[4] + b * hm[5];
        const nb = r * hm[6] + g * hm[7] + b * hm[8];
        r = nr;
        g = ng;
        b = nb;
      }
    }
    if (tint) {
      const L = Math.min(1, Math.max(0, luminance(r, g, b) / 255));
      let tr: number;
      let tg: number;
      let tb: number;
      if (tint.mode === "duotone") {
        tr = shadowCol[0] + (col[0] - shadowCol[0]) * L;
        tg = shadowCol[1] + (col[1] - shadowCol[1]) * L;
        tb = shadowCol[2] + (col[2] - shadowCol[2]) * L;
      } else {
        // Colorize keeping luminance: dark stays dark, light goes toward white.
        if (L < 0.5) {
          tr = col[0] * 2 * L;
          tg = col[1] * 2 * L;
          tb = col[2] * 2 * L;
        } else {
          const k = 2 * L - 1;
          tr = col[0] + (255 - col[0]) * k;
          tg = col[1] + (255 - col[1]) * k;
          tb = col[2] + (255 - col[2]) * k;
        }
      }
      r += (tr - r) * amount;
      g += (tg - g) * amount;
      b += (tb - b) * amount;
    }
    d[i] = r;
    d[i + 1] = g;
    d[i + 2] = b;
  }
  ctx.putImageData(image, 0, 0);
}

function maskPath(ctx: CanvasRenderingContext2D, mask: ImageMask, w: number, h: number, s: number, inset: number): void {
  if (mask.shape === "ellipse") {
    ctx.beginPath();
    ctx.ellipse(w / 2, h / 2, Math.max(0.5, w / 2 - inset), Math.max(0.5, h / 2 - inset), 0, 0, Math.PI * 2);
  } else if (mask.shape === "polygon" && mask.points && mask.points.length >= 3) {
    polygonPath(ctx, mask.points, { x: 0, y: 0, width: w, height: h });
  } else {
    roundRectPath(
      ctx,
      { x: inset, y: inset, width: Math.max(1, w - inset * 2), height: Math.max(1, h - inset * 2) },
      Math.max(0, (mask.radius ?? 0) * s - inset),
    );
  }
}

function applyVignette(ctx: CanvasRenderingContext2D, w: number, h: number, amount: number): void {
  ctx.save();
  ctx.globalCompositeOperation = "source-atop";
  ctx.translate(w / 2, h / 2);
  ctx.scale(w / 2, h / 2);
  const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, Math.SQRT2);
  grad.addColorStop(0, "rgba(0,0,0,0)");
  grad.addColorStop(0.4, "rgba(0,0,0,0)");
  grad.addColorStop(0.72, `rgba(0,0,0,${(amount * 0.55).toFixed(3)})`);
  grad.addColorStop(1, `rgba(0,0,0,${Math.min(1, amount).toFixed(3)})`);
  ctx.fillStyle = grad;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
}

function applyMask(ctx: CanvasRenderingContext2D, mask: ImageMask, w: number, h: number, s: number): void {
  const feather = (mask.feather ?? 0) * s;
  const m = context(createCanvas(w, h));
  m.fillStyle = "#000";
  if (feather > 0) {
    // Feather without ctx.filter: draw the shape far off-canvas and keep only
    // its blurred shadow, shifted back into place. Works in every browser.
    const off = w + h + feather * 4;
    m.shadowColor = "#000";
    m.shadowBlur = feather;
    m.shadowOffsetX = off;
    m.translate(-off, 0);
    maskPath(m, mask, w, h, s, feather / 2);
  } else {
    maskPath(m, mask, w, h, s, 0);
  }
  m.fill();
  ctx.save();
  ctx.globalCompositeOperation = "destination-in";
  ctx.drawImage(m.canvas, 0, 0);
  ctx.restore();
  m.canvas.width = 0;
}

/**
 * Build (or reuse) the processed bitmap for an image layer: crop/fit/flip →
 * filter → tint/duotone → vignette → mask, then the outline silhouette under
 * it and the mask ring on top. Drawn with one drawImage, so opacity, blend
 * mode and the drop shadow apply to the whole sticker at once.
 */
function getProcessedImage(
  ctx: CanvasRenderingContext2D,
  layer: ImageLayer,
  img: HTMLImageElement,
): Processed | null {
  const outlineW = layer.outline && layer.outline.width > 0 ? layer.outline.width : 0;
  const ringW = layer.mask?.stroke && layer.mask.stroke.width > 0 ? layer.mask.stroke.width : 0;
  // Polygon rings are centered on the path, so half the ring can sit outside the box.
  const pad = outlineW + (layer.mask?.shape === "polygon" ? ringW / 2 : 0) + (outlineW || ringW ? 2 : 0);
  let s = bucketScale(transformScale(ctx));
  s = Math.min(s, MAX_BITMAP_SIDE / (layer.width + pad * 2), MAX_BITMAP_SIDE / (layer.height + pad * 2));
  const fallback = !supportsCtxFilter();
  const key = JSON.stringify([
    layer.src,
    img.naturalWidth,
    img.naturalHeight,
    Math.round(layer.width * 100) / 100,
    Math.round(layer.height * 100) / 100,
    layer.fit ?? "stretch",
    layer.crop ?? null,
    layer.filter ?? null,
    layer.flipX ?? false,
    layer.tint ?? null,
    layer.vignette ?? 0,
    layer.mask ?? null,
    layer.outline ?? null,
    s,
  ]);
  if (processedCache.has(key)) {
    const hit = processedCache.get(key) ?? null;
    // Refresh LRU position.
    processedCache.delete(key);
    processedCache.set(key, hit);
    return hit;
  }

  let result: Processed | null = null;
  try {
    result = buildProcessed(layer, img, s, pad, outlineW, ringW, fallback);
  } catch {
    result = null; // e.g. a tainted canvas: fall back to a plain draw
  }
  cachePut(key, result);
  return result;
}

function buildProcessed(
  layer: ImageLayer,
  img: HTMLImageElement,
  s: number,
  pad: number,
  outlineW: number,
  ringW: number,
  fallback: boolean,
): Processed | null {
  const place = imagePlacement(layer, img.naturalWidth, img.naturalHeight);
  if (!place) return null;
  const w = Math.max(1, Math.round(layer.width * s));
  const h = Math.max(1, Math.round(layer.height * s));
  const kx = w / layer.width;
  const ky = h / layer.height;

  // 1. crop/fit/flip + filter, in box space.
  const base = context(createCanvas(w, h));
  if (layer.flipX) {
    base.translate(w, 0);
    base.scale(-1, 1);
  }
  const blur = layer.filter?.blur ?? 0;
  const filter = fallback ? "none" : cssFilter(layer.filter, s);
  let dx = place.dx * kx;
  let dy = place.dy * ky;
  let dw = place.dw * kx;
  let dh = place.dh * ky;
  if (filter !== "none" && blur > 0 && dw >= w - 1 && dh >= h - 1) {
    // A blurred photo that fills the box would fade to transparent at its
    // edges; overscan slightly so the box stays solid.
    const grow = blur * s * 2;
    dx -= grow;
    dy -= grow;
    dw += grow * 2;
    dh += grow * 2;
  }
  if (filter !== "none") base.filter = filter;
  base.drawImage(img, place.sx, place.sy, place.sw, place.sh, dx, dy, dw, dh);
  base.setTransform(1, 0, 0, 1, 0, 0);
  if (filter !== "none") base.filter = "none";

  // 2. per-pixel color (filter fallback, tint, duotone).
  applyPixelEffects(base, w, h, layer, fallback && hasColorFilter(layer.filter));

  // 3. vignette (darkens only where there are pixels).
  if ((layer.vignette ?? 0) > 0) applyVignette(base, w, h, layer.vignette ?? 0);

  // 4. mask.
  if (layer.mask) applyMask(base, layer.mask, w, h, s);

  const p = Math.ceil(pad * s);
  if (p === 0) {
    return { canvas: base.canvas, pad: 0, pixels: w * h };
  }

  // 5. compose: outline silhouette under the image, ring on top.
  const out = context(createCanvas(w + p * 2, h + p * 2));
  if (outlineW > 0 && layer.outline) {
    const sil = context(createCanvas(w + p * 2, h + p * 2));
    const ow = outlineW * s;
    // Dilate the alpha by stamping the image around circles of decreasing
    // radius; the inner rings fill the gaps a single ring leaves around thin
    // features (fingers, hair).
    for (const radius of [ow, ow * 0.66, ow * 0.33]) {
      if (radius < 0.5) continue;
      const steps = Math.min(96, Math.max(12, Math.ceil((Math.PI * 2 * radius) / 1.5)));
      for (let i = 0; i < steps; i += 1) {
        const a = (i / steps) * Math.PI * 2;
        sil.drawImage(base.canvas, p + Math.cos(a) * radius, p + Math.sin(a) * radius);
      }
    }
    sil.drawImage(base.canvas, p, p);
    sil.globalCompositeOperation = "source-in";
    sil.fillStyle = layer.outline.color;
    sil.fillRect(0, 0, w + p * 2, h + p * 2);
    out.drawImage(sil.canvas, 0, 0);
    sil.canvas.width = 0;
  }
  out.drawImage(base.canvas, p, p);
  base.canvas.width = 0;

  if (ringW > 0 && layer.mask?.stroke) {
    const rw = ringW * s;
    out.save();
    out.translate(p, p);
    // Ellipse/rect rings sit just inside the box edge; polygon rings are centered.
    maskPath(out, layer.mask, w, h, s, layer.mask.shape === "polygon" ? 0 : rw / 2);
    out.strokeStyle = layer.mask.stroke.color;
    out.lineWidth = rw;
    out.lineJoin = "round";
    out.stroke();
    out.restore();
  }
  return { canvas: out.canvas, pad: p / s, pixels: (w + p * 2) * (h + p * 2) };
}

function drawImageLayer(ctx: CanvasRenderingContext2D, layer: ImageLayer): void {
  const img = drawableImage(layer.src);
  if (!img) {
    drawPlaceholder(ctx, layer, getImageStatus(layer.src) === "error");
    return;
  }

  if (needsPipeline(layer)) {
    const processed = getProcessedImage(ctx, layer, img);
    if (processed) {
      applyShadow(ctx, layer.shadow);
      ctx.drawImage(
        processed.canvas,
        layer.x - processed.pad,
        layer.y - processed.pad,
        layer.width + processed.pad * 2,
        layer.height + processed.pad * 2,
      );
      applyShadow(ctx, null);
      return;
    }
    // Fall through to the plain draw if processing failed.
  }

  const place = imagePlacement(layer, img.naturalWidth, img.naturalHeight);
  if (!place) return;
  const filter = supportsCtxFilter() ? cssFilter(layer.filter, transformScale(ctx)) : "none";
  if (filter !== "none") ctx.filter = filter;
  applyShadow(ctx, layer.shadow);
  ctx.drawImage(
    img,
    place.sx,
    place.sy,
    place.sw,
    place.sh,
    layer.x + place.dx,
    layer.y + place.dy,
    place.dw,
    place.dh,
  );
  applyShadow(ctx, null);
  if (filter !== "none") ctx.filter = "none";
}

/* ------------------------------------------------------------------ */
/* Shapes                                                               */
/* ------------------------------------------------------------------ */

function drawShape(ctx: CanvasRenderingContext2D, layer: ShapeLayer | PolygonLayer): void {
  const box = { x: layer.x, y: layer.y, width: layer.width, height: layer.height };
  if (layer.type === "rect") {
    roundRectPath(ctx, box, layer.radius ?? 0);
  } else if (layer.type === "ellipse") {
    ctx.beginPath();
    ctx.ellipse(
      layer.x + layer.width / 2,
      layer.y + layer.height / 2,
      layer.width / 2,
      layer.height / 2,
      0,
      0,
      Math.PI * 2,
    );
  } else if (layer.type === "polygon") {
    if (!layer.points || layer.points.length < 3) return;
    polygonPath(ctx, layer.points, box);
  }
  const stroke = hasStrokeColor(layer.stroke, layer.strokeWidth);
  const hasFill = !!layer.gradient || (!!layer.fill && layer.fill !== "transparent");
  // The shadow goes on whichever pass draws first, so it is cast once.
  applyShadow(ctx, layer.shadow);
  fillPath(ctx, layer.fill, layer.gradient, box, layer.type === "ellipse");
  if (hasFill) applyShadow(ctx, null);
  if (stroke) {
    ctx.strokeStyle = layer.stroke;
    ctx.lineWidth = layer.strokeWidth;
    if (layer.type === "polygon") ctx.lineJoin = "round";
    ctx.stroke();
  }
  applyShadow(ctx, null);
}

/* ------------------------------------------------------------------ */
/* Text                                                                 */
/* ------------------------------------------------------------------ */

type TextMetrics = {
  fontSize: number;
  lines: TextLine[];
  lineHeight: number;
  /** Draw a run at (x, y), filling or stroking. */
  draw: (text: string, x: number, y: number, mode: "fill" | "stroke") => void;
};

function prepareText(ctx: CanvasRenderingContext2D, layer: TextLayer): TextMetrics {
  const ls = layer.letterSpacing ?? 0;
  const native = ls !== 0 && "letterSpacing" in ctx;
  const setFont = (size: number) => {
    ctx.font = fontString({ ...layer, fontSize: size });
    if (native) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${ls}px`;
  };
  // With native letterSpacing, measureText already includes it.
  const measure = (s: string) =>
    ctx.measureText(s).width + (ls !== 0 && !native ? ls * [...s].length : 0);
  const lineMul = layer.lineHeight ?? 1.2;
  const layoutAt = (size: number) => {
    setFont(size);
    return layoutStyledText(layer.text, layer.highlights, layer.width, measure);
  };

  let fontSize = layer.fontSize;
  if (layer.autoFit) {
    fontSize = fitFontSize(layer.fontSize, LIMITS.fontSize.min, layer.width, layer.height, lineMul, layoutAt);
  }
  const lines = layoutAt(fontSize);

  const draw = (text: string, x: number, y: number, mode: "fill" | "stroke") => {
    if (ls === 0 || native) {
      if (mode === "fill") ctx.fillText(text, x, y);
      else ctx.strokeText(text, x, y);
      return;
    }
    // Manual letter spacing (browsers without ctx.letterSpacing).
    let cx = x;
    for (const ch of text) {
      if (mode === "fill") ctx.fillText(ch, cx, y);
      else ctx.strokeText(ch, cx, y);
      cx += ctx.measureText(ch).width + ls;
    }
  };
  return { fontSize, lines, lineHeight: fontSize * lineMul, draw };
}

function drawText(ctx: CanvasRenderingContext2D, layer: TextLayer): void {
  const { fontSize, lines, lineHeight, draw } = prepareText(ctx, layer);
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  const lineX = (width: number) =>
    layer.align === "center"
      ? layer.x + (layer.width - width) / 2
      : layer.align === "right"
        ? layer.x + layer.width - width
        : layer.x;

  if (layer.background && layer.background.fill !== "transparent") {
    const blockWidth = Math.max(0, ...lines.map((l) => l.width));
    const blockHeight = textBlockHeight(lines.length, fontSize, layer.lineHeight ?? 1.2);
    const pad = layer.background.padding;
    roundRectPath(
      ctx,
      { x: lineX(blockWidth) - pad, y: layer.y - pad, width: blockWidth + pad * 2, height: blockHeight + pad * 2 },
      layer.background.radius,
    );
    ctx.fillStyle = layer.background.fill;
    ctx.fill();
  }

  const highlights = layer.highlights ?? [];
  const strokeWidth = layer.strokeWidth ?? 0;
  const strokeFor = (style: number) => highlights[style]?.stroke ?? layer.stroke;
  const fillFor = (style: number) => highlights[style]?.fill ?? layer.fill;
  const anyStroke =
    strokeWidth > 0 && lines.some((l) => l.runs.some((r) => hasStrokeColor(strokeFor(r.style), strokeWidth)));

  if (anyStroke) {
    // Stroke at 2× width then fill on top: the visible outline sits fully
    // outside the glyphs, the way thumbnail text is usually outlined.
    applyShadow(ctx, layer.shadow);
    ctx.lineWidth = strokeWidth * 2;
    ctx.lineJoin = "round";
    ctx.miterLimit = 2;
    lines.forEach((line, i) => {
      const x0 = lineX(line.width);
      for (const run of line.runs) {
        const stroke = strokeFor(run.style);
        if (!hasStrokeColor(stroke, strokeWidth)) continue;
        ctx.strokeStyle = stroke;
        draw(run.text, x0 + run.x, layer.y + i * lineHeight, "stroke");
      }
    });
  }
  applyShadow(ctx, anyStroke ? null : layer.shadow);
  lines.forEach((line, i) => {
    const x0 = lineX(line.width);
    for (const run of line.runs) {
      ctx.fillStyle = fillFor(run.style);
      draw(run.text, x0 + run.x, layer.y + i * lineHeight, "fill");
    }
  });
  applyShadow(ctx, null);
}

/** Font size a text layer is drawn at (differs from fontSize when autoFit shrinks it). */
export function measureRenderedFontSize(ctx: CanvasRenderingContext2D, layer: TextLayer): number {
  ctx.save();
  try {
    return prepareText(ctx, layer).fontSize;
  } finally {
    ctx.restore();
  }
}

function drawLayer(ctx: CanvasRenderingContext2D, layer: Layer): void {
  if (!layer.visible || layer.opacity <= 0) return;

  ctx.save();
  ctx.globalAlpha = layer.opacity;
  if (layer.blendMode && layer.blendMode !== "normal") {
    ctx.globalCompositeOperation = layer.blendMode;
  }
  if (layer.rotation) {
    const cx = layer.x + layer.width / 2;
    const cy = layer.y + layer.height / 2;
    ctx.translate(cx, cy);
    ctx.rotate((layer.rotation * Math.PI) / 180);
    ctx.translate(-cx, -cy);
  }

  try {
    switch (layer.type) {
      case "image":
        drawImageLayer(ctx, layer);
        break;
      case "rect":
      case "ellipse":
      case "polygon":
        drawShape(ctx, layer);
        break;
      case "text":
        drawText(ctx, layer);
        break;
    }
  } catch (error) {
    // One bad layer must not blank the whole canvas.
    console.warn(`Could not draw layer ${layer.id}`, error);
  }

  ctx.restore();
}

export function isReferenceLayer(layer: Layer): boolean {
  return layer.type === "image" && layer.role === "reference";
}

export type RenderOptions = {
  /** Draw reference overlays. Default true (editor); export passes false. */
  includeReferences?: boolean;
};

export function renderDocument(
  ctx: CanvasRenderingContext2D,
  doc: Document,
  options: RenderOptions = {},
): void {
  const includeReferences = options.includeReferences ?? true;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.restore();
  ctx.fillStyle = doc.background;
  ctx.fillRect(0, 0, doc.width, doc.height);
  for (const layer of doc.layers) {
    if (!includeReferences && isReferenceLayer(layer)) continue;
    drawLayer(ctx, layer);
  }
}

function withLayerTransform(ctx: CanvasRenderingContext2D, layer: Layer, draw: () => void): void {
  ctx.save();
  if (layer.rotation) {
    const cx = layer.x + layer.width / 2;
    const cy = layer.y + layer.height / 2;
    ctx.translate(cx, cy);
    ctx.rotate((layer.rotation * Math.PI) / 180);
    ctx.translate(-cx, -cy);
  }
  draw();
  ctx.restore();
}

export type OverlayOptions = {
  /** Canvas pixels per screen pixel, so overlays keep a constant on-screen size. */
  pixelRatio?: number;
};

/** Thin outline used for hover feedback. */
export function drawHoverOutline(
  ctx: CanvasRenderingContext2D,
  layer: Layer,
  options: OverlayOptions = {},
): void {
  const k = options.pixelRatio ?? 1;
  withLayerTransform(ctx, layer, () => {
    ctx.strokeStyle = "rgba(56, 189, 248, 0.7)";
    ctx.lineWidth = 1.5 * k;
    ctx.strokeRect(layer.x, layer.y, layer.width, layer.height);
  });
}

export function drawSelection(
  ctx: CanvasRenderingContext2D,
  layer: Layer,
  options: OverlayOptions & {
    /** Grab size in canvas px; decides which handles exist (match hitResizeHandle). */
    handleSize?: number;
    /** Drawn square size in canvas px. Defaults to handleSize. */
    visualSize?: number;
  } = {},
): void {
  const k = options.pixelRatio ?? 1;
  const hitSize = options.handleSize ?? HANDLE_SIZE * k;
  const size = options.visualSize ?? hitSize;
  withLayerTransform(ctx, layer, () => {
    ctx.strokeStyle = layer.locked ? "#fbbf24" : "#38bdf8";
    ctx.lineWidth = 1.5 * k;
    ctx.setLineDash([6 * k, 4 * k]);
    ctx.strokeRect(layer.x, layer.y, layer.width, layer.height);
    ctx.setLineDash([]);
    if (layer.locked) return;
    ctx.fillStyle = "#f8fafc";
    ctx.strokeStyle = "#0ea5e9";
    ctx.lineWidth = 1.5 * k;
    const anchors = handleAnchors(layer);
    for (const name of availableHandles(layer, hitSize)) {
      const a = anchors[name];
      ctx.fillRect(a.x - size / 2, a.y - size / 2, size, size);
      ctx.strokeRect(a.x - size / 2, a.y - size / 2, size, size);
    }
  });
}

/** Snap guide lines spanning the canvas. */
export function drawGuides(
  ctx: CanvasRenderingContext2D,
  doc: Document,
  guides: SnapGuides,
  options: OverlayOptions = {},
): void {
  const k = options.pixelRatio ?? 1;
  ctx.save();
  ctx.strokeStyle = "#f472b6";
  ctx.lineWidth = 1 * k;
  ctx.beginPath();
  for (const x of guides.vertical) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, doc.height);
  }
  for (const y of guides.horizontal) {
    ctx.moveTo(0, y);
    ctx.lineTo(doc.width, y);
  }
  ctx.stroke();
  ctx.restore();
}

export type RenderToCanvasOptions = {
  /** Output pixels per document pixel. Default 1 (1280×720). 0.5 → 640×360. */
  scale?: number;
  /** Include reference overlays. Default false. */
  includeReferences?: boolean;
};

function imageLayersToLoad(doc: Document, includeReferences: boolean): ImageLayer[] {
  return doc.layers.filter(
    (layer): layer is ImageLayer =>
      layer.type === "image" && layer.visible && (includeReferences || layer.role !== "reference"),
  );
}

/**
 * Render the document into a new canvas of (doc size × scale), after its
 * fonts and images have loaded. The canvas stays untainted as long as every
 * image is same-origin or CORS-enabled.
 */
export async function renderDocumentToCanvas(
  doc: Document,
  options: RenderToCanvasOptions = {},
): Promise<HTMLCanvasElement> {
  const includeReferences = options.includeReferences ?? false;
  const scale = options.scale && options.scale > 0 && Number.isFinite(options.scale) ? options.scale : 1;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(doc.width * scale));
  canvas.height = Math.max(1, Math.round(doc.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not create canvas context");

  await Promise.all([
    loadDocumentFonts(doc),
    ...imageLayersToLoad(doc, includeReferences).map((layer) => loadImage(layer.src)),
  ]);

  ctx.setTransform(canvas.width / doc.width, 0, 0, canvas.height / doc.height, 0, 0);
  ctx.imageSmoothingQuality = "high";
  renderDocument(ctx, doc, { includeReferences });
  return canvas;
}

export type ExportOptions = {
  /** Include reference overlays. Default false. */
  includeReferences?: boolean;
  /** Default "image/png". */
  type?: "image/png" | "image/jpeg";
  /** 0–1, JPEG only. Default 0.9. */
  quality?: number;
  /** Output pixels per document pixel. Default 1. */
  scale?: number;
};

/**
 * Render the document to an image blob (PNG by default, or JPEG), waiting for
 * its fonts and images. E.g. `{ type: "image/jpeg", quality: 0.85, scale: 0.5 }`
 * gives a 640×360 JPEG.
 */
export async function exportDocumentPng(
  doc: Document,
  options: ExportOptions = {},
): Promise<Blob> {
  const type = options.type ?? "image/png";
  const canvas = await renderDocumentToCanvas(doc, {
    scale: options.scale,
    includeReferences: options.includeReferences,
  });
  if (type === "image/jpeg") {
    // JPEG has no alpha: flatten onto the document background explicitly.
    const flat = document.createElement("canvas");
    flat.width = canvas.width;
    flat.height = canvas.height;
    const fctx = flat.getContext("2d");
    if (fctx) {
      fctx.fillStyle = "#000000";
      fctx.fillRect(0, 0, flat.width, flat.height);
      fctx.drawImage(canvas, 0, 0);
      return canvasToBlob(flat, type, options.quality ?? 0.9);
    }
  }
  return canvasToBlob(canvas, type, options.quality);
}

/** Alias of exportDocumentPng for callers that export JPEG too. */
export const exportDocumentImage = exportDocumentPng;

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob(
        (blob) => {
          if (!blob) reject(new Error("Image export failed"));
          else resolve(blob);
        },
        type,
        quality,
      );
    } catch (error) {
      // A cross-origin image without CORS taints the canvas.
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

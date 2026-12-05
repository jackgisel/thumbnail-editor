import { fitRect } from "./document";
import { availableHandles, handleAnchors, HANDLE_SIZE, type SnapGuides } from "./hit-test";
import type { Document, ImageLayer, Layer, Rect, ShapeLayer, TextLayer } from "./types";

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
/* Drawing                                                              */
/* ------------------------------------------------------------------ */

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

function filterString(layer: ImageLayer): string {
  const f = layer.filter;
  if (!f) return "none";
  const parts: string[] = [];
  if (f.brightness !== undefined && f.brightness !== 1) parts.push(`brightness(${f.brightness})`);
  if (f.contrast !== undefined && f.contrast !== 1) parts.push(`contrast(${f.contrast})`);
  if (f.saturation !== undefined && f.saturation !== 1) parts.push(`saturate(${f.saturation})`);
  return parts.length ? parts.join(" ") : "none";
}

function drawImageLayer(ctx: CanvasRenderingContext2D, layer: ImageLayer): void {
  const img = drawableImage(layer.src);
  if (!img) {
    drawPlaceholder(ctx, layer, getImageStatus(layer.src) === "error");
    return;
  }
  const nw = img.naturalWidth;
  const nh = img.naturalHeight;
  const crop = layer.crop;
  let sx = crop ? crop.x * nw : 0;
  let sy = crop ? crop.y * nh : 0;
  let sw = crop ? crop.width * nw : nw;
  let sh = crop ? crop.height * nh : nh;
  let dest: Rect = { x: layer.x, y: layer.y, width: layer.width, height: layer.height };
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
  if (sw <= 0 || sh <= 0 || dest.width <= 0 || dest.height <= 0) return;

  const filter = filterString(layer);
  if (filter !== "none") ctx.filter = filter;
  ctx.drawImage(img, sx, sy, sw, sh, dest.x, dest.y, dest.width, dest.height);
  if (filter !== "none") ctx.filter = "none";
}

function drawShape(ctx: CanvasRenderingContext2D, layer: ShapeLayer): void {
  const box = { x: layer.x, y: layer.y, width: layer.width, height: layer.height };
  if (layer.type === "rect") {
    roundRectPath(ctx, box, layer.radius ?? 0);
  } else {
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
  }
  if (layer.fill && layer.fill !== "transparent") {
    ctx.fillStyle = layer.fill;
    ctx.fill();
  }
  if (layer.strokeWidth > 0 && layer.stroke && layer.stroke !== "transparent") {
    ctx.strokeStyle = layer.stroke;
    ctx.lineWidth = layer.strokeWidth;
    ctx.stroke();
  }
}

function drawText(ctx: CanvasRenderingContext2D, layer: TextLayer): void {
  ctx.font = fontString(layer);
  ctx.textAlign = layer.align;
  ctx.textBaseline = "top";
  const lines = layoutTextLines(layer.text, layer.width, (s) => ctx.measureText(s).width);
  const lineHeight = layer.fontSize * (layer.lineHeight ?? 1.2);
  const textX =
    layer.align === "center"
      ? layer.x + layer.width / 2
      : layer.align === "right"
        ? layer.x + layer.width
        : layer.x;

  if (layer.background && layer.background.fill !== "transparent") {
    const widths = lines.map((line) => ctx.measureText(line).width);
    const blockWidth = Math.max(0, ...widths);
    const blockHeight = (lines.length - 1) * lineHeight + layer.fontSize;
    const left =
      layer.align === "center"
        ? textX - blockWidth / 2
        : layer.align === "right"
          ? textX - blockWidth
          : textX;
    const pad = layer.background.padding;
    roundRectPath(
      ctx,
      { x: left - pad, y: layer.y - pad, width: blockWidth + pad * 2, height: blockHeight + pad * 2 },
      layer.background.radius,
    );
    ctx.fillStyle = layer.background.fill;
    ctx.fill();
  }

  const shadow = layer.shadow;
  const setShadow = (on: boolean) => {
    if (on && shadow) {
      ctx.shadowColor = shadow.color;
      ctx.shadowBlur = shadow.blur;
      ctx.shadowOffsetX = shadow.offsetX;
      ctx.shadowOffsetY = shadow.offsetY;
    } else {
      ctx.shadowColor = "transparent";
      ctx.shadowBlur = 0;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
    }
  };

  const strokeWidth = layer.strokeWidth ?? 0;
  const hasStroke = strokeWidth > 0 && !!layer.stroke && layer.stroke !== "transparent";
  if (hasStroke) {
    // Stroke at 2× width then fill on top: the visible outline sits fully
    // outside the glyphs, the way thumbnail text is usually outlined.
    setShadow(true);
    ctx.strokeStyle = layer.stroke as string;
    ctx.lineWidth = strokeWidth * 2;
    ctx.lineJoin = "round";
    ctx.miterLimit = 2;
    lines.forEach((line, i) => ctx.strokeText(line, textX, layer.y + i * lineHeight));
  }
  setShadow(!hasStroke);
  ctx.fillStyle = layer.fill;
  lines.forEach((line, i) => ctx.fillText(line, textX, layer.y + i * lineHeight));
  setShadow(false);
}

function drawLayer(ctx: CanvasRenderingContext2D, layer: Layer): void {
  if (!layer.visible || layer.opacity <= 0) return;

  ctx.save();
  ctx.globalAlpha = layer.opacity;
  if (layer.rotation) {
    const cx = layer.x + layer.width / 2;
    const cy = layer.y + layer.height / 2;
    ctx.translate(cx, cy);
    ctx.rotate((layer.rotation * Math.PI) / 180);
    ctx.translate(-cx, -cy);
  }

  switch (layer.type) {
    case "image":
      drawImageLayer(ctx, layer);
      break;
    case "rect":
    case "ellipse":
      drawShape(ctx, layer);
      break;
    case "text":
      drawText(ctx, layer);
      break;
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

export type ExportOptions = {
  /** Include reference overlays in the PNG. Default false. */
  includeReferences?: boolean;
};

/** Render the document to a PNG blob, waiting for its fonts and images. */
export async function exportDocumentPng(
  doc: Document,
  options: ExportOptions = {},
): Promise<Blob> {
  const includeReferences = options.includeReferences ?? false;
  const canvas = document.createElement("canvas");
  canvas.width = doc.width;
  canvas.height = doc.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not create canvas context");

  await Promise.all([
    loadDocumentFonts(doc),
    ...doc.layers
      .filter(
        (layer): layer is ImageLayer =>
          layer.type === "image" && layer.visible && (includeReferences || layer.role !== "reference"),
      )
      .map((layer) => loadImage(layer.src)),
  ]);

  renderDocument(ctx, doc, { includeReferences });

  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((blob) => {
        if (!blob) reject(new Error("PNG export failed"));
        else resolve(blob);
      }, "image/png");
    } catch (error) {
      // A cross-origin image without CORS taints the canvas.
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

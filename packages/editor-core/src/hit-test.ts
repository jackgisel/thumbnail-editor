import type { Document, Layer, Rect, ResizeHandle } from "./types";

type Point = { x: number; y: number };
type Box = Pick<Layer, "x" | "y" | "width" | "height" | "rotation">;

const DEG = Math.PI / 180;

function rotate(px: number, py: number, deg: number): Point {
  if (!deg) return { x: px, y: py };
  const r = deg * DEG;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  return { x: px * cos - py * sin, y: px * sin + py * cos };
}

export function layerCenter(layer: Box): Point {
  return { x: layer.x + layer.width / 2, y: layer.y + layer.height / 2 };
}

/** Canvas point → the layer's unrotated frame (same units, same origin). */
export function toLayerSpace(layer: Box, x: number, y: number): Point {
  const c = layerCenter(layer);
  const p = rotate(x - c.x, y - c.y, -(layer.rotation || 0));
  return { x: p.x + c.x, y: p.y + c.y };
}

/** The layer's unrotated frame → canvas point. */
export function fromLayerSpace(layer: Box, x: number, y: number): Point {
  const c = layerCenter(layer);
  const p = rotate(x - c.x, y - c.y, layer.rotation || 0);
  return { x: p.x + c.x, y: p.y + c.y };
}

/** Axis-aligned bounding box of the (possibly rotated) layer. */
export function layerBounds(layer: Box): Rect {
  if (!layer.rotation) {
    return { x: layer.x, y: layer.y, width: layer.width, height: layer.height };
  }
  const corners = [
    fromLayerSpace(layer, layer.x, layer.y),
    fromLayerSpace(layer, layer.x + layer.width, layer.y),
    fromLayerSpace(layer, layer.x, layer.y + layer.height),
    fromLayerSpace(layer, layer.x + layer.width, layer.y + layer.height),
  ];
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return {
    x: minX,
    y: minY,
    width: Math.max(...xs) - minX,
    height: Math.max(...ys) - minY,
  };
}

export function pointInLayer(layer: Layer, x: number, y: number): boolean {
  if (!layer.visible) return false;
  const p = toLayerSpace(layer, x, y);
  if (layer.type === "ellipse") {
    const rx = layer.width / 2;
    const ry = layer.height / 2;
    if (rx <= 0 || ry <= 0) return false;
    const nx = (p.x - (layer.x + rx)) / rx;
    const ny = (p.y - (layer.y + ry)) / ry;
    return nx * nx + ny * ny <= 1;
  }
  if (layer.type === "polygon") {
    if (layer.width <= 0 || layer.height <= 0) return false;
    const u = (p.x - layer.x) / layer.width;
    const v = (p.y - layer.y) / layer.height;
    if (u < 0 || u > 1 || v < 0 || v > 1) return false;
    // Allow a few px of slack around thin shapes (slashes, pointers) by also
    // accepting points near an edge.
    if (pointInPolygon(layer.points, u, v)) return true;
    const strokePad = Math.max(4, layer.strokeWidth / 2);
    return distanceToPolygonEdge(layer.points, p.x - layer.x, p.y - layer.y, layer.width, layer.height) <= strokePad;
  }
  return (
    p.x >= layer.x &&
    p.x <= layer.x + layer.width &&
    p.y >= layer.y &&
    p.y <= layer.y + layer.height
  );
}

/** Even-odd point-in-polygon test. `points` and (x, y) share one coordinate space. */
export function pointInPolygon(points: readonly (readonly [number, number])[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Distance in px from (x, y) (box-local px) to the nearest polygon edge. */
function distanceToPolygonEdge(
  points: readonly (readonly [number, number])[],
  x: number,
  y: number,
  width: number,
  height: number,
): number {
  let best = Infinity;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const ax = points[j][0] * width;
    const ay = points[j][1] * height;
    const bx = points[i][0] * width;
    const by = points[i][1] * height;
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0;
    const d = Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
    if (d < best) best = d;
  }
  return best;
}

function isReference(layer: Layer): boolean {
  return layer.type === "image" && layer.role === "reference";
}

/**
 * Topmost visible, unlocked layer under the point.
 *
 * Reference overlays usually cover the whole canvas, so they are skipped:
 * content underneath stays clickable. A reference is only returned when it
 * is the currently selected layer and nothing else is under the point, so
 * it can still be dragged after picking it in the layer list.
 */
export function findTopLayerAt(
  layers: Layer[],
  x: number,
  y: number,
  options: { selectedId?: string | null } = {},
): Layer | null {
  for (let i = layers.length - 1; i >= 0; i -= 1) {
    const layer = layers[i];
    if (!layer.locked && !isReference(layer) && pointInLayer(layer, x, y)) {
      return layer;
    }
  }
  const selected = options.selectedId
    ? layers.find((l) => l.id === options.selectedId)
    : undefined;
  if (selected && isReference(selected) && !selected.locked && pointInLayer(selected, x, y)) {
    return selected;
  }
  return null;
}

export const HANDLE_SIZE = 10;

/**
 * Which handles are offered for a layer at a given handle size. Edge
 * handles are dropped when the layer is too thin for them, so a thin bar
 * can still be grabbed by its body.
 */
export function availableHandles(
  layer: Box,
  handleSize = HANDLE_SIZE,
): ResizeHandle[] {
  const handles: ResizeHandle[] = ["nw", "ne", "sw", "se"];
  if (layer.width >= handleSize * 3) handles.push("n", "s");
  if (layer.height >= handleSize * 3) handles.push("e", "w");
  return handles;
}

/** Handle centers in the layer's unrotated frame. */
export function handleAnchors(layer: Box): Record<ResizeHandle, Point> {
  const { x, y, width, height } = layer;
  const midX = x + width / 2;
  const midY = y + height / 2;
  return {
    nw: { x, y },
    ne: { x: x + width, y },
    sw: { x, y: y + height },
    se: { x: x + width, y: y + height },
    n: { x: midX, y },
    s: { x: midX, y: y + height },
    e: { x: x + width, y: midY },
    w: { x, y: midY },
  };
}

/** Handle squares in the layer's unrotated frame (render rotates them). */
export function getHandleRects(
  layer: Box,
  handleSize = HANDLE_SIZE,
): Partial<Record<ResizeHandle, Rect>> {
  const anchors = handleAnchors(layer);
  const s = handleSize;
  const out: Partial<Record<ResizeHandle, Rect>> = {};
  for (const name of availableHandles(layer, handleSize)) {
    const a = anchors[name];
    out[name] = { x: a.x - s / 2, y: a.y - s / 2, width: s, height: s };
  }
  return out;
}

/**
 * Handle under a canvas point. `handleSize` is the grab size in canvas
 * pixels (scale it by canvas-px-per-screen-px so it stays easy to hit).
 */
export function hitResizeHandle(
  layer: Layer,
  x: number,
  y: number,
  handleSize = HANDLE_SIZE,
): ResizeHandle | null {
  const p = toLayerSpace(layer, x, y);
  const rects = getHandleRects(layer, handleSize);
  // Corners first so they win where they overlap edge handles.
  const order: ResizeHandle[] = ["nw", "ne", "sw", "se", "n", "s", "e", "w"];
  for (const name of order) {
    const r = rects[name];
    if (
      r &&
      p.x >= r.x &&
      p.x <= r.x + r.width &&
      p.y >= r.y &&
      p.y <= r.y + r.height
    ) {
      return name;
    }
  }
  return null;
}

export type ResizeOptions = {
  /** Keep the original aspect ratio (corner handles only). */
  keepAspect?: boolean;
  /** Minimum width/height in canvas px. Default 8. */
  minSize?: number;
};

/**
 * New box for dragging `handle` by (dx, dy) canvas pixels from `layer`'s
 * original geometry. Works for rotated layers: the delta is applied in the
 * layer's own frame and the opposite edge/corner stays put on the canvas.
 */
export function applyResize(
  layer: Box,
  handle: ResizeHandle,
  dx: number,
  dy: number,
  options: ResizeOptions = {},
): Pick<Layer, "x" | "y" | "width" | "height"> {
  const min = options.minSize ?? 8;
  const d = rotate(dx, dy, -(layer.rotation || 0));

  let left = layer.x;
  let top = layer.y;
  let right = layer.x + layer.width;
  let bottom = layer.y + layer.height;
  const west = handle.includes("w");
  const east = handle.includes("e");
  const north = handle.includes("n");
  const south = handle.includes("s");

  if (west) left = Math.min(left + d.x, right - min);
  if (east) right = Math.max(right + d.x, left + min);
  if (north) top = Math.min(top + d.y, bottom - min);
  if (south) bottom = Math.max(bottom + d.y, top + min);

  let width = right - left;
  let height = bottom - top;

  const isCorner = (west || east) && (north || south);
  if (options.keepAspect && isCorner && layer.width > 0 && layer.height > 0) {
    const ratio = layer.width / layer.height;
    const scale = Math.max(width / layer.width, height / layer.height);
    width = Math.max(layer.width * scale, min, min * ratio);
    height = width / ratio;
    if (height < min) {
      height = min;
      width = height * ratio;
    }
    if (west) left = right - width;
    else right = left + width;
    if (north) top = bottom - height;
    else bottom = top + height;
  }

  // The new box in the original layer frame; map its center to the canvas.
  const localCenter = { x: (left + right) / 2, y: (top + bottom) / 2 };
  const worldCenter = fromLayerSpace(layer, localCenter.x, localCenter.y);
  return {
    x: worldCenter.x - width / 2,
    y: worldCenter.y - height / 2,
    width,
    height,
  };
}

/* ------------------------------------------------------------------ */
/* Snapping                                                            */
/* ------------------------------------------------------------------ */

export type SnapTargets = { xs: number[]; ys: number[] };
export type SnapGuides = { vertical: number[]; horizontal: number[] };
export type SnapResult = { dx: number; dy: number; guides: SnapGuides };

/** Canvas edges/center plus edges/centers of every other visible layer. */
export function getSnapTargets(
  doc: Document,
  excludeId: string | null,
): SnapTargets {
  const xs = [0, doc.width / 2, doc.width];
  const ys = [0, doc.height / 2, doc.height];
  for (const layer of doc.layers) {
    if (layer.id === excludeId || !layer.visible) continue;
    if (layer.type === "image" && layer.role === "reference") continue;
    const b = layerBounds(layer);
    xs.push(b.x, b.x + b.width / 2, b.x + b.width);
    ys.push(b.y, b.y + b.height / 2, b.y + b.height);
  }
  return { xs, ys };
}

function bestSnap(
  candidates: number[],
  targets: number[],
  threshold: number,
): { delta: number; lines: number[] } | null {
  let best: number | null = null;
  for (const c of candidates) {
    for (const t of targets) {
      const delta = t - c;
      if (Math.abs(delta) <= threshold && (best === null || Math.abs(delta) < Math.abs(best))) {
        best = delta;
      }
    }
  }
  if (best === null) return null;
  const delta = best;
  const lines = new Set<number>();
  for (const c of candidates) {
    for (const t of targets) {
      if (Math.abs(t - (c + delta)) < 0.5) lines.add(t);
    }
  }
  return { delta, lines: [...lines] };
}

/**
 * Snap a moving box (its axis-aligned bounds) to the targets. Returns the
 * extra offset to apply and the guide lines to draw.
 */
export function computeSnap(
  bounds: Rect,
  targets: SnapTargets,
  threshold: number,
): SnapResult {
  const xs = [bounds.x, bounds.x + bounds.width / 2, bounds.x + bounds.width];
  const ys = [bounds.y, bounds.y + bounds.height / 2, bounds.y + bounds.height];
  const sx = bestSnap(xs, targets.xs, threshold);
  const sy = bestSnap(ys, targets.ys, threshold);
  return {
    dx: sx?.delta ?? 0,
    dy: sy?.delta ?? 0,
    guides: { vertical: sx?.lines ?? [], horizontal: sy?.lines ?? [] },
  };
}

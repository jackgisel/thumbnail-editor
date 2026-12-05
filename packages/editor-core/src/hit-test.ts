import type { Layer, ResizeHandle } from "./types";

export function pointInLayer(
  layer: Layer,
  x: number,
  y: number,
): boolean {
  if (!layer.visible) return false;
  return (
    x >= layer.x &&
    x <= layer.x + layer.width &&
    y >= layer.y &&
    y <= layer.y + layer.height
  );
}

export function findTopLayerAt(
  layers: Layer[],
  x: number,
  y: number,
): Layer | null {
  for (let i = layers.length - 1; i >= 0; i -= 1) {
    const layer = layers[i];
    if (!layer.locked && pointInLayer(layer, x, y)) {
      return layer;
    }
  }
  return null;
}

const HANDLE_SIZE = 10;

export function getHandleRects(layer: Layer): Record<ResizeHandle, DOMRect> {
  const { x, y, width, height } = layer;
  const s = HANDLE_SIZE;
  const midX = x + width / 2;
  const midY = y + height / 2;
  return {
    nw: new DOMRect(x - s / 2, y - s / 2, s, s),
    ne: new DOMRect(x + width - s / 2, y - s / 2, s, s),
    sw: new DOMRect(x - s / 2, y + height - s / 2, s, s),
    se: new DOMRect(x + width - s / 2, y + height - s / 2, s, s),
    n: new DOMRect(midX - s / 2, y - s / 2, s, s),
    s: new DOMRect(midX - s / 2, y + height - s / 2, s, s),
    e: new DOMRect(x + width - s / 2, midY - s / 2, s, s),
    w: new DOMRect(x - s / 2, midY - s / 2, s, s),
  };
}

export function hitResizeHandle(
  layer: Layer,
  x: number,
  y: number,
): ResizeHandle | null {
  const handles = getHandleRects(layer);
  for (const [name, rect] of Object.entries(handles) as [
    ResizeHandle,
    DOMRect,
  ][]) {
    if (
      x >= rect.x &&
      x <= rect.x + rect.width &&
      y >= rect.y &&
      y <= rect.y + rect.height
    ) {
      return name;
    }
  }
  return null;
}

export function applyResize(
  layer: Layer,
  handle: ResizeHandle,
  dx: number,
  dy: number,
): Partial<Layer> {
  let { x, y, width, height } = layer;
  const min = 24;

  if (handle.includes("w")) {
    const nextWidth = Math.max(min, width - dx);
    x += width - nextWidth;
    width = nextWidth;
  }
  if (handle.includes("e")) {
    width = Math.max(min, width + dx);
  }
  if (handle.includes("n")) {
    const nextHeight = Math.max(min, height - dy);
    y += height - nextHeight;
    height = nextHeight;
  }
  if (handle.includes("s")) {
    height = Math.max(min, height + dy);
  }

  return { x, y, width, height };
}

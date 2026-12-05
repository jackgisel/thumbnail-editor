import { createId } from "./id";
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  DEFAULT_FONT_FAMILY,
  type Document,
  type ImageLayer,
  type Layer,
  type Rect,
  type ShapeLayer,
  type TextLayer,
} from "./types";

export { createId } from "./id";

export function createEmptyDocument(): Document {
  return {
    width: CANVAS_WIDTH,
    height: CANVAS_HEIGHT,
    background: "#0f172a",
    layers: [
      createTextLayer({
        name: "Headline",
        text: "Your thumbnail title",
        x: 80,
        y: 260,
        width: 720,
        height: 160,
        fontSize: 72,
        fontWeight: 700,
        fill: "#f8fafc",
      }),
      createRectLayer({
        name: "Accent bar",
        x: 80,
        y: 440,
        width: 180,
        height: 14,
        fill: "#f97316",
      }),
    ],
  };
}

/** A document with no layers, for callers that want a blank slate. */
export function createBlankDocument(background = "#0f172a"): Document {
  return { width: CANVAS_WIDTH, height: CANVAS_HEIGHT, background, layers: [] };
}

export function createTextLayer(
  overrides: Partial<TextLayer> & Pick<TextLayer, "text"> = {
    text: "New text",
  },
): TextLayer {
  return {
    ...overrides,
    id: overrides.id ?? createId("text"),
    type: "text",
    name: overrides.name ?? "Text",
    x: overrides.x ?? 120,
    y: overrides.y ?? 120,
    width: overrides.width ?? 480,
    height: overrides.height ?? 96,
    rotation: overrides.rotation ?? 0,
    opacity: overrides.opacity ?? 1,
    visible: overrides.visible ?? true,
    locked: overrides.locked ?? false,
    text: overrides.text,
    fontSize: overrides.fontSize ?? 48,
    fontFamily: overrides.fontFamily ?? DEFAULT_FONT_FAMILY,
    fontWeight: overrides.fontWeight ?? 600,
    fill: overrides.fill ?? "#ffffff",
    align: overrides.align ?? "left",
  };
}

export function createRectLayer(
  overrides: Partial<ShapeLayer> = {},
): ShapeLayer {
  return {
    ...overrides,
    id: overrides.id ?? createId("rect"),
    type: "rect",
    name: overrides.name ?? "Rectangle",
    x: overrides.x ?? 160,
    y: overrides.y ?? 160,
    width: overrides.width ?? 240,
    height: overrides.height ?? 160,
    rotation: overrides.rotation ?? 0,
    opacity: overrides.opacity ?? 1,
    visible: overrides.visible ?? true,
    locked: overrides.locked ?? false,
    fill: overrides.fill ?? "#38bdf8",
    stroke: overrides.stroke ?? "transparent",
    strokeWidth: overrides.strokeWidth ?? 0,
  };
}

export function createEllipseLayer(
  overrides: Partial<ShapeLayer> = {},
): ShapeLayer {
  return {
    ...overrides,
    id: overrides.id ?? createId("ellipse"),
    type: "ellipse",
    name: overrides.name ?? "Ellipse",
    x: overrides.x ?? 200,
    y: overrides.y ?? 180,
    width: overrides.width ?? 220,
    height: overrides.height ?? 220,
    rotation: overrides.rotation ?? 0,
    opacity: overrides.opacity ?? 1,
    visible: overrides.visible ?? true,
    locked: overrides.locked ?? false,
    fill: overrides.fill ?? "#fb7185",
    stroke: overrides.stroke ?? "transparent",
    strokeWidth: overrides.strokeWidth ?? 0,
  };
}

export function createImageLayer(
  src: string,
  overrides: Partial<ImageLayer> = {},
): ImageLayer {
  return {
    ...overrides,
    id: overrides.id ?? createId("image"),
    type: "image",
    name: overrides.name ?? "Image",
    x: overrides.x ?? 0,
    y: overrides.y ?? 0,
    width: overrides.width ?? CANVAS_WIDTH,
    height: overrides.height ?? CANVAS_HEIGHT,
    rotation: overrides.rotation ?? 0,
    opacity: overrides.opacity ?? 1,
    visible: overrides.visible ?? true,
    locked: overrides.locked ?? false,
    src,
  };
}

/**
 * Box for an image of the given natural size placed inside `bounds`.
 * "contain" shows the whole image (letterboxed), "cover" fills the bounds
 * (overflowing them). Both keep the aspect ratio and center the result.
 */
export function fitRect(
  naturalWidth: number,
  naturalHeight: number,
  bounds: Rect,
  mode: "contain" | "cover" = "contain",
): Rect {
  if (!(naturalWidth > 0) || !(naturalHeight > 0)) return { ...bounds };
  const sx = bounds.width / naturalWidth;
  const sy = bounds.height / naturalHeight;
  const scale = mode === "contain" ? Math.min(sx, sy) : Math.max(sx, sy);
  const width = naturalWidth * scale;
  const height = naturalHeight * scale;
  return {
    x: bounds.x + (bounds.width - width) / 2,
    y: bounds.y + (bounds.height - height) / 2,
    width,
    height,
  };
}

export function updateLayer(
  doc: Document,
  layerId: string,
  patch: Partial<Layer>,
): Document {
  return {
    ...doc,
    layers: doc.layers.map((layer) =>
      layer.id === layerId ? ({ ...layer, ...patch } as Layer) : layer,
    ),
  };
}

export function addLayer(doc: Document, layer: Layer, atBottom = false): Document {
  return {
    ...doc,
    layers: atBottom ? [layer, ...doc.layers] : [...doc.layers, layer],
  };
}

export function removeLayer(doc: Document, layerId: string): Document {
  return {
    ...doc,
    layers: doc.layers.filter((layer) => layer.id !== layerId),
  };
}

/** "up" = one step toward the top of the stack (drawn later). */
export function reorderLayer(
  doc: Document,
  layerId: string,
  direction: "up" | "down",
): Document {
  const index = doc.layers.findIndex((layer) => layer.id === layerId);
  if (index < 0) return doc;
  const target = direction === "up" ? index + 1 : index - 1;
  return moveLayerTo(doc, layerId, target);
}

/** Move a layer to an absolute index in the bottom→top array. */
export function moveLayerTo(
  doc: Document,
  layerId: string,
  index: number,
): Document {
  const from = doc.layers.findIndex((layer) => layer.id === layerId);
  if (from < 0) return doc;
  const to = Math.max(0, Math.min(doc.layers.length - 1, index));
  if (to === from) return doc;
  const layers = [...doc.layers];
  const [item] = layers.splice(from, 1);
  layers.splice(to, 0, item);
  return { ...doc, layers };
}

/**
 * Copy a layer (new id, " copy" name, offset by `offset` px) and insert it
 * directly above the original. Returns the new doc and the copy's id.
 */
export function duplicateLayer(
  doc: Document,
  layerId: string,
  offset = 20,
): { document: Document; id: string | null } {
  const index = doc.layers.findIndex((layer) => layer.id === layerId);
  if (index < 0) return { document: doc, id: null };
  const source = doc.layers[index];
  const copy = structuredClone(source) as Layer;
  copy.id = createId(source.type);
  copy.name = `${source.name} copy`;
  copy.x = source.x + offset;
  copy.y = source.y + offset;
  copy.locked = false;
  const layers = [...doc.layers];
  layers.splice(index + 1, 0, copy);
  return { document: { ...doc, layers }, id: copy.id };
}

export function cloneDocument(doc: Document): Document {
  return structuredClone(doc);
}

/** Shallow-ish structural equality for layers (used to skip no-op commits). */
export function layersEqual(a: Layer, b: Layer): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  type Document,
  type ImageLayer,
  type Layer,
  type ShapeLayer,
  type TextLayer,
} from "./types";

export function createId(prefix = "layer"): string {
  return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
}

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

export function createTextLayer(
  overrides: Partial<TextLayer> & Pick<TextLayer, "text"> = {
    text: "New text",
  },
): TextLayer {
  return {
    id: createId("text"),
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
    fontFamily: overrides.fontFamily ?? "DM Sans",
    fontWeight: overrides.fontWeight ?? 600,
    fill: overrides.fill ?? "#ffffff",
    align: overrides.align ?? "left",
  };
}

export function createRectLayer(
  overrides: Partial<ShapeLayer> = {},
): ShapeLayer {
  return {
    id: createId("rect"),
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
    id: createId("ellipse"),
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
    id: createId("image"),
    type: "image",
    name: overrides.name ?? "Background image",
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

export function reorderLayer(
  doc: Document,
  layerId: string,
  direction: "up" | "down",
): Document {
  const index = doc.layers.findIndex((layer) => layer.id === layerId);
  if (index < 0) return doc;
  const target = direction === "up" ? index + 1 : index - 1;
  if (target < 0 || target >= doc.layers.length) return doc;
  const layers = [...doc.layers];
  const [item] = layers.splice(index, 1);
  layers.splice(target, 0, item);
  return { ...doc, layers };
}

export function cloneDocument(doc: Document): Document {
  return structuredClone(doc);
}

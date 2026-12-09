import { createId } from "./id";
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  DEFAULT_FONT_FAMILY,
  type Document,
  type ImageLayer,
  type Layer,
  type PolygonLayer,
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

/**
 * Ready-made polygon shapes. Points are [x, y] fractions of the layer box.
 * - "triangle-down": pointer under a label ("look here").
 * - "triangle-up" / "triangle-right": pointers in other directions.
 * - "arrow-right": block arrow.
 * - "slash": a thin diagonal band, for a white divider between split panels.
 * - "diagonal-panel": a panel with a slanted right edge (left half of a split).
 * - "starburst": 12-point burst for "NEW" / "FREE" badges.
 * - "chevron-right": a bold chevron.
 */
export const POLYGON_PRESETS = {
  "triangle-down": [
    [0, 0],
    [1, 0],
    [0.5, 1],
  ],
  "triangle-up": [
    [0.5, 0],
    [1, 1],
    [0, 1],
  ],
  "triangle-right": [
    [0, 0],
    [1, 0.5],
    [0, 1],
  ],
  "arrow-right": [
    [0, 0.3],
    [0.6, 0.3],
    [0.6, 0],
    [1, 0.5],
    [0.6, 1],
    [0.6, 0.7],
    [0, 0.7],
  ],
  slash: [
    [0.7, 0],
    [1, 0],
    [0.3, 1],
    [0, 1],
  ],
  "diagonal-panel": [
    [0, 0],
    [1, 0],
    [0.75, 1],
    [0, 1],
  ],
  starburst: starPoints(12, 0.5, 0.36),
  "chevron-right": [
    [0, 0],
    [0.45, 0],
    [1, 0.5],
    [0.45, 1],
    [0, 1],
    [0.55, 0.5],
  ],
} satisfies Record<string, [number, number][]>;

export type PolygonPreset = keyof typeof POLYGON_PRESETS;

export const POLYGON_PRESET_LABELS: Record<PolygonPreset, string> = {
  "triangle-down": "Pointer (down)",
  "triangle-up": "Triangle (up)",
  "triangle-right": "Triangle (right)",
  "arrow-right": "Arrow",
  slash: "Diagonal slash",
  "diagonal-panel": "Slanted panel",
  starburst: "Starburst",
  "chevron-right": "Chevron",
};

/** Default box (width, height) for each preset, at 1280×720 scale. */
const PRESET_BOX: Record<PolygonPreset, [number, number]> = {
  "triangle-down": [120, 90],
  "triangle-up": [120, 90],
  "triangle-right": [90, 120],
  "arrow-right": [260, 140],
  slash: [260, 720],
  "diagonal-panel": [700, 720],
  starburst: [220, 220],
  "chevron-right": [140, 180],
};

function starPoints(spikes: number, outer: number, inner: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < spikes * 2; i += 1) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (Math.PI * i) / spikes - Math.PI / 2;
    out.push([round4(0.5 + r * Math.cos(a)), round4(0.5 + r * Math.sin(a))]);
  }
  return out;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

/** Points of a preset (a fresh copy, safe to mutate). */
export function polygonPresetPoints(preset: PolygonPreset): [number, number][] {
  return POLYGON_PRESETS[preset].map(([x, y]) => [x, y] as [number, number]);
}

export function createPolygon(overrides: Partial<PolygonLayer> = {}): PolygonLayer {
  return {
    ...overrides,
    id: overrides.id ?? createId("polygon"),
    type: "polygon",
    name: overrides.name ?? "Polygon",
    x: overrides.x ?? 200,
    y: overrides.y ?? 160,
    width: overrides.width ?? 240,
    height: overrides.height ?? 200,
    rotation: overrides.rotation ?? 0,
    opacity: overrides.opacity ?? 1,
    visible: overrides.visible ?? true,
    locked: overrides.locked ?? false,
    points: overrides.points ?? polygonPresetPoints("triangle-down"),
    fill: overrides.fill ?? "#facc15",
    stroke: overrides.stroke ?? "transparent",
    strokeWidth: overrides.strokeWidth ?? 0,
  };
}

/** A polygon layer from a preset, with a sensible default box and color. */
export function createPolygonPreset(
  preset: PolygonPreset,
  overrides: Partial<PolygonLayer> = {},
): PolygonLayer {
  const [width, height] = PRESET_BOX[preset];
  const fill =
    preset === "slash" ? "#ffffff" : preset === "diagonal-panel" ? "#dc2626" : preset === "starburst" ? "#facc15" : "#ef4444";
  return createPolygon({
    name: POLYGON_PRESET_LABELS[preset],
    width,
    height,
    x: preset === "slash" || preset === "diagonal-panel" ? 0 : 200,
    y: preset === "slash" || preset === "diagonal-panel" ? 0 : 160,
    fill,
    ...overrides,
    points: overrides.points ?? polygonPresetPoints(preset),
  });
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

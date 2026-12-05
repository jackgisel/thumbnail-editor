import { createId } from "./id";
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  DEFAULT_FONT_FAMILY,
  FONT_FAMILIES,
  LIMITS,
  type Document,
  type ImageCrop,
  type ImageFilter,
  type ImageLayer,
  type Layer,
  type ShapeLayer,
  type TextBackground,
  type TextLayer,
  type TextShadow,
} from "./types";

export const MAX_LAYERS = 500;

export type ValidateResult =
  | { ok: true; document: Document; warnings: string[] }
  | { ok: false; errors: string[] };

type Obj = Record<string, unknown>;
type Limit = { min: number; max: number };

const LAYER_TYPES = ["image", "text", "rect", "ellipse"] as const;
const BASE_KEYS = [
  "id",
  "type",
  "name",
  "x",
  "y",
  "width",
  "height",
  "rotation",
  "opacity",
  "visible",
  "locked",
];
const KEYS: Record<Layer["type"], string[]> = {
  image: [...BASE_KEYS, "src", "fit", "crop", "filter", "role"],
  text: [
    ...BASE_KEYS,
    "text",
    "fontSize",
    "fontFamily",
    "fontWeight",
    "fill",
    "align",
    "lineHeight",
    "stroke",
    "strokeWidth",
    "shadow",
    "background",
  ],
  rect: [...BASE_KEYS, "fill", "stroke", "strokeWidth", "radius"],
  ellipse: [...BASE_KEYS, "fill", "stroke", "strokeWidth"],
};

const DEFAULT_SIZE: Record<Layer["type"], [number, number]> = {
  image: [CANVAS_WIDTH, CANVAS_HEIGHT],
  text: [480, 96],
  rect: [240, 160],
  ellipse: [220, 220],
};

function isObj(value: unknown): value is Obj {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

class Reader {
  errors: string[] = [];
  warnings: string[] = [];

  num(o: Obj, key: string, path: string, fallback: number, limit?: Limit): number {
    const v = o[key];
    if (v === undefined || v === null) return fallback;
    if (typeof v !== "number" || !Number.isFinite(v)) {
      this.errors.push(`${path}.${key} must be a finite number (got ${JSON.stringify(v)})`);
      return fallback;
    }
    if (limit && (v < limit.min || v > limit.max)) {
      const clamped = Math.min(limit.max, Math.max(limit.min, v));
      this.warnings.push(`${path}.${key} ${v} clamped to ${clamped}`);
      return clamped;
    }
    return v;
  }

  str(o: Obj, key: string, path: string, fallback: string): string {
    const v = o[key];
    if (v === undefined || v === null) return fallback;
    if (typeof v !== "string") {
      this.errors.push(`${path}.${key} must be a string (got ${JSON.stringify(v)})`);
      return fallback;
    }
    return v;
  }

  color(o: Obj, key: string, path: string, fallback: string): string {
    const v = this.str(o, key, path, fallback);
    if (v.trim() === "") return fallback;
    return v;
  }

  bool(o: Obj, key: string, path: string, fallback: boolean): boolean {
    const v = o[key];
    if (v === undefined || v === null) return fallback;
    if (typeof v !== "boolean") {
      this.errors.push(`${path}.${key} must be true or false (got ${JSON.stringify(v)})`);
      return fallback;
    }
    return v;
  }

  oneOf<T extends string>(
    o: Obj,
    key: string,
    path: string,
    options: readonly T[],
    fallback: T,
  ): T {
    const v = o[key];
    if (v === undefined || v === null) return fallback;
    if (typeof v !== "string" || !options.includes(v as T)) {
      this.errors.push(
        `${path}.${key} must be one of ${options.map((x) => `"${x}"`).join(", ")} (got ${JSON.stringify(v)})`,
      );
      return fallback;
    }
    return v as T;
  }

  /** Optional nested object: undefined/null → undefined, non-object → error. */
  sub(o: Obj, key: string, path: string): Obj | undefined {
    const v = o[key];
    if (v === undefined || v === null) return undefined;
    if (!isObj(v)) {
      this.errors.push(`${path}.${key} must be an object (got ${JSON.stringify(v)})`);
      return undefined;
    }
    return v;
  }

  unknownKeys(o: Obj, allowed: string[], path: string): void {
    for (const key of Object.keys(o)) {
      if (!allowed.includes(key)) this.warnings.push(`${path}.${key} is not a known field and was ignored`);
    }
  }
}

function readLayer(r: Reader, raw: unknown, path: string, usedIds: Set<string>): Layer | null {
  if (!isObj(raw)) {
    r.errors.push(`${path} must be an object`);
    return null;
  }
  const type = raw.type;
  if (typeof type !== "string" || !(LAYER_TYPES as readonly string[]).includes(type)) {
    r.errors.push(
      `${path}.type must be one of ${LAYER_TYPES.map((t) => `"${t}"`).join(", ")} (got ${JSON.stringify(type)})`,
    );
    return null;
  }
  const t = type as Layer["type"];
  r.unknownKeys(raw, KEYS[t], path);

  let id = r.str(raw, "id", path, "");
  if (!id || usedIds.has(id)) {
    if (id) r.warnings.push(`${path}.id "${id}" is a duplicate; a new id was assigned`);
    id = createId(t);
  }
  usedIds.add(id);

  const [dw, dh] = DEFAULT_SIZE[t];
  const base = {
    id,
    name: r.str(raw, "name", path, t === "text" ? "Text" : t[0].toUpperCase() + t.slice(1)),
    x: r.num(raw, "x", path, 0),
    y: r.num(raw, "y", path, 0),
    width: r.num(raw, "width", path, dw, LIMITS.size),
    height: r.num(raw, "height", path, dh, LIMITS.size),
    rotation: r.num(raw, "rotation", path, 0),
    opacity: r.num(raw, "opacity", path, 1, LIMITS.opacity),
    visible: r.bool(raw, "visible", path, true),
    locked: r.bool(raw, "locked", path, false),
  };
  // Keep rotation in (-180, 180] so the panel shows sane numbers.
  base.rotation = normalizeAngle(base.rotation);

  switch (t) {
    case "image": {
      const src = r.str(raw, "src", path, "");
      if (!src) {
        r.errors.push(`${path}.src is required for image layers (an image URL)`);
        return null;
      }
      const layer: ImageLayer = { ...base, type: "image", src };
      if (raw.fit !== undefined && raw.fit !== null) {
        layer.fit = r.oneOf(raw, "fit", path, ["cover", "contain", "stretch"] as const, "stretch");
      }
      const crop = r.sub(raw, "crop", path);
      if (crop) layer.crop = readCrop(r, crop, `${path}.crop`);
      const filter = r.sub(raw, "filter", path);
      if (filter) layer.filter = readFilter(r, filter, `${path}.filter`);
      if (raw.role !== undefined && raw.role !== null) {
        if (raw.role === "reference") layer.role = "reference";
        else r.errors.push(`${path}.role must be "reference" or omitted (got ${JSON.stringify(raw.role)})`);
      }
      return layer;
    }
    case "text": {
      if (raw.text === undefined || raw.text === null) {
        r.errors.push(`${path}.text is required for text layers`);
      }
      let fontFamily = r.str(raw, "fontFamily", path, DEFAULT_FONT_FAMILY);
      if (!(FONT_FAMILIES as readonly string[]).includes(fontFamily)) {
        r.warnings.push(
          `${path}.fontFamily "${fontFamily}" is not available; using "${DEFAULT_FONT_FAMILY}" (available: ${FONT_FAMILIES.join(", ")})`,
        );
        fontFamily = DEFAULT_FONT_FAMILY;
      }
      const layer: TextLayer = {
        ...base,
        type: "text",
        text: r.str(raw, "text", path, ""),
        fontSize: r.num(raw, "fontSize", path, 48, LIMITS.fontSize),
        fontFamily,
        fontWeight: Math.round(r.num(raw, "fontWeight", path, 600, LIMITS.fontWeight)),
        fill: r.color(raw, "fill", path, "#ffffff"),
        align: r.oneOf(raw, "align", path, ["left", "center", "right"] as const, "left"),
      };
      if (raw.lineHeight !== undefined && raw.lineHeight !== null) {
        layer.lineHeight = r.num(raw, "lineHeight", path, 1.2, LIMITS.lineHeight);
      }
      if (raw.stroke !== undefined && raw.stroke !== null) {
        layer.stroke = r.color(raw, "stroke", path, "#000000");
      }
      if (raw.strokeWidth !== undefined && raw.strokeWidth !== null) {
        layer.strokeWidth = r.num(raw, "strokeWidth", path, 0, LIMITS.strokeWidth);
      }
      const shadow = r.sub(raw, "shadow", path);
      if (shadow) layer.shadow = readShadow(r, shadow, `${path}.shadow`);
      const bg = r.sub(raw, "background", path);
      if (bg) layer.background = readBackground(r, bg, `${path}.background`);
      return layer;
    }
    case "rect":
    case "ellipse": {
      const layer: ShapeLayer = {
        ...base,
        type: t,
        fill: r.color(raw, "fill", path, t === "rect" ? "#38bdf8" : "#fb7185"),
        stroke: r.color(raw, "stroke", path, "transparent"),
        strokeWidth: r.num(raw, "strokeWidth", path, 0, LIMITS.strokeWidth),
      };
      if (t === "rect" && raw.radius !== undefined && raw.radius !== null) {
        layer.radius = r.num(raw, "radius", path, 0, LIMITS.radius);
      }
      return layer;
    }
  }
}

function readCrop(r: Reader, o: Obj, path: string): ImageCrop {
  r.unknownKeys(o, ["x", "y", "width", "height"], path);
  const unit = { min: 0, max: 1 };
  const x = r.num(o, "x", path, 0, unit);
  const y = r.num(o, "y", path, 0, unit);
  const width = Math.max(0.001, Math.min(1 - x, r.num(o, "width", path, 1 - x, unit)));
  const height = Math.max(0.001, Math.min(1 - y, r.num(o, "height", path, 1 - y, unit)));
  return { x, y, width, height };
}

function readFilter(r: Reader, o: Obj, path: string): ImageFilter {
  r.unknownKeys(o, ["brightness", "contrast", "saturation"], path);
  const out: ImageFilter = {};
  for (const key of ["brightness", "contrast", "saturation"] as const) {
    if (o[key] !== undefined && o[key] !== null) out[key] = r.num(o, key, path, 1, LIMITS.filter);
  }
  return out;
}

function readShadow(r: Reader, o: Obj, path: string): TextShadow {
  r.unknownKeys(o, ["color", "blur", "offsetX", "offsetY"], path);
  return {
    color: r.color(o, "color", path, "rgba(0,0,0,0.6)"),
    blur: r.num(o, "blur", path, 12, LIMITS.shadowBlur),
    offsetX: r.num(o, "offsetX", path, 0),
    offsetY: r.num(o, "offsetY", path, 4),
  };
}

function readBackground(r: Reader, o: Obj, path: string): TextBackground {
  r.unknownKeys(o, ["fill", "padding", "radius"], path);
  return {
    fill: r.color(o, "fill", path, "#000000"),
    padding: r.num(o, "padding", path, 16, LIMITS.padding),
    radius: r.num(o, "radius", path, 12, LIMITS.radius),
  };
}

export function normalizeAngle(deg: number): number {
  let a = deg % 360;
  if (a > 180) a -= 360;
  if (a <= -180) a += 360;
  return a === 0 ? 0 : a; // drop -0
}

function read(input: unknown): { document: Document | null; errors: string[]; warnings: string[]; dropped: number } {
  const r = new Reader();
  let raw = input;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return { document: null, errors: ["document is not valid JSON"], warnings: [], dropped: 0 };
    }
  }
  if (!isObj(raw)) {
    return { document: null, errors: ["document must be a JSON object"], warnings: [], dropped: 0 };
  }
  r.unknownKeys(raw, ["width", "height", "background", "layers"], "document");
  const width = r.num(raw, "width", "document", CANVAS_WIDTH, LIMITS.size);
  const height = r.num(raw, "height", "document", CANVAS_HEIGHT, LIMITS.size);
  const background = r.color(raw, "background", "document", "#0f172a");

  const layers: Layer[] = [];
  let dropped = 0;
  const rawLayers = raw.layers;
  if (rawLayers !== undefined && rawLayers !== null && !Array.isArray(rawLayers)) {
    r.errors.push("document.layers must be an array (bottom → top)");
  } else if (Array.isArray(rawLayers)) {
    if (rawLayers.length > MAX_LAYERS) {
      r.errors.push(`document.layers has ${rawLayers.length} layers; the maximum is ${MAX_LAYERS}`);
    }
    const usedIds = new Set<string>();
    rawLayers.slice(0, MAX_LAYERS).forEach((item, i) => {
      // Strict mode fails on any error; lenient mode keeps every layer it
      // could repair (bad fields fall back to defaults).
      const layer = readLayer(r, item, `layers[${i}]`, usedIds);
      if (layer) layers.push(layer);
      else dropped += 1;
    });
  }

  return {
    document: { width, height, background, layers },
    errors: r.errors,
    warnings: r.warnings,
    dropped,
  };
}

/**
 * Strictly check an untrusted (e.g. AI-written) document. Missing optional
 * fields get defaults, out-of-range numbers are clamped (reported as
 * warnings), unknown fields are dropped. Wrong types, unknown layer types and
 * missing required fields (image `src`, text `text`) are errors.
 * Accepts an object or a JSON string.
 */
export function validateDocument(input: unknown): ValidateResult {
  const { document, errors, warnings } = read(input);
  if (!document || errors.length > 0) return { ok: false, errors };
  return { ok: true, document, warnings };
}

/**
 * Lenient version for loading stored documents: never throws, fills
 * defaults, drops layers it cannot repair, and falls back to an empty
 * 1280×720 document when the input is unusable.
 */
export function normalizeDocument(input: unknown): Document {
  const { document } = read(input);
  return (
    document ?? {
      width: CANVAS_WIDTH,
      height: CANVAS_HEIGHT,
      background: "#0f172a",
      layers: [],
    }
  );
}

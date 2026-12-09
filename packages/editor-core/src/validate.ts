import { createId } from "./id";
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  DEFAULT_FONT_FAMILY,
  FONT_FAMILIES,
  BLEND_MODES,
  LIMITS,
  type Document,
  type Gradient,
  type GradientStop,
  type ImageMask,
  type ImageTint,
  type Outline,
  type PolygonLayer,
  type Shadow,
  type TextHighlight,
  type ImageCrop,
  type ImageFilter,
  type ImageLayer,
  type Layer,
  type ShapeLayer,
  type TextBackground,
  type TextLayer,
} from "./types";

export const MAX_LAYERS = 500;

export type ValidateResult =
  | { ok: true; document: Document; warnings: string[] }
  | { ok: false; errors: string[] };

type Obj = Record<string, unknown>;
type Limit = { min: number; max: number };

const LAYER_TYPES = ["image", "text", "rect", "ellipse", "polygon"] as const;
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
  "blendMode",
];
const KEYS: Record<Layer["type"], string[]> = {
  image: [
    ...BASE_KEYS,
    "src",
    "fit",
    "crop",
    "filter",
    "role",
    "flipX",
    "tint",
    "vignette",
    "mask",
    "outline",
    "shadow",
    "photoId",
  ],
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
    "letterSpacing",
    "highlights",
    "autoFit",
  ],
  rect: [...BASE_KEYS, "fill", "stroke", "strokeWidth", "radius", "gradient", "shadow"],
  ellipse: [...BASE_KEYS, "fill", "stroke", "strokeWidth", "gradient", "shadow"],
  polygon: [...BASE_KEYS, "points", "fill", "stroke", "strokeWidth", "gradient", "shadow"],
};

const DEFAULT_SIZE: Record<Layer["type"], [number, number]> = {
  image: [CANVAS_WIDTH, CANVAS_HEIGHT],
  text: [480, 96],
  rect: [240, 160],
  ellipse: [220, 220],
  polygon: [240, 200],
};

const MAX_POINTS = 256;
const MAX_HIGHLIGHTS = 50;
const MAX_STOPS = 16;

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
  if (has(raw, "blendMode")) {
    (base as { blendMode?: Layer["blendMode"] }).blendMode = r.oneOf(raw, "blendMode", path, BLEND_MODES, "normal");
  }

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
      if (has(raw, "flipX")) layer.flipX = r.bool(raw, "flipX", path, false);
      const tint = r.sub(raw, "tint", path);
      if (tint) layer.tint = readTint(r, tint, `${path}.tint`);
      if (has(raw, "vignette")) layer.vignette = r.num(raw, "vignette", path, 0, LIMITS.unit);
      const mask = r.sub(raw, "mask", path);
      if (mask) layer.mask = readMask(r, mask, `${path}.mask`);
      const outline = r.sub(raw, "outline", path);
      if (outline) layer.outline = readOutline(r, outline, `${path}.outline`, LIMITS.outline);
      const shadow = r.sub(raw, "shadow", path);
      if (shadow) layer.shadow = readShadow(r, shadow, `${path}.shadow`);
      if (has(raw, "photoId")) layer.photoId = r.str(raw, "photoId", path, "");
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
      if (has(raw, "letterSpacing")) {
        layer.letterSpacing = r.num(raw, "letterSpacing", path, 0, LIMITS.letterSpacing);
      }
      if (has(raw, "highlights")) {
        const highlights = readHighlights(r, raw.highlights, `${path}.highlights`);
        if (highlights) layer.highlights = highlights;
      }
      if (has(raw, "autoFit")) layer.autoFit = r.bool(raw, "autoFit", path, false);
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
      const gradient = r.sub(raw, "gradient", path);
      if (gradient) layer.gradient = readGradient(r, gradient, `${path}.gradient`);
      const shadow = r.sub(raw, "shadow", path);
      if (shadow) layer.shadow = readShadow(r, shadow, `${path}.shadow`);
      return layer;
    }
    case "polygon": {
      const points = readPoints(r, raw.points, `${path}.points`, true);
      if (!points) return null;
      const layer: PolygonLayer = {
        ...base,
        type: "polygon",
        points,
        fill: r.color(raw, "fill", path, "#facc15"),
        stroke: r.color(raw, "stroke", path, "transparent"),
        strokeWidth: r.num(raw, "strokeWidth", path, 0, LIMITS.strokeWidth),
      };
      const gradient = r.sub(raw, "gradient", path);
      if (gradient) layer.gradient = readGradient(r, gradient, `${path}.gradient`);
      const shadow = r.sub(raw, "shadow", path);
      if (shadow) layer.shadow = readShadow(r, shadow, `${path}.shadow`);
      return layer;
    }
  }
}

function has(o: Obj, key: string): boolean {
  return o[key] !== undefined && o[key] !== null;
}

/** [x, y] pairs as fractions of the box, clamped to 0–1. At least 3. */
function readPoints(
  r: Reader,
  v: unknown,
  path: string,
  required: boolean,
): [number, number][] | undefined {
  if (v === undefined || v === null) {
    if (required) r.errors.push(`${path} is required: at least 3 [x, y] pairs, fractions 0–1 of the box`);
    return undefined;
  }
  if (!Array.isArray(v)) {
    r.errors.push(`${path} must be an array of [x, y] pairs (got ${JSON.stringify(v)})`);
    return undefined;
  }
  if (v.length > MAX_POINTS) r.errors.push(`${path} has ${v.length} points; the maximum is ${MAX_POINTS}`);
  const out: [number, number][] = [];
  let bad = false;
  v.slice(0, MAX_POINTS).forEach((p, i) => {
    if (
      !Array.isArray(p) ||
      p.length !== 2 ||
      typeof p[0] !== "number" ||
      typeof p[1] !== "number" ||
      !Number.isFinite(p[0]) ||
      !Number.isFinite(p[1])
    ) {
      bad = true;
      r.errors.push(`${path}[${i}] must be a pair of finite numbers [x, y] (got ${JSON.stringify(p)})`);
      return;
    }
    const cx = Math.min(1, Math.max(0, p[0]));
    const cy = Math.min(1, Math.max(0, p[1]));
    if (cx !== p[0] || cy !== p[1]) {
      r.warnings.push(`${path}[${i}] ${JSON.stringify(p)} clamped to [${cx}, ${cy}] (points are fractions 0–1 of the box)`);
    }
    out.push([cx, cy]);
  });
  if (bad) return undefined;
  if (out.length < 3) {
    r.errors.push(`${path} needs at least 3 points (got ${out.length})`);
    return undefined;
  }
  return out;
}

function readTint(r: Reader, o: Obj, path: string): ImageTint {
  r.unknownKeys(o, ["mode", "color", "shadowColor", "amount"], path);
  const tint: ImageTint = {
    mode: r.oneOf(o, "mode", path, ["tint", "duotone"] as const, "tint"),
    color: r.color(o, "color", path, "#ef4444"),
    amount: r.num(o, "amount", path, 1, LIMITS.unit),
  };
  if (has(o, "shadowColor")) tint.shadowColor = r.color(o, "shadowColor", path, "#000000");
  return tint;
}

function readOutline(r: Reader, o: Obj, path: string, limit: Limit): Outline {
  r.unknownKeys(o, ["color", "width"], path);
  return {
    color: r.color(o, "color", path, "#ffffff"),
    width: r.num(o, "width", path, 12, limit),
  };
}

function readMask(r: Reader, o: Obj, path: string): ImageMask {
  r.unknownKeys(o, ["shape", "radius", "points", "feather", "stroke"], path);
  const mask: ImageMask = {
    shape: r.oneOf(o, "shape", path, ["ellipse", "rect", "polygon"] as const, "ellipse"),
  };
  if (has(o, "radius")) mask.radius = r.num(o, "radius", path, 0, LIMITS.radius);
  if (has(o, "points")) {
    const points = readPoints(r, o.points, `${path}.points`, false);
    if (points) mask.points = points;
  } else if (mask.shape === "polygon") {
    r.errors.push(`${path}.points is required when shape is "polygon"`);
  }
  if (has(o, "feather")) mask.feather = r.num(o, "feather", path, 0, LIMITS.feather);
  const stroke = r.sub(o, "stroke", path);
  if (stroke) mask.stroke = readOutline(r, stroke, `${path}.stroke`, LIMITS.strokeWidth);
  return mask;
}

function readHighlights(r: Reader, v: unknown, path: string): TextHighlight[] | undefined {
  if (!Array.isArray(v)) {
    r.errors.push(`${path} must be an array of { text, fill, stroke? } (got ${JSON.stringify(v)})`);
    return undefined;
  }
  if (v.length > MAX_HIGHLIGHTS) r.errors.push(`${path} has ${v.length} entries; the maximum is ${MAX_HIGHLIGHTS}`);
  const out: TextHighlight[] = [];
  v.slice(0, MAX_HIGHLIGHTS).forEach((item, i) => {
    const p = `${path}[${i}]`;
    if (!isObj(item)) {
      r.errors.push(`${p} must be an object { text, fill, stroke? }`);
      return;
    }
    r.unknownKeys(item, ["text", "fill", "stroke"], p);
    if (!has(item, "text")) {
      r.errors.push(`${p}.text is required (the word or phrase to recolor)`);
      return;
    }
    const text = r.str(item, "text", p, "");
    if (!text.trim()) {
      // A row the user has not typed into yet: drop it quietly so saves never fail.
      r.warnings.push(`${p}.text is empty; the highlight was ignored`);
      return;
    }
    const h: TextHighlight = { text, fill: r.color(item, "fill", p, "#facc15") };
    if (has(item, "stroke")) h.stroke = r.color(item, "stroke", p, "#000000");
    out.push(h);
  });
  return out;
}

function readGradient(r: Reader, o: Obj, path: string): Gradient {
  r.unknownKeys(o, ["type", "angle", "stops"], path);
  const g: Gradient = {
    type: r.oneOf(o, "type", path, ["linear", "radial"] as const, "linear"),
    stops: [],
  };
  if (has(o, "angle")) g.angle = r.num(o, "angle", path, 90, { min: -360, max: 360 });
  const raw = o.stops;
  if (!Array.isArray(raw)) {
    r.errors.push(`${path}.stops must be an array of { offset, color } with at least 2 entries`);
    g.stops = [
      { offset: 0, color: "#000000" },
      { offset: 1, color: "#ffffff" },
    ];
    return g;
  }
  raw.slice(0, MAX_STOPS).forEach((s, i) => {
    const p = `${path}.stops[${i}]`;
    if (!isObj(s)) {
      r.errors.push(`${p} must be an object { offset, color }`);
      return;
    }
    r.unknownKeys(s, ["offset", "color"], p);
    const stop: GradientStop = {
      offset: r.num(s, "offset", p, i === 0 ? 0 : 1, LIMITS.unit),
      color: r.color(s, "color", p, "#000000"),
    };
    g.stops.push(stop);
  });
  if (g.stops.length < 2) {
    r.errors.push(`${path}.stops needs at least 2 entries (got ${g.stops.length})`);
    while (g.stops.length < 2) g.stops.push({ offset: g.stops.length, color: g.stops[0]?.color ?? "#000000" });
  }
  return g;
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
  r.unknownKeys(o, ["brightness", "contrast", "saturation", "grayscale", "blur", "hueRotate"], path);
  const out: ImageFilter = {};
  for (const key of ["brightness", "contrast", "saturation"] as const) {
    if (o[key] !== undefined && o[key] !== null) out[key] = r.num(o, key, path, 1, LIMITS.filter);
  }
  if (has(o, "grayscale")) out.grayscale = r.num(o, "grayscale", path, 0, LIMITS.unit);
  if (has(o, "blur")) out.blur = r.num(o, "blur", path, 0, LIMITS.blur);
  if (has(o, "hueRotate")) out.hueRotate = r.num(o, "hueRotate", path, 0, LIMITS.hue);
  return out;
}

function readShadow(r: Reader, o: Obj, path: string): Shadow {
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

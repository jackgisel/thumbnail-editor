export const CANVAS_WIDTH = 1280;
export const CANVAS_HEIGHT = 720;

/**
 * Font families the web app actually loads. Text layers may only use these;
 * anything else is normalized to DEFAULT_FONT_FAMILY. Extend this list when
 * the app starts loading more fonts.
 */
/** Fonts the web app loads (apps/web/index.html). Keep the two lists in sync. */
export const FONT_FAMILIES = [
  "DM Sans",
  "Anton",
  "Bebas Neue",
  "Archivo Black",
  "Bangers",
  "Montserrat",
  "Oswald",
  "Poppins",
  "Inter",
  "Barlow Condensed",
  "League Gothic",
  "Roboto Condensed",
  "Permanent Marker",
] as const;
export const DEFAULT_FONT_FAMILY = "DM Sans";

export type LayerType = "image" | "text" | "rect" | "ellipse" | "polygon";

/** Canvas globalCompositeOperation blend modes a layer may use. Default "normal". */
export const BLEND_MODES = [
  "normal",
  "multiply",
  "screen",
  "overlay",
  "darken",
  "lighten",
  "color-dodge",
  "color-burn",
  "hard-light",
  "soft-light",
  "difference",
  "color",
  "luminosity",
] as const;
export type BlendMode = (typeof BLEND_MODES)[number];

/**
 * Drop shadow or glow that follows the layer's drawn pixels (the alpha edge
 * of a cutout, the glyphs of text, the outline of a shape). A glow is a
 * shadow with zero offset and a bright color.
 */
export interface Shadow {
  color: string;
  blur: number;
  offsetX: number;
  offsetY: number;
}

/** Outline that follows the alpha edge: the white "sticker" border on cutouts. */
export interface Outline {
  color: string;
  /** px, drawn outside the pixels. */
  width: number;
}

export interface GradientStop {
  /** 0–1 along the gradient. */
  offset: number;
  color: string;
}

/**
 * Fill gradient for shapes. Linear runs across the layer box at `angle`
 * degrees (0 = left→right, 90 = top→bottom). Radial runs from the box center
 * (stop 0) to the farthest corner (stop 1); on an ellipse layer stop 1 is
 * the ellipse edge.
 */
export interface Gradient {
  type: "linear" | "radial";
  angle?: number;
  stops: GradientStop[];
}

export interface BaseLayer {
  id: string;
  type: LayerType;
  name: string;
  /** Top-left of the unrotated box, in canvas pixels. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Degrees, clockwise, around the box center. */
  rotation: number;
  /** 0–1. */
  opacity: number;
  visible: boolean;
  locked: boolean;
  /** How the layer composites onto the layers below. Default "normal". */
  blendMode?: BlendMode;
}

export type ImageFit = "cover" | "contain" | "stretch";

/** Crop rectangle as fractions (0–1) of the source image. */
export interface ImageCrop {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 1 = unchanged. brightness/contrast 0–3, saturation 0–3. */
export interface ImageFilter {
  brightness?: number;
  contrast?: number;
  saturation?: number;
  /** 0–1, 1 = black and white. */
  grayscale?: number;
  /** px of gaussian blur, 0–100. */
  blur?: number;
  /** Degrees, -180–180. */
  hueRotate?: number;
}

/**
 * Color treatment applied after `filter`.
 * - "tint": blend `color` over the image by `amount` (0–1), keeping luminance.
 * - "duotone": map dark tones to `shadowColor` and light tones to `color`
 *   (the red/black poster look). `amount` mixes it with the original.
 */
export interface ImageTint {
  mode: "tint" | "duotone";
  color: string;
  shadowColor?: string;
  amount: number;
}

/**
 * Clip an image to a shape inside its box. Points are fractions (0–1) of the
 * layer box. `stroke` draws a border along the mask edge (the white ring
 * around a circular inset photo).
 */
export interface ImageMask {
  shape: "ellipse" | "rect" | "polygon";
  /** Corner radius in px for "rect". */
  radius?: number;
  /** Polygon vertices as [x, y] fractions of the box, at least 3. */
  points?: [number, number][];
  /** Soft edge in px, 0 = hard. */
  feather?: number;
  stroke?: Outline;
}

export interface ImageLayer extends BaseLayer {
  type: "image";
  src: string;
  /** How the image fills its box. Default "stretch". */
  fit?: ImageFit;
  crop?: ImageCrop;
  filter?: ImageFilter;
  /** "reference" = tracing/inspiration overlay, never exported. */
  role?: "reference";
  /** Mirror horizontally (e.g. turn a face toward the text). */
  flipX?: boolean;
  tint?: ImageTint;
  /** Darken the image edges, 0–1. */
  vignette?: number;
  mask?: ImageMask;
  /** Sticker border following the alpha edge (use on cutouts). */
  outline?: Outline;
  /** Drop shadow or glow following the alpha edge. */
  shadow?: Shadow;
  /** Photo library id this image came from, for provenance. */
  photoId?: string;
}

export type TextShadow = Shadow;

/** Recolor occurrences of a word or phrase inside a text layer. */
export interface TextHighlight {
  /** Matched case-insensitively on word boundaries, e.g. "LOTUS" or "idiot.". */
  text: string;
  fill: string;
  stroke?: string;
}

export interface TextBackground {
  fill: string;
  padding: number;
  radius: number;
}

export interface TextLayer extends BaseLayer {
  type: "text";
  /** May contain "\n" for explicit line breaks; long lines wrap to width. */
  text: string;
  fontSize: number;
  fontFamily: string;
  fontWeight: number;
  fill: string;
  align: "left" | "center" | "right";
  /** Multiple of fontSize. Default 1.2. */
  lineHeight?: number;
  /** Outline color. Drawn outside the glyphs when strokeWidth > 0. */
  stroke?: string;
  strokeWidth?: number;
  shadow?: TextShadow;
  /** Pill/box drawn behind the text block. */
  background?: TextBackground;
  /** Extra px between letters (negative tightens). Default 0. */
  letterSpacing?: number;
  /** Per-word colors. */
  highlights?: TextHighlight[];
  /** Shrink fontSize (never grow) until the text fits the box. Default false. */
  autoFit?: boolean;
}

export interface ShapeLayer extends BaseLayer {
  type: "rect" | "ellipse";
  fill: string;
  stroke: string;
  strokeWidth: number;
  /** Corner radius for rects. Default 0. */
  radius?: number;
  /** Overrides `fill` when set. */
  gradient?: Gradient;
  shadow?: Shadow;
}

/**
 * Closed polygon: triangles, arrows, slanted dividers, burst shapes.
 * Points are [x, y] fractions (0–1) of the layer box, so resizing the box
 * scales the shape.
 */
export interface PolygonLayer extends BaseLayer {
  type: "polygon";
  points: [number, number][];
  fill: string;
  stroke: string;
  strokeWidth: number;
  gradient?: Gradient;
  shadow?: Shadow;
}

export type Layer = ImageLayer | TextLayer | ShapeLayer | PolygonLayer;

export interface Document {
  width: number;
  height: number;
  background: string;
  /** Bottom → top: later layers draw over earlier ones. */
  layers: Layer[];
}

export type ResizeHandle =
  | "nw"
  | "ne"
  | "sw"
  | "se"
  | "n"
  | "s"
  | "e"
  | "w";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Field limits shared by the validator and the properties panel. */
export const LIMITS = {
  size: { min: 1, max: 20000 },
  opacity: { min: 0, max: 1 },
  fontSize: { min: 4, max: 400 },
  fontWeight: { min: 100, max: 900 },
  lineHeight: { min: 0.5, max: 4 },
  strokeWidth: { min: 0, max: 100 },
  radius: { min: 0, max: 10000 },
  shadowBlur: { min: 0, max: 200 },
  padding: { min: 0, max: 400 },
  filter: { min: 0, max: 3 },
  unit: { min: 0, max: 1 },
  blur: { min: 0, max: 100 },
  hue: { min: -180, max: 180 },
  outline: { min: 0, max: 80 },
  feather: { min: 0, max: 200 },
  letterSpacing: { min: -50, max: 200 },
} as const;

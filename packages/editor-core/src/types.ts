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
] as const;
export const DEFAULT_FONT_FAMILY = "DM Sans";

export type LayerType = "image" | "text" | "rect" | "ellipse";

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
}

export interface TextShadow {
  color: string;
  blur: number;
  offsetX: number;
  offsetY: number;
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
}

export interface ShapeLayer extends BaseLayer {
  type: "rect" | "ellipse";
  fill: string;
  stroke: string;
  strokeWidth: number;
  /** Corner radius for rects. Default 0. */
  radius?: number;
}

export type Layer = ImageLayer | TextLayer | ShapeLayer;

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
} as const;

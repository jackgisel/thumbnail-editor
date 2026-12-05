export const CANVAS_WIDTH = 1280;
export const CANVAS_HEIGHT = 720;

export type LayerType = "image" | "text" | "rect" | "ellipse";

export interface BaseLayer {
  id: string;
  type: LayerType;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  opacity: number;
  visible: boolean;
  locked: boolean;
}

export interface ImageLayer extends BaseLayer {
  type: "image";
  src: string;
}

export interface TextLayer extends BaseLayer {
  type: "text";
  text: string;
  fontSize: number;
  fontFamily: string;
  fontWeight: number;
  fill: string;
  align: "left" | "center" | "right";
}

export interface ShapeLayer extends BaseLayer {
  type: "rect" | "ellipse";
  fill: string;
  stroke: string;
  strokeWidth: number;
}

export type Layer = ImageLayer | TextLayer | ShapeLayer;

export interface Document {
  width: number;
  height: number;
  background: string;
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

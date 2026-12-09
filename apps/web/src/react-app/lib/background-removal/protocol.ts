import type { PhotoBox } from "../../../shared/api";

/**
 * Segmentation model. Permissive licenses only (BRIA RMBG is non-commercial).
 * MODNet, Apache-2.0: https://huggingface.co/Xenova/modnet (portrait matting:
 * people and what they hold or stand behind). BiRefNet lite (MIT) was tried
 * and runs out of wasm memory at 1024px in the browser.
 */
export const CUTOUT_MODEL = {
  id: "Xenova/modnet",
  label: "MODNet",
  license: "Apache-2.0",
  card: "https://huggingface.co/Xenova/modnet",
  dtype: "fp32",
  /** Working size (short side); the card's default is 512. */
  shortestEdge: 512,
  approxMB: 26,
} as const;

export type WorkerRequest = { type: "preload"; id: number } | { type: "run"; id: number; image: Blob };

export type CutoutStage = "download" | "inference" | "compose";

export type WorkerResponse =
  | { type: "progress"; id: number; stage: CutoutStage; loaded: number; total: number }
  | { type: "ready"; id: number }
  | {
      type: "done";
      id: number;
      png: Blob;
      box: PhotoBox | null;
      width: number;
      height: number;
      timings: { loadMs: number; inferMs: number; composeMs: number };
    }
  | { type: "error"; id: number; message: string };

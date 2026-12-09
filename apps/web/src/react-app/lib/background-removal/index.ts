import type { PhotoBox } from "../../../shared/api";
import { CUTOUT_MODEL, type CutoutStage, type WorkerRequest, type WorkerResponse } from "./protocol";

export { CUTOUT_MODEL, type CutoutStage };

export type CutoutProgress = { stage: CutoutStage; loaded: number; total: number };

export type CutoutResult = {
  /** PNG with alpha at the image's full pixel size. */
  png: Blob;
  /** Opaque area as fractions of the image (label "cutout"). */
  box: PhotoBox | null;
  width: number;
  height: number;
  timings: { loadMs: number; inferMs: number; composeMs: number };
};

type Pending = {
  resolve: (r: CutoutResult | undefined) => void;
  reject: (e: Error) => void;
  onProgress?: (p: CutoutProgress) => void;
};

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, Pending>();

/** The worker (and transformers.js inside it) is only created on first use. */
function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module", name: "background-removal" });
  worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
    const msg = e.data;
    const p = pending.get(msg.id);
    if (!p) return;
    if (msg.type === "progress") {
      p.onProgress?.({ stage: msg.stage, loaded: msg.loaded, total: msg.total });
      return;
    }
    pending.delete(msg.id);
    if (msg.type === "done") {
      p.resolve({ png: msg.png, box: msg.box, width: msg.width, height: msg.height, timings: msg.timings });
    } else if (msg.type === "error") {
      p.reject(new Error(msg.message));
    } else {
      p.resolve(undefined);
    }
  };
  worker.onerror = (e) => {
    const err = new Error(e.message || "Background removal stopped unexpectedly");
    pending.forEach((p) => p.reject(err));
    pending.clear();
    worker?.terminate();
    worker = null;
  };
  return worker;
}

function send<T extends CutoutResult | undefined>(msg: WorkerRequest, onProgress?: (p: CutoutProgress) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    pending.set(msg.id, { resolve: resolve as Pending["resolve"], reject, onProgress });
    getWorker().postMessage(msg);
  });
}

/**
 * Removes the background from an image in the browser (MODNet, wasm).
 * The first call downloads ~26 MB of weights; later calls use the browser cache.
 */
export function removeBackground(image: Blob, opts: { onProgress?: (p: CutoutProgress) => void } = {}): Promise<CutoutResult> {
  return send<CutoutResult>({ type: "run", id: ++seq, image }, opts.onProgress);
}

/** Starts downloading the model ahead of time (e.g. when a detail view opens). */
export function preloadBackgroundRemoval(onProgress?: (p: CutoutProgress) => void): Promise<void> {
  return send<undefined>({ type: "preload", id: ++seq }, onProgress);
}

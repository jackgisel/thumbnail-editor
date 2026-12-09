/// <reference lib="webworker" />
/**
 * Background removal in a Web Worker (transformers.js + ONNX Runtime Web).
 * Weights stream from the Hugging Face CDN on first use and are cached by the
 * browser Cache API; ORT's wasm comes from jsDelivr. Nothing large is bundled.
 *
 * Runs on wasm (CPU) on purpose: with ORT 1.31-dev the WebGPU EP returned
 * corrupt MODNet masks on Apple GPUs (holes through faces, no error) and could
 * not run BiRefNet at all (needs 11 storage buffers; Metal adapters offer 10).
 */
import { AutoModel, AutoProcessor, RawImage, env, type PreTrainedModel, type Processor } from "@huggingface/transformers";
import { CUTOUT_MODEL, type WorkerRequest, type WorkerResponse } from "./protocol";

declare const self: DedicatedWorkerGlobalScope;

env.allowLocalModels = false; // the SPA fallback would answer /models/... with index.html
env.useBrowserCache = true;

type Loaded = { model: PreTrainedModel; processor: Processor };
let loading: Promise<Loaded> | null = null;

function post(msg: WorkerResponse) {
  self.postMessage(msg);
}

function load(id: number): Promise<Loaded> {
  if (!loading) {
    loading = (async () => {
      const files: Record<string, { loaded: number; total: number }> = {};
      const progress_callback = (info: { status: string; file?: string; loaded?: number; total?: number }) => {
        if (info.status !== "progress" || !info.file) return;
        files[info.file] = { loaded: info.loaded ?? 0, total: info.total ?? 0 };
        const all = Object.values(files);
        post({
          type: "progress",
          id,
          stage: "download",
          loaded: all.reduce((a, f) => a + f.loaded, 0),
          total: all.reduce((a, f) => a + f.total, 0),
        });
      };
      post({ type: "progress", id, stage: "download", loaded: 0, total: 0 });
      const [model, processor] = await Promise.all([
        AutoModel.from_pretrained(CUTOUT_MODEL.id, {
          device: "wasm",
          dtype: CUTOUT_MODEL.dtype,
          progress_callback,
        } as Parameters<typeof AutoModel.from_pretrained>[1]),
        AutoProcessor.from_pretrained(CUTOUT_MODEL.id, {}),
      ]);
      // A larger working size than the card's 512 keeps more hair detail.
      const ip = (processor as unknown as { image_processor?: { size?: unknown } }).image_processor;
      if (ip) ip.size = { shortest_edge: CUTOUT_MODEL.shortestEdge };
      return { model, processor };
    })();
    loading.catch(() => {
      loading = null;
    });
  }
  return loading;
}

/** Downscaled RGB copy for the model (it resizes again to its working size). */
function modelInput(bitmap: ImageBitmap, maxSide: number): RawImage {
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  return new RawImage(new Uint8ClampedArray(data), w, h, 4).rgb();
}

/**
 * Soft matte → alpha with a gentle contrast curve: kills faint halos
 * (below `lo`) and makes the solid interior fully opaque (above `hi`) while
 * keeping hair strands semi-transparent.
 */
export function maskToAlpha(values: ArrayLike<number>, lo = 0.2, hi = 0.98): Uint8ClampedArray {
  const out = new Uint8ClampedArray(values.length);
  const span = hi - lo;
  for (let i = 0; i < values.length; i++) {
    const t = (values[i] - lo) / span;
    const c = t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t); // smoothstep
    out[i] = Math.round(c * 255);
  }
  return out;
}

/** Opaque bounding box (alpha >= threshold) as fractions; null if empty. */
export function alphaBox(alpha: Uint8ClampedArray, w: number, h: number, threshold = 24) {
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (alpha[row + x] >= threshold) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  const x = clamp(x0 / w);
  const top = clamp(y0 / h);
  return { label: "cutout", x, y: top, width: clamp((x1 + 1) / w) - x, height: clamp((y1 + 1) / h) - top };
}

/**
 * Colour decontamination: semi-transparent edge pixels (hair) still carry the
 * old background's colour, which shows as a light or dark fringe on a new
 * background. Pull their colour toward the alpha-weighted average of nearby
 * foreground (a canvas blur works on premultiplied pixels, so the blurred copy
 * is exactly that average), keeping the original alpha.
 */
function decontaminate(canvas: OffscreenCanvas, radius: number) {
  const { width: W, height: H } = canvas;
  const ctx = canvas.getContext("2d")!;
  const blurred = new OffscreenCanvas(W, H);
  const bctx = blurred.getContext("2d")!;
  bctx.filter = `blur(${radius}px)`;
  bctx.drawImage(canvas, 0, 0);
  const img = ctx.getImageData(0, 0, W, H);
  const avg = bctx.getImageData(0, 0, W, H).data;
  const px = img.data;
  for (let i = 0; i < px.length; i += 4) {
    const a = px[i + 3];
    if (a === 0 || a === 255 || avg[i + 3] === 0) continue;
    const t = Math.min(1, (1 - a / 255) * 1.6);
    px[i] += (avg[i] - px[i]) * t;
    px[i + 1] += (avg[i + 1] - px[i + 1]) * t;
    px[i + 2] += (avg[i + 2] - px[i + 2]) * t;
  }
  ctx.putImageData(img, 0, 0);
}

type OutTensor ={ dims: number[]; to(t: string): { data: Float32Array } };

async function run(id: number, blob: Blob) {
  const t0 = performance.now();
  const { model, processor } = await load(id);
  const tLoaded = performance.now();
  post({ type: "progress", id, stage: "inference", loaded: 0, total: 0 });

  const bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" });
  const { width: W, height: H } = bitmap;
  const inputs = await processor(modelInput(bitmap, CUTOUT_MODEL.shortestEdge * 2));
  const session = (model as unknown as { sessions: Record<string, { inputNames: string[]; outputNames: string[] }> }).sessions.model;
  const feeds: Record<string, unknown> = { ...inputs };
  if (!session.inputNames.includes("pixel_values")) feeds[session.inputNames[0]] = inputs.pixel_values;
  const output = (await model(feeds)) as Record<string, OutTensor>;
  const tensor = output[session.outputNames[0]];
  const [mh, mw] = tensor.dims.slice(-2);
  const raw = tensor.to("float32").data;
  // Some exports end in logits, some in a sigmoid.
  const needsSigmoid = raw.some((v) => v < -1e-5 || v > 1 + 1e-5);
  const alpha = maskToAlpha(needsSigmoid ? Float32Array.from(raw, (v) => 1 / (1 + Math.exp(-v))) : raw);
  const tInfer = performance.now();
  post({ type: "progress", id, stage: "compose", loaded: 0, total: 0 });

  // Matte at model resolution → alpha-only canvas, upsampled (bilinear, high quality) onto the full-size photo.
  const maskCanvas = new OffscreenCanvas(mw, mh);
  const rgba = new Uint8ClampedArray(mw * mh * 4);
  for (let i = 0; i < alpha.length; i++) rgba[i * 4 + 3] = alpha[i];
  maskCanvas.getContext("2d")!.putImageData(new ImageData(rgba, mw, mh), 0, 0);

  const out = new OffscreenCanvas(W, H);
  const ctx = out.getContext("2d")!;
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  ctx.globalCompositeOperation = "destination-in";
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  // Slight blur at mask scale hides the staircase an upsample shows on hard edges.
  ctx.filter = `blur(${Math.max(0.5, W / mw / 3).toFixed(2)}px)`;
  ctx.drawImage(maskCanvas, 0, 0, W, H);
  ctx.filter = "none";
  ctx.globalCompositeOperation = "source-over";
  decontaminate(out, Math.max(2, Math.round((W / mw) * 2)));

  const box = alphaBox(alpha, mw, mh);
  const png = await out.convertToBlob({ type: "image/png" });
  const tDone = performance.now();
  post({
    type: "done",
    id,
    png,
    box,
    width: W,
    height: H,
    timings: { loadMs: Math.round(tLoaded - t0), inferMs: Math.round(tInfer - tLoaded), composeMs: Math.round(tDone - tInfer) },
  });
}

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data;
  const fail = (err: unknown) => post({ type: "error", id: msg.id, message: err instanceof Error ? err.message : String(err) });
  if (msg.type === "preload") {
    load(msg.id)
      .then(() => post({ type: "ready", id: msg.id }))
      .catch(fail);
    return;
  }
  run(msg.id, msg.image).catch(fail);
};

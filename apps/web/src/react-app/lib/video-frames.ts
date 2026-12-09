/**
 * Choosing thumbnail photos from a creator's own video.
 *
 * The browser grabs frames at regular times; these pure functions score them.
 * Only the sharpest, visually distinct frames are sent to face detection, and
 * only frames with exactly one face are offered. Expression tags come later
 * from the library's normal photo analysis, not from extra calls here.
 */

/** A face this many px tall (crown to chin) sits large in a 1280×720 thumbnail without visible upscaling. */
export const MIN_FACE_PX = 180;

/** Times to grab, every `step` seconds (at least 0.5 s apart), at most `max` frames, skipping the very ends. */
export function sampleTimes(duration: number, max = 120, step = 1): number[] {
  if (!Number.isFinite(duration) || duration <= 0) return [];
  const gap = Math.max(0.5, step, duration / max);
  const out: number[] = [];
  for (let t = Math.min(0.5, duration / 2); t < duration - 0.1 && out.length < max; t += gap) out.push(Math.round(t * 100) / 100);
  return out;
}

/** Grayscale (0–255) from RGBA pixels. */
export function toGray(rgba: Uint8ClampedArray, w: number, h: number): Float32Array {
  const g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
  return g;
}

/** Variance of the Laplacian: higher is sharper (motion blur and focus misses score low). */
export function sharpness(gray: Float32Array, w: number, h: number): number {
  let sum = 0;
  let sq = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const v = gray[i - w] + gray[i + w] + gray[i - 1] + gray[i + 1] - 4 * gray[i];
      sum += v;
      sq += v * v;
      n++;
    }
  }
  if (!n) return 0;
  const mean = sum / n;
  return sq / n - mean * mean;
}

/** 64-bit difference hash of a 9×8 grayscale image, as a hex string. */
export function dHash(gray9x8: Float32Array): string {
  let bits = "";
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits += gray9x8[y * 9 + x] < gray9x8[y * 9 + x + 1] ? "1" : "0";
  let hex = "";
  for (let i = 0; i < 64; i += 4) hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  return hex;
}

export function hamming(a: string, b: string): number {
  let d = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (x) {
      d += x & 1;
      x >>= 1;
    }
  }
  return d;
}

export interface ScannedFrame {
  time: number;
  sharpness: number;
  hash: string;
}

/** The sharpest frames that don't look like one another, best first (at most `keep`). */
export function distinctSharpest<T extends ScannedFrame>(frames: T[], keep = 20, minDistance = 10): T[] {
  const out: T[] = [];
  for (const f of [...frames].sort((a, b) => b.sharpness - a.sharpness)) {
    if (out.length >= keep) break;
    if (out.some((k) => hamming(k.hash, f.hash) < minDistance)) continue;
    out.push(f);
  }
  return out;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * A 4:5 crop around a face (fractions of the frame): head and shoulders, with
 * room above the head. When the face already fills much of the frame, the
 * whole frame is kept.
 */
export function faceCrop(face: Box, frameW: number, frameH: number): Box {
  if (face.height >= 0.4) return { x: 0, y: 0, width: 1, height: 1 };
  const facePxH = face.height * frameH;
  let hPx = Math.min(frameH, facePxH * 3.2);
  let wPx = hPx * 0.8;
  if (wPx > frameW) {
    wPx = frameW;
    hPx = wPx / 0.8;
  }
  const cx = (face.x + face.width / 2) * frameW;
  const top = face.y * frameH - facePxH * 0.6;
  const x = Math.min(Math.max(0, cx - wPx / 2), frameW - wPx);
  const y = Math.min(Math.max(0, top), frameH - hPx);
  return { x: x / frameW, y: y / frameH, width: wPx / frameW, height: hPx / frameH };
}

export interface FrameCandidate extends ScannedFrame {
  faces: Box[];
}

export interface RankedFrame<T extends FrameCandidate = FrameCandidate> {
  frame: T;
  face: Box;
  /** Face height in source pixels. */
  facePx: number;
  /** Below MIN_FACE_PX: will look soft when used large. */
  small: boolean;
  crop: Box;
}

/** Frames with exactly one face, best first: big enough faces before small ones, then sharper. */
export function rankFaceFrames<T extends FrameCandidate>(frames: T[], frameW: number, frameH: number): RankedFrame<T>[] {
  return frames
    .filter((f) => f.faces.length === 1)
    .map((frame) => {
      const face = frame.faces[0];
      const facePx = Math.round(face.height * frameH);
      return { frame, face, facePx, small: facePx < MIN_FACE_PX, crop: faceCrop(face, frameW, frameH) };
    })
    .sort((a, b) => Number(a.small) - Number(b.small) || Math.min(b.facePx, 400) - Math.min(a.facePx, 400) || b.frame.sharpness - a.frame.sharpness);
}

/** "1:05" for 65 s. */
export function clock(t: number): string {
  const s = Math.max(0, Math.floor(t));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

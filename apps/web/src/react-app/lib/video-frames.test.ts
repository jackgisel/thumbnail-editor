import { describe, expect, it } from "vitest";
import { clock, dHash, distinctSharpest, faceCrop, hamming, MIN_FACE_PX, rankFaceFrames, sampleTimes, sharpness } from "./video-frames";

describe("video frame picking", () => {
  it("samples evenly, capped, and never past the end", () => {
    expect(sampleTimes(10)).toEqual([0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 8.5, 9.5]);
    const long = sampleTimes(3600, 120);
    expect(long).toHaveLength(120);
    expect(long.at(-1)!).toBeLessThan(3600);
    expect(sampleTimes(0)).toEqual([]);
  });

  it("scores a sharp checkerboard above a flat image", () => {
    const w = 16;
    const flat = new Float32Array(w * w).fill(128);
    const checker = new Float32Array(w * w).map((_, i) => (((i % w) + Math.floor(i / w)) % 2 ? 255 : 0));
    expect(sharpness(checker, w, w)).toBeGreaterThan(sharpness(flat, w, w));
    expect(sharpness(flat, w, w)).toBe(0);
  });

  it("drops near-duplicate frames and keeps the sharpest of them", () => {
    const ramp = new Float32Array(72).map((_, i) => i % 9);
    const rev = new Float32Array(72).map((_, i) => 9 - (i % 9));
    const a = dHash(ramp);
    const b = dHash(rev);
    expect(hamming(a, a)).toBe(0);
    expect(hamming(a, b)).toBe(64);
    const frames = [
      { time: 1, sharpness: 10, hash: a },
      { time: 2, sharpness: 30, hash: a },
      { time: 3, sharpness: 20, hash: b },
    ];
    expect(distinctSharpest(frames).map((f) => f.time)).toEqual([2, 3]);
  });

  it("crops head and shoulders at 4:5 inside the frame", () => {
    const c = faceCrop({ x: 0.45, y: 0.3, width: 0.08, height: 0.15 }, 1108, 720);
    expect((c.width * 1108) / (c.height * 720)).toBeCloseTo(0.8, 2);
    expect(c.x).toBeGreaterThanOrEqual(0);
    expect(c.y + c.height).toBeLessThanOrEqual(1.0001);
    expect(faceCrop({ x: 0.3, y: 0.1, width: 0.3, height: 0.5 }, 1920, 1080)).toEqual({ x: 0, y: 0, width: 1, height: 1 });
  });

  it("offers only one-face frames, big faces first, and flags small ones", () => {
    const base = { sharpness: 1, hash: "0" };
    const ranked = rankFaceFrames(
      [
        { ...base, time: 1, faces: [] },
        { ...base, time: 2, faces: [{ x: 0, y: 0, width: 0.1, height: 0.1 }, { x: 0.5, y: 0, width: 0.1, height: 0.1 }] },
        { ...base, time: 3, faces: [{ x: 0.4, y: 0.2, width: 0.08, height: 0.12 }] },
        { ...base, time: 4, faces: [{ x: 0.4, y: 0.2, width: 0.2, height: 0.35 }] },
      ],
      1920,
      1080,
    );
    expect(ranked.map((r) => r.frame.time)).toEqual([4, 3]);
    expect(ranked[0].small).toBe(false);
    expect(ranked[1].facePx).toBeLessThan(MIN_FACE_PX);
    expect(ranked[1].small).toBe(true);
  });

  it("formats times", () => {
    expect(clock(65)).toBe("1:05");
    expect(clock(3725)).toBe("1:02:05");
  });
});

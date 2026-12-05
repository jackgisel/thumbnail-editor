import { describe, expect, it } from "vitest";
import { applyResize, fromLayerSpace } from "../hit-test";
import type { ResizeHandle } from "../types";

const box = { x: 100, y: 100, width: 200, height: 100, rotation: 0 };

describe("applyResize", () => {
  const cases: [ResizeHandle, number, number, { x: number; y: number; width: number; height: number }][] = [
    ["se", 20, 10, { x: 100, y: 100, width: 220, height: 110 }],
    ["nw", 20, 10, { x: 120, y: 110, width: 180, height: 90 }],
    ["ne", 20, 10, { x: 100, y: 110, width: 220, height: 90 }],
    ["sw", 20, 10, { x: 120, y: 100, width: 180, height: 110 }],
    ["n", 20, 10, { x: 100, y: 110, width: 200, height: 90 }],
    ["s", 20, 10, { x: 100, y: 100, width: 200, height: 110 }],
    ["e", 20, 10, { x: 100, y: 100, width: 220, height: 100 }],
    ["w", 20, 10, { x: 120, y: 100, width: 180, height: 100 }],
  ];
  it.each(cases)("%s handle", (handle, dx, dy, expected) => {
    const r = applyResize(box, handle, dx, dy);
    expect(r.x).toBeCloseTo(expected.x);
    expect(r.y).toBeCloseTo(expected.y);
    expect(r.width).toBeCloseTo(expected.width);
    expect(r.height).toBeCloseTo(expected.height);
  });

  it("enforces the minimum size and keeps the opposite edge fixed", () => {
    const r = applyResize(box, "nw", 500, 500, { minSize: 10 });
    expect(r.width).toBe(10);
    expect(r.height).toBe(10);
    expect(r.x + r.width).toBe(300);
    expect(r.y + r.height).toBe(200);
    const e = applyResize(box, "e", -1000, 0);
    expect(e.width).toBe(8);
    expect(e.x).toBe(100);
  });

  it("keeps the aspect ratio on corners when asked", () => {
    const r = applyResize(box, "se", 100, 0, { keepAspect: true });
    expect(r.width / r.height).toBeCloseTo(2);
    expect(r.width).toBeCloseTo(300);
    expect(r.x).toBe(100);
    expect(r.y).toBe(100);
    const nw = applyResize(box, "nw", -10, -40, { keepAspect: true });
    expect(nw.width / nw.height).toBeCloseTo(2);
    expect(nw.x + nw.width).toBeCloseTo(300);
    expect(nw.y + nw.height).toBeCloseTo(200);
  });

  it("aspect lock respects the minimum size", () => {
    const r = applyResize(box, "se", -1000, -1000, { keepAspect: true, minSize: 10 });
    expect(r.height).toBeCloseTo(10);
    expect(r.width).toBeCloseTo(20);
  });

  it("ignores keepAspect on edge handles", () => {
    const r = applyResize(box, "e", 50, 0, { keepAspect: true });
    expect(r.height).toBe(100);
    expect(r.width).toBe(250);
  });

  it("keeps the opposite corner fixed on the canvas for rotated layers", () => {
    const rotated = { ...box, rotation: 30 };
    const anchorBefore = fromLayerSpace(rotated, rotated.x, rotated.y); // nw corner
    // drag the se handle along the layer's local +x axis
    const r = Math.PI / 6;
    const next = applyResize(rotated, "se", 40 * Math.cos(r), 40 * Math.sin(r));
    expect(next.width).toBeCloseTo(240);
    expect(next.height).toBeCloseTo(100);
    const anchorAfter = fromLayerSpace({ ...next, rotation: 30 }, next.x, next.y);
    expect(anchorAfter.x).toBeCloseTo(anchorBefore.x);
    expect(anchorAfter.y).toBeCloseTo(anchorBefore.y);
  });
});

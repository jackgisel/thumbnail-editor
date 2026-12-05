import { describe, expect, it } from "vitest";
import { createEllipseLayer, createImageLayer, createRectLayer } from "../document";
import {
  availableHandles,
  computeSnap,
  findTopLayerAt,
  getSnapTargets,
  hitResizeHandle,
  layerBounds,
  pointInLayer,
} from "../hit-test";

describe("pointInLayer", () => {
  it("hits inside an axis-aligned rect", () => {
    const rect = createRectLayer({ x: 0, y: 0, width: 100, height: 50 });
    expect(pointInLayer(rect, 50, 25)).toBe(true);
    expect(pointInLayer(rect, 150, 25)).toBe(false);
  });

  it("respects rotation", () => {
    // 200×20 bar centered at (100,10), rotated 90° → vertical bar x 90..110, y -90..110
    const bar = createRectLayer({ x: 0, y: 0, width: 200, height: 20, rotation: 90 });
    expect(pointInLayer(bar, 100, 100)).toBe(true);
    expect(pointInLayer(bar, 100, -80)).toBe(true);
    expect(pointInLayer(bar, 180, 10)).toBe(false); // inside unrotated box only
  });

  it("uses the ellipse shape, not its box", () => {
    const e = createEllipseLayer({ x: 0, y: 0, width: 100, height: 100 });
    expect(pointInLayer(e, 50, 50)).toBe(true);
    expect(pointInLayer(e, 3, 3)).toBe(false); // box corner
    expect(pointInLayer(e, 50, 1)).toBe(true);
  });

  it("ignores hidden layers", () => {
    const rect = createRectLayer({ x: 0, y: 0, width: 100, height: 100, visible: false });
    expect(pointInLayer(rect, 50, 50)).toBe(false);
  });
});

describe("findTopLayerAt", () => {
  it("returns the topmost unlocked layer", () => {
    const a = createRectLayer({ x: 0, y: 0, width: 100, height: 100 });
    const b = createRectLayer({ x: 50, y: 50, width: 100, height: 100 });
    const c = createRectLayer({ x: 50, y: 50, width: 100, height: 100, locked: true });
    expect(findTopLayerAt([a, b, c], 75, 75)?.id).toBe(b.id);
    expect(findTopLayerAt([a, b, c], 10, 10)?.id).toBe(a.id);
    expect(findTopLayerAt([a, b, c], 500, 500)).toBeNull();
  });

  it("looks through reference overlays", () => {
    const rect = createRectLayer({ x: 0, y: 0, width: 100, height: 100 });
    const ref = createImageLayer("/r.png", { role: "reference", opacity: 0.5 });
    const layers = [rect, ref];
    expect(findTopLayerAt(layers, 50, 50)?.id).toBe(rect.id);
    expect(findTopLayerAt(layers, 600, 400)).toBeNull();
    // selected reference is only a fallback
    expect(findTopLayerAt(layers, 50, 50, { selectedId: ref.id })?.id).toBe(rect.id);
    expect(findTopLayerAt(layers, 600, 400, { selectedId: ref.id })?.id).toBe(ref.id);
  });
});

describe("resize handles", () => {
  it("finds handles at a given size, including on rotated layers", () => {
    const rect = createRectLayer({ x: 100, y: 100, width: 200, height: 100 });
    expect(hitResizeHandle(rect, 300, 200, 20)).toBe("se");
    expect(hitResizeHandle(rect, 309, 209, 20)).toBe("se");
    expect(hitResizeHandle(rect, 309, 209, 10)).toBeNull();
    expect(hitResizeHandle(rect, 200, 100, 20)).toBe("n");
    expect(hitResizeHandle(rect, 200, 150, 20)).toBeNull();

    const rotated = { ...rect, rotation: 180 };
    // after 180° the local se corner sits at canvas (100,100)
    expect(hitResizeHandle(rotated, 100, 100, 20)).toBe("se");
  });

  it("drops edge handles on thin layers", () => {
    const bar = createRectLayer({ x: 0, y: 0, width: 180, height: 14 });
    const handles = availableHandles(bar, 16);
    expect(handles).toContain("n");
    expect(handles).not.toContain("e");
    expect(hitResizeHandle(bar, 0, 7, 16)).toBe("nw");
  });
});

describe("snapping", () => {
  it("snaps to canvas center and other layers' edges", () => {
    const doc = {
      width: 1280,
      height: 720,
      background: "#000",
      layers: [createRectLayer({ id: "other", x: 400, y: 100, width: 100, height: 100 })],
    };
    const targets = getSnapTargets(doc, "moving");
    // box center x = 637 → snaps to 640
    const s = computeSnap({ x: 587, y: 297, width: 100, height: 100 }, targets, 6);
    expect(s.dx).toBe(3);
    expect(s.guides.vertical).toContain(640);
    // left edge 503 → snaps to other's right edge 500
    const t = computeSnap({ x: 503, y: 600, width: 50, height: 50 }, targets, 6);
    expect(t.dx).toBe(-3);
    expect(t.guides.vertical).toContain(500);
    // nothing in range
    const u = computeSnap({ x: 900, y: 450, width: 30, height: 30 }, targets, 4);
    expect(u).toEqual({ dx: 0, dy: 0, guides: { vertical: [], horizontal: [] } });
  });

  it("uses rotated bounds", () => {
    const sq = createRectLayer({ x: 0, y: 0, width: 100, height: 100, rotation: 45 });
    const b = layerBounds(sq);
    expect(b.width).toBeCloseTo(141.42, 1);
    expect(b.x).toBeCloseTo(50 - 70.71, 1);
  });
});

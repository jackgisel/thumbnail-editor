import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createRectLayer,
  createTextLayer,
  duplicateLayer,
  fitRect,
  moveLayerTo,
  reorderLayer,
} from "../document";
import { createId, randomId } from "../id";
import { layoutTextLines } from "../render";
import type { Document } from "../types";

function doc(): Document {
  return {
    width: 1280,
    height: 720,
    background: "#000",
    layers: [
      createRectLayer({ id: "a" }),
      createRectLayer({ id: "b" }),
      createTextLayer({ id: "c", text: "hi" }),
    ],
  };
}

const ids = (d: Document) => d.layers.map((l) => l.id);

describe("reorder", () => {
  it("moves up and down and stops at the ends", () => {
    expect(ids(reorderLayer(doc(), "a", "up"))).toEqual(["b", "a", "c"]);
    expect(ids(reorderLayer(doc(), "c", "down"))).toEqual(["a", "c", "b"]);
    const d = doc();
    expect(reorderLayer(d, "c", "up")).toBe(d);
    expect(reorderLayer(d, "a", "down")).toBe(d);
    expect(reorderLayer(d, "missing", "up")).toBe(d);
  });

  it("moves to an absolute index", () => {
    expect(ids(moveLayerTo(doc(), "c", 0))).toEqual(["c", "a", "b"]);
    expect(ids(moveLayerTo(doc(), "a", 99))).toEqual(["b", "c", "a"]);
  });
});

describe("duplicateLayer", () => {
  it("inserts an offset copy above the source with a new id", () => {
    const d = doc();
    const { document: next, id } = duplicateLayer(d, "a");
    expect(next.layers).toHaveLength(4);
    expect(next.layers[1].id).toBe(id);
    expect(id).not.toBe("a");
    expect(next.layers[1].x).toBe(d.layers[0].x + 20);
    expect(next.layers[1].name).toBe("Rectangle copy");
    expect(d.layers).toHaveLength(3);
  });

  it("deep-copies nested fields", () => {
    const d = doc();
    d.layers[2] = createTextLayer({ id: "c", text: "x", shadow: { color: "#000", blur: 1, offsetX: 0, offsetY: 0 } });
    const { document: next, id } = duplicateLayer(d, "c");
    const copy = next.layers.find((l) => l.id === id);
    expect(copy && copy.type === "text" && copy.shadow).not.toBe((d.layers[2] as { shadow?: unknown }).shadow);
  });

  it("returns the same doc for an unknown id", () => {
    const d = doc();
    expect(duplicateLayer(d, "nope")).toEqual({ document: d, id: null });
  });
});

describe("fitRect", () => {
  it("contains and covers keeping aspect", () => {
    const bounds = { x: 0, y: 0, width: 1280, height: 720 };
    expect(fitRect(1000, 1000, bounds, "contain")).toEqual({ x: 280, y: 0, width: 720, height: 720 });
    expect(fitRect(1000, 1000, bounds, "cover")).toEqual({ x: 0, y: -280, width: 1280, height: 1280 });
  });
});

describe("ids", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("uses randomUUID when available", () => {
    expect(createId("text")).toMatch(/^text_[0-9a-f]{8}$/);
  });

  it("falls back to getRandomValues on non-secure origins", () => {
    const getRandomValues = vi.fn((arr: Uint8Array) => {
      arr.fill(171);
      return arr;
    });
    vi.stubGlobal("crypto", { getRandomValues });
    expect(randomId(8)).toBe("abababab");
    expect(getRandomValues).toHaveBeenCalled();
    expect(createId("rect")).toMatch(/^rect_[0-9a-f]{8}$/);
  });

  it("falls back to Math.random without crypto", () => {
    vi.stubGlobal("crypto", undefined);
    expect(randomId(8)).toMatch(/^[0-9a-f]{8}$/);
  });
});

describe("layoutTextLines", () => {
  const measure = (s: string) => s.length * 10;
  it("honours newlines and wraps", () => {
    expect(layoutTextLines("one two three\nfour", 80, measure)).toEqual(["one two", "three", "four"]);
    expect(layoutTextLines("a\n\nb", 100, measure)).toEqual(["a", "", "b"]);
    expect(layoutTextLines("supercalifragilistic", 50, measure)).toEqual(["supercalifragilistic"]);
  });
});

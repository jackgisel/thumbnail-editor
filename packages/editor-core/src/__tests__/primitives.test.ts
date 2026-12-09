import { describe, expect, it } from "vitest";
import {
  POLYGON_PRESETS,
  createPolygon,
  createPolygonPreset,
  type PolygonPreset,
} from "../document";
import { pointInLayer, pointInPolygon } from "../hit-test";
import { fitFontSize, layoutStyledText, matchHighlights } from "../text-layout";
import type { Document, PolygonLayer } from "../types";
import { normalizeDocument, validateDocument } from "../validate";

const base = { rotation: 0, opacity: 1, visible: true, locked: false };

/** A document that uses every optional field added for pro thumbnails. */
const everything: Document = {
  width: 1280,
  height: 720,
  background: "#000000",
  layers: [
    {
      ...base,
      id: "bg",
      type: "image",
      name: "BG",
      src: "/api/uploads/bg.jpg",
      x: 0,
      y: 0,
      width: 1280,
      height: 720,
      fit: "cover",
      blendMode: "normal",
      filter: { brightness: 0.9, contrast: 1.2, saturation: 1.1, grayscale: 0.5, blur: 6, hueRotate: -20 },
      vignette: 0.6,
    },
    {
      ...base,
      id: "person",
      type: "image",
      name: "Person",
      src: "/api/uploads/person.png",
      x: 700,
      y: 80,
      width: 520,
      height: 640,
      fit: "contain",
      flipX: true,
      tint: { mode: "duotone", color: "#ef4444", shadowColor: "#120000", amount: 1 },
      outline: { color: "#ffffff", width: 12 },
      shadow: { color: "rgba(0,0,0,0.7)", blur: 30, offsetX: 0, offsetY: 10 },
      photoId: "ph_123",
      blendMode: "screen",
    },
    {
      ...base,
      id: "inset",
      type: "image",
      name: "Inset",
      src: "/api/uploads/inset.jpg",
      x: 60,
      y: 60,
      width: 240,
      height: 240,
      fit: "cover",
      tint: { mode: "tint", color: "#3b82f6", amount: 0.4 },
      mask: { shape: "ellipse", feather: 4, stroke: { color: "#ffffff", width: 8 } },
    },
    {
      ...base,
      id: "poly-mask",
      type: "image",
      name: "Panel",
      src: "/api/uploads/panel.jpg",
      x: 0,
      y: 0,
      width: 700,
      height: 720,
      mask: { shape: "polygon", points: [[0, 0], [1, 0], [0.75, 1], [0, 1]] },
    },
    {
      ...base,
      id: "card",
      type: "image",
      name: "Card",
      src: "/api/uploads/card.jpg",
      x: 900,
      y: 40,
      width: 300,
      height: 200,
      mask: { shape: "rect", radius: 24 },
    },
    {
      ...base,
      id: "head",
      type: "text",
      name: "Headline",
      text: "THE LOTUS METHOD",
      x: 60,
      y: 420,
      width: 640,
      height: 220,
      fontSize: 110,
      fontFamily: "League Gothic",
      fontWeight: 400,
      fill: "#ffffff",
      align: "left",
      stroke: "#000000",
      strokeWidth: 8,
      letterSpacing: 2,
      highlights: [
        { text: "LOTUS", fill: "#ef4444" },
        { text: "METHOD", fill: "#facc15", stroke: "#111111" },
      ],
      autoFit: true,
      blendMode: "normal",
    },
    {
      ...base,
      id: "fade",
      type: "rect",
      name: "Fade",
      x: 0,
      y: 360,
      width: 1280,
      height: 360,
      fill: "transparent",
      stroke: "transparent",
      strokeWidth: 0,
      gradient: {
        type: "linear",
        angle: 90,
        stops: [
          { offset: 0, color: "rgba(0,0,0,0)" },
          { offset: 1, color: "rgba(0,0,0,0.85)" },
        ],
      },
    },
    {
      ...base,
      id: "glow",
      type: "ellipse",
      name: "Glow",
      x: 600,
      y: 100,
      width: 500,
      height: 500,
      fill: "transparent",
      stroke: "transparent",
      strokeWidth: 0,
      gradient: {
        type: "radial",
        stops: [
          { offset: 0, color: "rgba(255,0,0,0.8)" },
          { offset: 0.5, color: "rgba(255,0,0,0.3)" },
          { offset: 1, color: "rgba(255,0,0,0)" },
        ],
      },
      shadow: { color: "#ff0000", blur: 40, offsetX: 0, offsetY: 0 },
      blendMode: "lighten",
    },
    {
      ...base,
      id: "arrow",
      type: "polygon",
      name: "Pointer",
      x: 300,
      y: 360,
      width: 120,
      height: 90,
      points: [[0, 0], [1, 0], [0.5, 1]],
      fill: "#ef4444",
      stroke: "#ffffff",
      strokeWidth: 6,
      gradient: { type: "linear", angle: 0, stops: [{ offset: 0, color: "#f00" }, { offset: 1, color: "#900" }] },
      shadow: { color: "rgba(0,0,0,0.5)", blur: 10, offsetX: 0, offsetY: 4 },
      blendMode: "multiply",
    },
  ],
};

describe("new primitives survive validate → JSON → normalize", () => {
  it("round-trips every new field unchanged", () => {
    const r = validateDocument(everything);
    if (!r.ok) throw new Error(r.errors.join("\n"));
    expect(r.warnings).toEqual([]);
    expect(r.document).toEqual(everything);
    const reloaded = normalizeDocument(JSON.parse(JSON.stringify(r.document)));
    expect(reloaded).toEqual(r.document);
  });

  it("round-trips every polygon preset", () => {
    for (const preset of Object.keys(POLYGON_PRESETS) as PolygonPreset[]) {
      const layer = createPolygonPreset(preset);
      const r = validateDocument({ ...everything, layers: [layer] });
      if (!r.ok) throw new Error(`${preset}: ${r.errors.join("; ")}`);
      expect(r.warnings).toEqual([]);
      expect(r.document.layers[0]).toEqual(layer);
    }
  });
});

describe("validation of new fields", () => {
  const one = (layer: Record<string, unknown>) => validateDocument({ layers: [layer] });

  it("clamps numbers to LIMITS", () => {
    const r = one({
      type: "image",
      src: "/x.png",
      vignette: 3,
      filter: { blur: 999, hueRotate: 400, grayscale: -1 },
      outline: { color: "#fff", width: 500 },
      mask: { shape: "ellipse", feather: 9999 },
    });
    if (!r.ok) throw new Error(r.errors.join());
    const l = r.document.layers[0];
    if (l.type !== "image") throw new Error("type");
    expect(l.vignette).toBe(1);
    expect(l.filter).toEqual({ blur: 100, hueRotate: 180, grayscale: 0 });
    expect(l.outline?.width).toBe(80);
    expect(l.mask?.feather).toBe(200);
    expect(r.warnings.length).toBeGreaterThan(0);
  });

  it("rejects wrong types", () => {
    expect(one({ type: "image", src: "/x.png", flipX: "yes" }).ok).toBe(false);
    expect(one({ type: "image", src: "/x.png", tint: { mode: "sepia", color: "#f00", amount: 1 } }).ok).toBe(false);
    expect(one({ type: "image", src: "/x.png", mask: { shape: "star" } }).ok).toBe(false);
    expect(one({ type: "image", src: "/x.png", mask: { shape: "polygon" } }).ok).toBe(false);
    expect(one({ type: "text", text: "a", highlights: "LOTUS" }).ok).toBe(false);
    expect(one({ type: "text", text: "a", highlights: [{ fill: "#f00" }] }).ok).toBe(false);
    expect(one({ type: "text", text: "a", autoFit: 1 }).ok).toBe(false);
    expect(one({ type: "rect", blendMode: "add" }).ok).toBe(false);
    expect(one({ type: "rect", gradient: { type: "linear", stops: [{ offset: 0, color: "#000" }] } }).ok).toBe(false);
  });

  it("validates polygon points", () => {
    expect(one({ type: "polygon" }).ok).toBe(false);
    expect(one({ type: "polygon", points: [[0, 0], [1, 1]] }).ok).toBe(false);
    expect(one({ type: "polygon", points: [[0, 0], [1, "a"], [0, 1]] }).ok).toBe(false);
    expect(one({ type: "polygon", points: [[0, 0], [1], [0, 1]] }).ok).toBe(false);
    const r = one({ type: "polygon", points: [[-0.5, 0], [1.5, 0], [0.5, 1]] });
    if (!r.ok) throw new Error(r.errors.join());
    const l = r.document.layers[0] as PolygonLayer;
    expect(l.points).toEqual([[0, 0], [1, 0], [0.5, 1]]);
    expect(l.width).toBe(240);
    expect(l.height).toBe(200);
    expect(l.fill).toBe("#facc15");
    expect(r.warnings.some((w) => /clamped/.test(w))).toBe(true);
  });

  it("normalize drops an unrepairable polygon but keeps the rest", () => {
    const doc = normalizeDocument({ layers: [{ type: "polygon", points: [] }, { type: "rect" }] });
    expect(doc.layers.map((l) => l.type)).toEqual(["rect"]);
  });
});

describe("text highlights and layout", () => {
  it("matches case-insensitively on word boundaries", () => {
    const text = "the Lotus, lotuses LOTUS";
    const s = matchHighlights(text, [{ text: "LOTUS", fill: "red" }]);
    const marked = [...text].filter((_, i) => s[i] === 0).join("");
    expect(marked).toBe("LotusLOTUS");
    expect(s[text.indexOf(",")]).toBe(-1);
  });

  it("matches phrases across spaces and words ending in punctuation", () => {
    const text = "you are an idiot. Lotus  Method\nwins";
    const s = matchHighlights(text, [
      { text: "idiot.", fill: "red" },
      { text: "lotus method", fill: "yellow" },
    ]);
    expect(s[text.indexOf(".")]).toBe(0);
    expect(s[text.indexOf("Method")]).toBe(1);
    expect(s[text.indexOf("wins")]).toBe(-1);
  });

  it("splits words into styled runs and wraps by words", () => {
    const measure = (s: string) => s.length * 10;
    const lines = layoutStyledText("THE LOTUS METHOD", [{ text: "lotus", fill: "red" }], 95, measure);
    expect(lines.map((l) => l.runs.map((r) => r.text).join(" "))).toEqual(["THE LOTUS", "METHOD"]);
    expect(lines[0].runs).toEqual([
      { text: "THE", style: -1, x: 0, width: 30 },
      { text: "LOTUS", style: 0, x: 40, width: 50 },
    ]);
    expect(lines[0].width).toBe(90);
  });

  it("splits a word partially covered by a highlight", () => {
    const lines = layoutStyledText("WOW!", [{ text: "wow", fill: "red" }], 1000, (s) => s.length);
    expect(lines[0].runs.map((r) => [r.text, r.style])).toEqual([
      ["WOW", 0],
      ["!", -1],
    ]);
  });

  it("keeps explicit and empty lines", () => {
    const lines = layoutStyledText("A\n\nB\n", undefined, 100, (s) => s.length);
    expect(lines.length).toBe(4);
  });

  it("autoFit shrinks until the text fits and never grows", () => {
    const layoutAt = (size: number) =>
      layoutStyledText("THE LOTUS METHOD", undefined, 400, (s) => s.length * size * 0.5);
    const size = fitFontSize(200, 4, 400, 120, 1, layoutAt);
    expect(size).toBeLessThan(200);
    const lines = layoutAt(size);
    expect(lines.every((l) => l.width <= 400.5)).toBe(true);
    expect((lines.length - 1) * size + size).toBeLessThanOrEqual(120.5);
    expect(fitFontSize(20, 4, 400, 120, 1, layoutAt)).toBe(20);
  });
});

describe("polygon hit testing", () => {
  it("point in polygon", () => {
    const tri: [number, number][] = [[0, 0], [1, 0], [0.5, 1]];
    expect(pointInPolygon(tri, 0.5, 0.2)).toBe(true);
    expect(pointInPolygon(tri, 0.05, 0.9)).toBe(false);
  });

  it("uses the shape, not the box, in the rotated frame", () => {
    const layer = createPolygon({ x: 0, y: 0, width: 200, height: 200, points: [[0, 0], [1, 0], [0.5, 1]] });
    expect(pointInLayer(layer, 100, 40)).toBe(true);
    expect(pointInLayer(layer, 10, 190)).toBe(false);
    const rotated = { ...layer, rotation: 180 };
    // Rotated 180°, the point of the triangle is at the top.
    expect(pointInLayer(rotated, 100, 160)).toBe(true);
    expect(pointInLayer(rotated, 10, 10)).toBe(false);
  });
});

describe("highlight rows being edited", () => {
  it("drops an empty highlight with a warning instead of failing validation", () => {
    const r = validateDocument({
      layers: [{ type: "text", text: "A", highlights: [{ text: "", fill: "#f00" }, { text: "A", fill: "#0f0" }] }],
    });
    if (!r.ok) throw new Error(r.errors.join());
    const l = r.document.layers[0];
    expect(l.type === "text" && l.highlights).toEqual([{ text: "A", fill: "#0f0" }]);
    expect(r.warnings.some((w) => /empty/.test(w))).toBe(true);
  });
});

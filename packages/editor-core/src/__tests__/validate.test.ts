import { describe, expect, it } from "vitest";
import { DOCUMENT_FORMAT_GUIDE } from "../guide";
import { normalizeDocument, validateDocument } from "../validate";

const good = {
  width: 1280,
  height: 720,
  background: "#111827",
  layers: [
    { id: "bg", type: "image", name: "BG", src: "/api/uploads/a.jpg", x: 0, y: 0, width: 1280, height: 720, rotation: 0, opacity: 1, visible: true, locked: false, fit: "cover", filter: { saturation: 1.2 } },
    { id: "ref", type: "image", src: "/api/uploads/r.jpg", role: "reference", opacity: 0.5 },
    { id: "bar", type: "rect", name: "Bar", x: 60, y: 470, width: 620, height: 170, rotation: -3, opacity: 1, visible: true, locked: false, fill: "#facc15", stroke: "transparent", strokeWidth: 0, radius: 24 },
    { id: "t", type: "text", name: "Headline", text: "HELLO\nWORLD", x: 80, y: 470, width: 600, height: 180, rotation: 0, opacity: 1, visible: true, locked: false, fontSize: 76, fontFamily: "DM Sans", fontWeight: 800, fill: "#fff", align: "left", stroke: "#000", strokeWidth: 10, lineHeight: 1.05, shadow: { color: "rgba(0,0,0,.6)", blur: 18, offsetX: 0, offsetY: 6 }, background: { fill: "#000", padding: 12, radius: 8 } },
  ],
};

describe("validateDocument", () => {
  it("accepts a good document unchanged", () => {
    const r = validateDocument(good);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.document.layers.map((l) => l.id)).toEqual(["bg", "ref", "bar", "t"]);
    expect(r.document.layers[0]).toEqual(good.layers[0]);
    expect(r.document.layers[3]).toEqual(good.layers[3]);
    expect(r.warnings).toEqual([]);
  });

  it("accepts a JSON string", () => {
    expect(validateDocument(JSON.stringify(good)).ok).toBe(true);
    expect(validateDocument("{nope").ok).toBe(false);
  });

  it("rejects non-objects and bad layers arrays", () => {
    expect(validateDocument(null)).toEqual({ ok: false, errors: ["document must be a JSON object"] });
    expect(validateDocument([]).ok).toBe(false);
    const r = validateDocument({ layers: {} });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]).toMatch(/layers must be an array/);
  });

  it("reports wrong field types with paths", () => {
    const r = validateDocument({
      layers: [
        { type: "rect", x: "10", visible: "yes" },
        { type: "text", text: "a", align: "middle", shadow: "big" },
      ],
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors).toEqual(
      expect.arrayContaining([
        expect.stringContaining("layers[0].x must be a finite number"),
        expect.stringContaining("layers[0].visible must be true or false"),
        expect.stringContaining("layers[1].align must be one of"),
        expect.stringContaining("layers[1].shadow must be an object"),
      ]),
    );
  });

  it("rejects unknown layer types and missing required fields", () => {
    const r = validateDocument({
      layers: [{ type: "video" }, { type: "image" }, { type: "text" }],
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors[0]).toMatch(/layers\[0\]\.type must be one of "image", "text", "rect", "ellipse"/);
    expect(r.errors.some((e) => e.includes("layers[1].src is required"))).toBe(true);
    expect(r.errors.some((e) => e.includes("layers[2].text is required"))).toBe(true);
  });

  it("defaults missing fields", () => {
    const r = validateDocument({ layers: [{ type: "rect" }, { type: "text", text: "Hi" }] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.document.width).toBe(1280);
    expect(r.document.height).toBe(720);
    expect(r.document.background).toBe("#0f172a");
    const [rect, text] = r.document.layers;
    expect(rect).toMatchObject({ type: "rect", x: 0, y: 0, width: 240, height: 160, rotation: 0, opacity: 1, visible: true, locked: false, strokeWidth: 0 });
    expect(rect.id).toMatch(/^rect_/);
    expect(text).toMatchObject({ fontSize: 48, fontWeight: 600, fontFamily: "DM Sans", align: "left", fill: "#ffffff" });
    expect("lineHeight" in text).toBe(false);
  });

  it("clamps, warns about unknown fonts/fields and fixes duplicate ids", () => {
    const r = validateDocument({
      layers: [
        { id: "x", type: "text", text: "a", fontSize: 1000, opacity: 2, fontFamily: "Comic Sans", foo: 1 },
        { id: "x", type: "rect", width: 0 },
      ],
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const [t, rect] = r.document.layers;
    expect(t).toMatchObject({ fontSize: 400, opacity: 1, fontFamily: "DM Sans" });
    expect("foo" in t).toBe(false);
    expect(rect.id).not.toBe("x");
    expect(rect.width).toBe(1);
    expect(r.warnings.length).toBeGreaterThanOrEqual(5);
  });

  it("normalizes rotation", () => {
    const r = validateDocument({ layers: [{ type: "rect", rotation: 270 }] });
    expect(r.ok && r.document.layers[0].rotation).toBe(-90);
  });
});

describe("normalizeDocument", () => {
  it("repairs what it can and drops the rest", () => {
    const d = normalizeDocument({
      layers: [{ type: "rect", x: "oops" }, { type: "video" }, { type: "image" }, "junk"],
    });
    expect(d.layers).toHaveLength(1);
    expect(d.layers[0]).toMatchObject({ type: "rect", x: 0 });
  });

  it("falls back to an empty document", () => {
    expect(normalizeDocument(42)).toEqual({ width: 1280, height: 720, background: "#0f172a", layers: [] });
  });
});

describe("DOCUMENT_FORMAT_GUIDE", () => {
  it("documents the key facts and its example validates", () => {
    expect(DOCUMENT_FORMAT_GUIDE).toContain("1280×720");
    expect(DOCUMENT_FORMAT_GUIDE).toContain("bottom → top");
    const example = DOCUMENT_FORMAT_GUIDE.split("## Example")[1].split("```json")[1].split("```")[0];
    const r = validateDocument(JSON.parse(example));
    expect(r.ok).toBe(true);
  });
});

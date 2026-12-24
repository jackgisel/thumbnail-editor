import { describe, expect, it } from "vitest";
import { buildFtsQuery } from "../lib/fts";
import { extractJsonObject } from "../lib/json-extract";
import { normalizeAnalysis, normalizeHexColor, normalizeTags } from "../lib/analysis";
import { decodeCursor, encodeCursor } from "../lib/cursor";
import { sniffImageType, toBase64 } from "../lib/images";

describe("buildFtsQuery", () => {
  it("quotes every token and prefixes the last", () => {
    expect(buildFtsQuery("shocked face")).toBe('"shocked" "face"*');
  });
  it("neutralises FTS operators and quotes", () => {
    const q = buildFtsQuery('"before" OR NEAR(* x:y');
    expect(q).toBe('"before" "OR" "NEAR" "x" "y"*');
  });
  it("returns null for input without searchable characters", () => {
    expect(buildFtsQuery("  ()*: ")).toBeNull();
  });
  it("caps the number of tokens", () => {
    expect(buildFtsQuery("a b c d e", 2)).toBe('"a" "b"*');
  });
});

describe("extractJsonObject", () => {
  it("parses a bare object", () => {
    expect(extractJsonObject('{"a":1}')).toEqual({ a: 1 });
  });
  it("finds an object inside prose and code fences", () => {
    expect(extractJsonObject('Sure!\n```json\n{"tags":["x"]}\n```\nDone')).toEqual({ tags: ["x"] });
  });
  it("returns null when nothing parses", () => {
    expect(extractJsonObject("no json here")).toBeNull();
  });
});

describe("analysis normalisation", () => {
  it("normalises hex colors", () => {
    expect(normalizeHexColor("#ABCDEF")).toBe("#abcdef");
    expect(normalizeHexColor("not a color")).toBeNull();
  });
  it("dedupes and trims tags", () => {
    const tags = normalizeTags([" Face ", "face", "", 42, "big text"]);
    expect(tags).toContain("face");
    expect(tags).toContain("big text");
    expect(tags.filter((t) => t === "face")).toHaveLength(1);
  });
  it("rejects non-objects and fills defaults", () => {
    expect(normalizeAnalysis("nope")).toBeNull();
    const a = normalizeAnalysis({ description: "A face", tags: ["face"], colors: ["#fff000", "nope"] });
    expect(a?.description).toBe("A face");
    expect(a?.colors).toEqual(["#fff000"]);
    expect(typeof a?.recreate).toBe("string");
  });
});

describe("cursor", () => {
  it("round-trips and rejects garbage", () => {
    const c = decodeCursor(encodeCursor({ kind: "keyset", createdAt: "2026-12-05T00:00:00.000Z", id: "abc" }));
    expect(c).toMatchObject({ id: "abc" });
    expect(decodeCursor("%%%garbage")).toBeNull();
    expect(decodeCursor(undefined)).toBeNull();
  });
});

const pad = (head: number[]) => {
  const out = new Uint8Array(16);
  out.set(head);
  return out;
};

describe("images", () => {
  it("sniffs PNG/JPEG signatures", () => {
    expect(sniffImageType(pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("image/png");
    expect(sniffImageType(pad([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffImageType(new Uint8Array([1, 2, 3]))).toBeNull();
  });
  it("base64-encodes bytes", () => {
    expect(toBase64(new TextEncoder().encode("hi"))).toBe("aGk=");
  });
});

describe("extractPalette", () => {
  it("returns dominant distinct colors, most common first", async () => {
    const { extractPalette } = await import("../../shared/palette");
    const px: number[] = [];
    for (let i = 0; i < 70; i += 1) px.push(0x1d, 0x4e, 0xd8, 255); // blue
    for (let i = 0; i < 25; i += 1) px.push(0xef, 0x44, 0x44, 255); // red
    for (let i = 0; i < 5; i += 1) px.push(0x1e, 0x4f, 0xd9, 255); // near-blue, merged
    for (let i = 0; i < 5; i += 1) px.push(0, 0, 0, 0); // transparent, ignored
    expect(extractPalette(px)).toEqual(["#1d4ed8", "#ef4444"]);
  });
});

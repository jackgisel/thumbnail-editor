import { describe, expect, it } from "vitest";
import { validateDocument, type Layer, type TextLayer } from "@thumbnail-editor/editor-core/schema";
import { ARCHETYPES, compileArchetype } from "../archetypes";
import { BADGE_ZONE } from "../archetypes/calibration";
import { facesInDocument, intersect } from "../geometry";
import { textBounds } from "../text";
import { ARCHETYPE_IDS, type ArchetypeId, type PhotoMeta, type Slots } from "../types";

const face = (x: number, y: number, w: number, h: number) => ({ label: "face", x, y, width: w, height: h });
const person = (x: number, y: number, w: number, h: number) => ({ label: "person", x, y, width: w, height: h });

/** Photo fixtures covering the shapes the library produces. */
const P = {
  portraitCutout: {
    id: "portrait-cutout",
    url: "/api/photos/portrait-cutout/original",
    width: 1200,
    height: 1600,
    subjects: [face(0.36, 0.14, 0.28, 0.21), person(0.08, 0.05, 0.84, 0.95)],
    cutoutUrl: "/api/photos/portrait-cutout/cutout",
    cutoutBox: { label: "cutout", x: 0.08, y: 0.05, width: 0.84, height: 0.95 },
    expression: "shocked",
  },
  landscapeFace: {
    id: "landscape-face",
    url: "/api/photos/landscape-face/original",
    width: 1920,
    height: 1080,
    subjects: [face(0.55, 0.18, 0.12, 0.24), person(0.4, 0.08, 0.4, 0.92)],
    cutoutUrl: null,
    cutoutBox: null,
  },
  landscapeFaceCutout: {
    id: "landscape-face-cutout",
    url: "/api/photos/landscape-face-cutout/original",
    width: 1600,
    height: 1000,
    subjects: [face(0.2, 0.2, 0.15, 0.3)],
    cutoutUrl: "/api/photos/landscape-face-cutout/cutout",
    cutoutBox: { label: "cutout", x: 0.05, y: 0.1, width: 0.45, height: 0.9 },
  },
  closeup: {
    id: "closeup",
    url: "/api/photos/closeup/original",
    width: 1000,
    height: 1000,
    subjects: [face(0.2, 0.15, 0.6, 0.7)],
    cutoutUrl: "/api/photos/closeup/cutout",
    cutoutBox: { label: "cutout", x: 0.1, y: 0.05, width: 0.8, height: 0.95 },
  },
  scene: { id: "scene", url: "/api/photos/scene/original", width: 1600, height: 1067, subjects: [] },
  scene2: { id: "scene2", url: "/api/photos/scene2/original", width: 800, height: 1200, subjects: [] },
  unknownSize: { id: "unknown", url: "/api/uploads/x.jpg", width: null, height: null },
  personOnly: {
    id: "person-only",
    url: "/api/photos/person-only/original",
    width: 1500,
    height: 1000,
    subjects: [person(0.3, 0.1, 0.35, 0.9)],
    cutoutUrl: "/api/photos/person-only/cutout",
    cutoutBox: { label: "cutout", x: 0.3, y: 0.1, width: 0.35, height: 0.9 },
  },
} satisfies Record<string, PhotoMeta>;

const SETS: Record<string, PhotoMeta[]> = {
  "cutouts+faces": [P.portraitCutout, P.landscapeFaceCutout, P.scene, P.scene2],
  "faces, no cutouts": [P.landscapeFace, { ...P.portraitCutout, id: "pc-nocut", cutoutUrl: null, cutoutBox: null }, P.scene, P.scene2],
  "no faces": [P.scene, P.scene2, P.unknownSize],
  "closeup + person only": [P.closeup, P.personOnly, P.scene],
  "single photo": [P.landscapeFace],
  "no photos": [],
};

function slotsFor(id: ArchetypeId, photos: PhotoMeta[]): Slots {
  const spec = ARCHETYPES[id];
  const assigned: Record<string, string> = {};
  spec.photoSlots.forEach((s, i) => {
    if (photos[i]) assigned[s.key] = photos[i].id;
  });
  return {
    headline: id === "subject-labels" ? "" : id === "dramatic-duo" ? "$65B" : "You're an idiot.",
    accentWords: ["idiot."],
    accentColor: "yellow",
    secondary: id === "dramatic-duo" ? "GONE." : id === "inset-quote" ? "HE'S AN ARAB" : id === "sticker-cutout" ? "idiot" : undefined,
    labels: id === "subject-labels" ? ["OPEN", "CLOSED"] : undefined,
    labelColors: id === "subject-labels" ? ["green", "red"] : undefined,
    photos: assigned,
    tone: "shock",
  };
}

const STYLE_KEYS = ["blendMode", "flipX", "tint", "mask", "outline", "shadow", "vignette", "gradient", "highlights", "autoFit", "points", "photoId", "filter", "crop"];

function styling(layers: Layer[]) {
  return layers.map((l) => Object.fromEntries(STYLE_KEYS.filter((k) => k in l).map((k) => [k, (l as unknown as Record<string, unknown>)[k]])));
}

/**
 * A face filling 70% of a square photo cannot avoid a full-bleed headline:
 * these layouts are for scenes, and the planner ranks them low for close-ups.
 */
const IMPOSSIBLE_OVERLAP = new Set(["three-panel/closeup + person only", "poster-text/closeup + person only"]);

describe.each(ARCHETYPE_IDS)("archetype %s", (id) => {
  describe.each(Object.entries(SETS))("with %s", (name, photos) => {
    const doc = compileArchetype(id, slotsFor(id, photos), photos);

    it("compiles to a valid 1280×720 document", () => {
      expect(doc.width).toBe(1280);
      expect(doc.height).toBe(720);
      const res = validateDocument(doc);
      if (!res.ok) throw new Error(res.errors.join("\n"));
      expect(res.ok).toBe(true);
      for (const l of doc.layers) {
        for (const k of ["x", "y", "width", "height"] as const) expect(Number.isFinite(l[k])).toBe(true);
        if (l.type === "text") {
          expect(l.fontSize).toBeGreaterThanOrEqual(4);
          expect(l.fontSize).toBeLessThanOrEqual(400);
        }
        if (l.type === "image") {
          expect(l.src.startsWith("data:")).toBe(false);
          if (l.crop) {
            expect(l.crop.x).toBeGreaterThanOrEqual(0);
            expect(l.crop.x + l.crop.width).toBeLessThanOrEqual(1.0001);
            expect(l.crop.y + l.crop.height).toBeLessThanOrEqual(1.0001);
          }
        }
      }
    });

    it("survives validation without losing styling", () => {
      const res = validateDocument(doc);
      expect(res.ok).toBe(true);
      if (res.ok) expect(styling(res.document.layers)).toEqual(styling(doc.layers));
    });

    it.skipIf(IMPOSSIBLE_OVERLAP.has(`${id}/${name}`))("keeps faces out from under the headline", () => {
      const faces = facesInDocument(doc.layers, photos);
      // Text drawn under a cutout (title-behind) is meant to be overlapped; it has its own test.
      const firstCutout = doc.layers.findIndex((l) => l.type === "image" && l.name === "Subject" && !!l.crop && /cutout/.test(l.src));
      const texts = doc.layers.filter((l, i): l is TextLayer => l.type === "text" && !/name tag/i.test(l.name) && !(firstCutout >= 0 && i < firstCutout));
      for (const t of texts) {
        const b = textBounds(t);
        for (const f of faces) {
          const hit = intersect(b, f);
          // Allow a sliver (chin/hair) but never a real overlap.
          const frac = hit ? (hit.width * hit.height) / (f.width * f.height) : 0;
          expect(frac, `${t.name} covers ${Math.round(frac * 100)}% of a face`).toBeLessThan(0.08);
        }
      }
    });

    it("keeps text clear of the video-length badge", () => {
      for (const headline of [undefined, "Nobody expected this to happen", "IT'S OVER"]) {
        const d = headline ? compileArchetype(id, { ...slotsFor(id, photos), headline }, photos) : doc;
        for (const t of d.layers.filter((l): l is TextLayer => l.type === "text")) {
          const hit = intersect(textBounds(t), BADGE_ZONE);
          expect(hit, `${t.name} "${t.text}" sits under the badge`).toBeNull();
        }
      }
    });

    it("keeps text on the canvas", () => {
      for (const t of doc.layers.filter((l): l is TextLayer => l.type === "text")) {
        const b = textBounds(t);
        expect(b.x).toBeGreaterThanOrEqual(-1);
        expect(b.y).toBeGreaterThanOrEqual(-1);
        expect(b.x + b.width).toBeLessThanOrEqual(1281);
        expect(b.y + b.height).toBeLessThanOrEqual(721);
      }
    });
  });
});

describe("face-dominant placement", () => {
  it("sizes the face-text face to roughly 35–55% of the canvas height", () => {
    const doc = compileArchetype("face-text", slotsFor("face-text", [P.portraitCutout]), [P.portraitCutout]);
    const [f] = facesInDocument(doc.layers, [P.portraitCutout]);
    expect(f.height / 720).toBeGreaterThan(0.35);
    expect(f.height / 720).toBeLessThan(0.56);
  });

  it("flips the subject when the tweak asks for it", () => {
    const slots = slotsFor("face-text", [P.portraitCutout]);
    slots.tweaks = { flip: { subject: true } };
    const doc = compileArchetype("face-text", slots, [P.portraitCutout]);
    const img = doc.layers.find((l) => l.type === "image" && l.photoId === P.portraitCutout.id);
    expect(img && img.type === "image" && img.flipX).toBe(true);
    const [f] = facesInDocument(doc.layers, [P.portraitCutout]);
    // Face still lands on the left third.
    expect(f.x + f.width / 2).toBeLessThan(640);
  });

  it("puts the subject on the right when asked, with text on the left", () => {
    const slots = { ...slotsFor("face-text", [P.portraitCutout]), side: "right" as const };
    const doc = compileArchetype("face-text", slots, [P.portraitCutout]);
    const [f] = facesInDocument(doc.layers, [P.portraitCutout]);
    const t = doc.layers.find((l): l is TextLayer => l.type === "text")!;
    expect(f.x).toBeGreaterThan(640);
    expect(textBounds(t).x + textBounds(t).width).toBeLessThan(f.x);
  });
});

describe("headline styling", () => {
  it("colors accent words and uses heavy outline + shadow", () => {
    const doc = compileArchetype("face-text", slotsFor("face-text", [P.portraitCutout]), [P.portraitCutout]);
    const t = doc.layers.find((l): l is TextLayer => l.type === "text")!;
    expect(t.highlights).toEqual([{ text: "idiot.", fill: "#FFD400" }]);
    expect(t.strokeWidth).toBeGreaterThanOrEqual(6);
    expect(t.strokeWidth).toBeLessThanOrEqual(14);
    expect(t.shadow).toBeTruthy();
    expect(t.autoFit).toBe(true);
  });

  it("three-panel defaults to per-word colors", () => {
    const photos = [P.scene, P.scene2, P.landscapeFace];
    const doc = compileArchetype("three-panel", { ...slotsFor("three-panel", photos), headline: "The Lotus Method", accentWords: [] }, photos);
    const t = doc.layers.find((l): l is TextLayer => l.type === "text")!;
    expect(t.text).toBe("THE LOTUS METHOD");
    expect(t.highlights?.map((h) => h.fill)).toEqual(["#E11D2E", "#FFD400"]);
  });
});

describe("designed backdrops", () => {
  it("shows a grid backdrop sharp and unchanged, but still dims a scene photo", () => {
    const grid: PhotoMeta = { id: "grid", url: "/api/photos/grid/original", width: 1920, height: 1080, subjects: [], tags: ["background", "grid", "backdrop"] };
    const scene: PhotoMeta = { ...grid, id: "street", url: "/api/photos/street/original", tags: ["city"] };
    for (const bg of [grid, scene]) {
      const photos = [P.portraitCutout, bg];
      const doc = compileArchetype("face-text", { headline: "IT'S OVER", photos: { subject: P.portraitCutout.id, background: bg.id }, tone: "shock" }, photos);
      const layer = doc.layers.find((l) => l.type === "image" && l.photoId === bg.id);
      expect(layer && layer.type === "image").toBe(true);
      if (layer?.type !== "image") continue;
      if (bg === grid) expect(layer.filter ?? {}).toEqual({});
      else expect(layer.filter?.blur).toBeGreaterThan(0);
    }
  });
});

describe("title-behind", () => {
  const photos = [P.portraitCutout];
  const doc = compileArchetype("title-behind", { headline: "Anthropic", secondary: "It's over...", photos: { subject: P.portraitCutout.id }, tone: "serious" }, photos);
  const idx = (name: string) => doc.layers.findIndex((l) => l.name === name);

  it("draws the word under the head and the verdict over everything", () => {
    expect(idx("Title")).toBeGreaterThanOrEqual(0);
    expect(idx("Title")).toBeLessThan(idx("Subject"));
    expect(idx("Verdict")).toBeGreaterThan(idx("Subject"));
  });

  it("lets the head cover only the bottom of the word, never the face", () => {
    const [face] = facesInDocument(doc.layers, photos);
    const word = textBounds(doc.layers[idx("Title")] as TextLayer);
    expect(face).toBeDefined();
    expect(word.y + word.height).toBeLessThan(face.y + face.height * 0.3);
    expect(word.y + word.height).toBeGreaterThan(face.y);
  });
});

describe("series-poster", () => {
  it("keeps the year, name and subtitle in measured order with the photo in black and white", () => {
    const photos = [P.scene];
    const doc = compileArchetype("series-poster", { headline: "Audie Murphy", kicker: "1945", secondary: "Farm boy turned hero", photos: { image: P.scene.id }, tone: "serious" }, photos);
    const t = (n: string) => textBounds(doc.layers.find((l) => l.name === n) as TextLayer);
    expect(t("Year").y + t("Year").height).toBeLessThan(t("Name").y);
    expect(t("Name").y + t("Name").height).toBeLessThan(t("Subtitle").y);
    expect((doc.layers.find((l) => l.name === "Name") as TextLayer).text).toBe("AUDIE MURPHY");
    const bg = doc.layers.find((l) => l.type === "image");
    expect(bg?.type === "image" && bg.filter?.saturation).toBe(0);
  });
});

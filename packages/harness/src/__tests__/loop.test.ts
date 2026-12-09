import { describe, expect, it } from "vitest";
import { validateDocument } from "@thumbnail-editor/editor-core/schema";
import { generateThumbnails, HarnessAborted } from "../loop";
import type { AiChatRequest, AiChatResponse, HarnessAdapters, PhotoMeta, ProgressEvent } from "../types";

const face = (x: number, y: number, w: number, h: number) => ({ label: "face", x, y, width: w, height: h });

const photo = (id: string, extra: Partial<PhotoMeta> = {}): PhotoMeta => ({
  id,
  url: `/api/photos/${id}/original`,
  width: 1200,
  height: 1600,
  title: id,
  subjects: [face(0.36, 0.14, 0.28, 0.21)],
  cutoutUrl: `/api/photos/${id}/cutout`,
  cutoutBox: { label: "cutout", x: 0.08, y: 0.05, width: 0.84, height: 0.95 },
  ...extra,
});

const LIBRARY: PhotoMeta[] = [
  photo("calm", { expression: "neutral", description: "a calm man" }),
  photo("shocked", { expression: "shocked", description: "man with mouth open" }),
  photo("angry", { expression: "angry", description: "man yelling" }),
  photo("diner", { subjects: [], cutoutUrl: null, cutoutBox: null, width: 1600, height: 1000, description: "a diner at night" }),
  photo("food", { subjects: [], cutoutUrl: null, cutoutBox: null, width: 1600, height: 1000, description: "a plate of food" }),
];

const PLAN = {
  concepts: [
    { archetype: "face-text", headline: "NEVER AGAIN", accentWords: ["NEVER"], accentColor: "yellow", tone: "shock", photos: [{ slot: "subject", photoId: "calm" }] },
    { archetype: "versus-split", headline: "TOTAL DISASTER", tone: "shock", photos: [{ slot: "left", photoId: "diner" }, { slot: "right", photoId: "food" }] },
    { archetype: "subject-labels", labels: ["FOOD", "OWNER"], tone: "shock", photos: [] },
  ],
};

interface Fake {
  adapters: HarnessAdapters;
  calls: AiChatRequest[];
  searches: string[];
}

/** Adapters with a scripted planner and a critic that always asks for the same layout and headline. */
function fake(opts: { planner?: (req: AiChatRequest) => AiChatResponse; critic?: (req: AiChatRequest) => AiChatResponse } = {}): Fake {
  const calls: AiChatRequest[] = [];
  const searches: string[] = [];
  const critic =
    opts.critic ??
    (() => ({
      model: "critic",
      text: "",
      json: {
        readText: "TOTAL DISASTER",
        scores: { readability: 8, focus: 3, contrast: 6, emotion: 3, titleSynergy: 6 },
        notes: "No focal point.",
        fixes: [{ type: "change_archetype", value: "face-text", reason: "one face" }, { type: "headline", value: "TOTAL DISASTER", reason: "punchier" }],
      },
    }));
  const planner = opts.planner ?? (() => ({ model: "planner", text: JSON.stringify(PLAN), json: null }));
  return {
    calls,
    searches,
    adapters: {
      llm: {
        chat: async (req) => {
          calls.push(req);
          return req.role === "vision" ? critic(req) : planner(req);
        },
      },
      photos: {
        search: async (q) => {
          searches.push(q);
          return LIBRARY.filter((p) => `${p.id} ${p.expression ?? ""} ${p.description ?? ""}`.toLowerCase().includes(q.toLowerCase().split(/\s+/)[0]));
        },
        get: async (id) => LIBRARY.find((p) => p.id === id) ?? null,
      },
      render: async () => "data:image/jpeg;base64,AAAA",
    },
  };
}

describe("generateThumbnails", () => {
  it("plans, composes, critiques and returns valid ranked documents", async () => {
    const f = fake();
    const events: ProgressEvent[] = [];
    const out = await generateThumbnails({ videoTitle: "I ate at the worst diner" }, f.adapters, { onProgress: (e) => events.push(e), maxRounds: 1 });
    expect(out).toHaveLength(3);
    for (const v of out) {
      expect(validateDocument(v.document).ok).toBe(true);
      expect(JSON.stringify(v.document)).not.toContain("data:");
      expect(v.score).not.toBeNull();
    }
    expect(events.at(-1)?.stage).toBe("done");
    expect(f.calls.filter((c) => c.role === "vision")).toHaveLength(3);
  });

  it("shows the named person, not a stand-in the planner picked", async () => {
    const son = photo("son-portrait", { title: "Masayoshi Son speaking", expression: "serious" });
    const meets = photo("son-meets", { title: "SoftBank CEO Masayoshi Son meets PM Modi", expression: "smiling" });
    const f = fake({
      planner: () => ({
        model: "p",
        text: JSON.stringify({
          concepts: [{ archetype: "face-text", headline: "IT FAILED", tone: "serious", photos: [{ slot: "subject", subject: "Masayoshi Son", photoId: "shocked", query: "Masayoshi Son serious face" }] }],
        }),
        json: null,
      }),
    });
    const searches: string[] = [];
    const adapters: HarnessAdapters = {
      ...f.adapters,
      render: undefined,
      photos: {
        ...f.adapters.photos,
        search: async (q) => {
          searches.push(q);
          return /masayoshi son/i.test(q) ? [meets, son] : [];
        },
      },
    };
    const [v] = await generateThumbnails({ videoTitle: "SoftBank's big bet" }, adapters, { variants: 1, candidatePhotos: LIBRARY });
    expect(searches).toContain("Masayoshi Son");
    expect(JSON.stringify(v.document)).toContain("son-portrait");
    expect(JSON.stringify(v.document)).not.toContain("/api/photos/shocked/");
  });

  it("keeps the named person when the critic asks for a different photo or layout", async () => {
    const t1 = photo("taffer-1", { title: "Jon Taffer at a bar", expression: "neutral" });
    const t2 = photo("taffer-2", { title: "Jon Taffer yelling", expression: "angry" });
    for (const fixes of [
      [{ type: "change_photo", value: "a shocked face", reason: "more emotion" }],
      [{ type: "change_archetype", value: "inset-quote", reason: "one face" }],
    ]) {
      const f = fake({
        planner: () => ({
          model: "p",
          text: JSON.stringify({
            concepts: [{ archetype: "face-text", headline: "YOU'RE DONE", tone: "shock", photos: [{ slot: "subject", subject: "Jon Taffer", photoId: "taffer-1" }] }],
          }),
          json: null,
        }),
        critic: () => ({
          model: "critic",
          text: "",
          json: { readText: "YOU'RE DONE", scores: { readability: 7, focus: 5, contrast: 6, emotion: 3, titleSynergy: 6 }, notes: "flat", fixes },
        }),
      });
      const adapters: HarnessAdapters = {
        ...f.adapters,
        photos: {
          ...f.adapters.photos,
          search: async (q) => (/taffer/i.test(q) ? [t1, t2] : LIBRARY.filter((p) => q.toLowerCase().includes(p.expression ?? "#"))),
          get: async (id) => [t1, t2, ...LIBRARY].find((p) => p.id === id) ?? null,
        },
      };
      const [v] = await generateThumbnails({ videoTitle: "Bar Rescue" }, adapters, { variants: 1, maxRounds: 2, candidatePhotos: [t1, ...LIBRARY] });
      const ids = Object.values(v.slots.photos);
      expect(ids.some((id) => id.startsWith("taffer"))).toBe(true);
      for (const generic of ["shocked", "angry", "calm"]) expect(ids).not.toContain(generic);
    }
  });

  it("never uses a named person as a generic face for a video about something else", async () => {
    const altman = photo("altman", { title: "Sam Altman TechCrunch SF 2019 (cropped)", expression: "shocked", source: "web" });
    const f = fake({
      planner: () => ({
        model: "p",
        text: JSON.stringify({ concepts: [{ archetype: "face-text", headline: "IT'S OVER", tone: "shock", photos: [{ slot: "subject", photoId: "altman" }] }] }),
        json: null,
      }),
    });
    const adapters: HarnessAdapters = { ...f.adapters, render: undefined };
    const [v] = await generateThumbnails({ videoTitle: "AI replaced junior developers" }, adapters, { variants: 1, candidatePhotos: [altman, ...LIBRARY] });
    expect(v.slots.photos.subject).not.toBe("altman");
    const [w] = await generateThumbnails({ videoTitle: "Sam Altman got fired" }, adapters, { variants: 1, candidatePhotos: [altman, ...LIBRARY] });
    expect(w.slots.photos.subject).toBe("altman");
    // With no other face at all, the slot stays empty rather than showing him (checked in the rendered document).
    const only: HarnessAdapters = { ...adapters, photos: { ...adapters.photos, search: async () => [altman] } };
    const [x] = await generateThumbnails({ videoTitle: "AI replaced junior developers" }, only, { variants: 1, candidatePhotos: [altman] });
    expect(JSON.stringify(x.document)).not.toContain("/api/photos/altman/");
    // The creator's own upload with a name in its title is theirs to use.
    const own = photo("own", { title: "Sam Altman TechCrunch SF 2019 (cropped)", expression: "shocked", source: "upload" });
    const [y] = await generateThumbnails({ videoTitle: "AI replaced junior developers" }, { ...adapters, photos: { ...adapters.photos, search: async () => [own] } }, { variants: 1, candidatePhotos: [own] });
    expect(JSON.stringify(y.document)).toContain("/api/photos/own/");
  });

  it("never trades the creator's own frames for a stock face when the critic wants a new photo", async () => {
    const own1 = photo("frame-1", { title: "my clip @ 0:18", expression: "neutral", source: "upload", tags: ["video-frame"] });
    const own2 = photo("frame-2", { title: "my clip @ 2:45", expression: "smiling", source: "upload", tags: ["video-frame"] });
    const f = fake({
      planner: () => ({
        model: "p",
        text: JSON.stringify({ concepts: [{ archetype: "face-text", headline: "TOTAL WASTE?", tone: "shock", photos: [{ slot: "subject", photoId: "frame-1" }] }] }),
        json: null,
      }),
      critic: () => ({
        model: "critic",
        text: "",
        json: { readText: "TOTAL WASTE?", scores: { readability: 7, focus: 5, contrast: 4, emotion: 3, titleSynergy: 6 }, notes: "looks like a webcam screenshot", fixes: [{ type: "change_photo", value: "a shocked face", reason: "more emotion" }] },
      }),
    });
    const adapters: HarnessAdapters = { ...f.adapters, photos: { ...f.adapters.photos, get: async (id) => [own1, own2, ...LIBRARY].find((p) => p.id === id) ?? null } };
    const [v] = await generateThumbnails({ videoTitle: "I tested every AI thumbnail tool", mustUsePhotoIds: ["frame-1", "frame-2"] }, adapters, { variants: 1, maxRounds: 2 });
    expect(["frame-1", "frame-2"]).toContain(v.slots.photos.subject);
    for (const stock of ["shocked", "angry", "calm"]) expect(JSON.stringify(v.document)).not.toContain(`/api/photos/${stock}/`);
  });

  it("still fills a required slot from a Title Case generic query", async () => {
    const f = fake({
      planner: () => ({
        model: "p",
        text: JSON.stringify({ concepts: [{ archetype: "poster-text", headline: "OIL IS DONE", tone: "serious", photos: [{ slot: "image", query: "Burning Diner At Night" }] }] }),
        json: null,
      }),
    });
    const [v] = await generateThumbnails({ videoTitle: "Oil prices crash" }, { ...f.adapters, render: undefined }, { variants: 1, candidatePhotos: LIBRARY });
    expect(v.slots.photos.image).toBeTruthy();
  });

  it("finds expressive faces when the title search only finds scenes", async () => {
    const f = fake();
    await generateThumbnails({ videoTitle: "diner" }, f.adapters, { maxRounds: 1 });
    expect(f.searches).toContain("shocked");
  });

  it("prefers a face whose expression fits the tone", async () => {
    const f = fake({
      planner: () => ({
        model: "p",
        text: JSON.stringify({ concepts: [{ archetype: "face-text", headline: "IT FAILED", tone: "shock", photos: [] }] }),
        json: null,
      }),
    });
    const [v] = await generateThumbnails({ videoTitle: "x" }, { ...f.adapters, render: undefined }, { variants: 1, candidatePhotos: LIBRARY });
    expect(v.slots.photos.subject).not.toBe("calm");
  });

  it("keeps layouts and headlines distinct when the critic asks every variant for the same change", async () => {
    const f = fake();
    const out = await generateThumbnails({ videoTitle: "I ate at the worst diner" }, f.adapters, { maxRounds: 2 });
    const archetypes = out.map((v) => v.archetype);
    expect(new Set(archetypes).size).toBe(archetypes.length);
    const heads = out.map((v) => v.concept.headline.toUpperCase()).filter(Boolean);
    expect(new Set(heads).size).toBe(heads.length);
  });

  it("falls back to deterministic concepts when the planner keeps failing", async () => {
    const f = fake({ planner: () => ({ model: "p", text: "sorry, I can't", json: null }) });
    const out = await generateThumbnails({ videoTitle: "My big announcement today" }, { ...f.adapters, render: undefined }, { variants: 2 });
    expect(out).toHaveLength(2);
    for (const v of out) {
      expect(validateDocument(v.document).ok).toBe(true);
      expect(v.concept.headline.length).toBeGreaterThan(0);
    }
  });

  it("never returns a draft with nothing to read", async () => {
    const f = fake({
      planner: () => ({
        model: "p",
        text: JSON.stringify({
          concepts: [
            { archetype: "subject-labels", labels: [], tone: "shock", photos: [] },
            { archetype: "dramatic-duo", headline: "", tone: "serious", photos: [] },
          ],
        }),
        json: null,
      }),
    });
    const out = await generateThumbnails({ videoTitle: "I ate at the worst rated restaurant" }, f.adapters, { variants: 2, maxRounds: 2, candidatePhotos: LIBRARY });
    for (const v of out) {
      const text = v.document.layers.filter((l) => l.type === "text").map((l) => (l as { text: string }).text.trim());
      expect(text.join("").length, v.archetype).toBeGreaterThan(0);
    }
    expect(out.map((v) => v.archetype)).not.toContain("subject-labels");
  });

  it("stops when aborted", async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    await expect(generateThumbnails({ videoTitle: "x" }, fake().adapters, { signal: ctrl.signal })).rejects.toBeInstanceOf(HarnessAborted);
  });

  it("reverts a revision that scores worse", async () => {
    let n = 0;
    const f = fake({
      critic: () => {
        n++;
        const good = n <= 3;
        return {
          model: "c",
          text: "",
          json: {
            readText: "X",
            scores: { readability: good ? 7 : 2, focus: good ? 7 : 2, contrast: 7, emotion: 7, titleSynergy: 7 },
            notes: good ? "ok" : "worse",
            fixes: [{ type: "enlarge_subject", reason: "bigger" }],
          },
        };
      },
    });
    const out = await generateThumbnails({ videoTitle: "x" }, f.adapters, { maxRounds: 2, candidatePhotos: LIBRARY });
    for (const v of out) {
      expect(v.critiques.at(-2)?.notes.startsWith("[reverted]")).toBe(true);
      expect(v.critiques.at(-1)?.overall).toBe(v.score);
      expect(v.score).toBeGreaterThan(5);
    }
  });
});

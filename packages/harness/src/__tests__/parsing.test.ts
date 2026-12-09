import { describe, expect, it } from "vitest";
import { parseCritique, readMatch } from "../critique";
import { applyFixes, deriveFixes, mergeFixes, toSlots } from "../fixes";
import { extractJson } from "../json";
import { cleanHeadline, parsePlan, toAccent } from "../plan";
import type { Concept, Critique, PhotoMeta } from "../types";

const photos: PhotoMeta[] = [
  { id: "p1", url: "/a", width: 1200, height: 1600, subjects: [{ label: "face", x: 0.3, y: 0.1, width: 0.3, height: 0.2 }], cutoutUrl: "/c", cutoutBox: { label: "cutout", x: 0, y: 0, width: 1, height: 1 }, expression: "shocked" },
  { id: "p2", url: "/b", width: 1600, height: 900, subjects: [{ label: "face", x: 0.5, y: 0.2, width: 0.1, height: 0.2 }] },
  { id: "p3", url: "/c", width: 1600, height: 900, subjects: [] },
];

describe("extractJson", () => {
  it("handles fences, prose, trailing commas, smart quotes and truncation", () => {
    expect(extractJson('Sure! ```json\n{"a": 1,}\n``` hope that helps')).toEqual({ a: 1 });
    expect(extractJson("Here: {“a”: “b”}")).toEqual({ a: "b" });
    expect(extractJson("{a: 'x', b: True}")).toEqual({ a: "x", b: true });
    expect(extractJson('<think>hmm {"no": 1}</think>{"yes": 2}')).toEqual({ yes: 2 });
    expect(extractJson('{"concepts": [{"archetype": "face-text", "headline": "IT FAI')).toEqual({ concepts: [{ archetype: "face-text", headline: "IT FAI" }] });
    expect(extractJson('[{"a":1}]')).toEqual({ items: [{ a: 1 }] });
    expect(extractJson("no json here")).toBeNull();
    expect(extractJson('"{\\"a\\":1}"')).toEqual({ a: 1 });
  });
});

describe("parsePlan", () => {
  it("normalizes messy concepts and forces distinct archetypes", () => {
    const reply = `Okay here are the plans:
    {"concepts": [
      {"archetype": "Face Text", "headline": "\\"it failed so badly today friends\\"", "accentWords": ["failed", "nope"], "accentColor": "#ff0000", "tone": "SHOCK", "type": "Impact", "photos": [{"slot": "Subject", "photoId": "p1"}, {"slot": "background", "query": "empty restaurant"}]},
      {"archetype": "face_text", "headline": "HE SNAPPED", "accentWords": [], "accentColor": "gold", "photos": {"subject": "p2"}},
      {"archetype": "subject-labels", "headline": "x", "labels": ["open", "closed now please"], "labelColors": ["green", "crimson"], "photos": [{"slot":"itemA","photoId":"p3"}]}
    ]}`;
    const plan = parsePlan(reply, { n: 3, photos });
    expect(plan.concepts).toHaveLength(3);
    const [a, b, c] = plan.concepts;
    expect(a.archetype).toBe("face-text");
    expect(a.headline.split(" ").length).toBeLessThanOrEqual(5);
    expect(a.accentWords).toEqual(["failed"]);
    expect(a.accentColor).toBe("red");
    expect(a.tone).toBe("shock");
    expect(a.photos.subject).toEqual({ photoId: "p1" });
    expect(a.photos.background).toEqual({ query: "empty restaurant" });
    expect(b.archetype).not.toBe("face-text");
    expect(b.headline).toBe("HE SNAPPED");
    expect(c.archetype).toBe("subject-labels");
    expect(c.labels).toEqual(["open", "closed now"]);
    expect(c.labelColors).toEqual(["green", "red"]);
    expect(new Set(plan.concepts.map((x) => x.archetype)).size).toBe(3);
  });

  it("fills missing concepts and survives garbage", () => {
    expect(parsePlan("I can't help with that", { n: 3, photos }).concepts).toHaveLength(3);
    expect(parsePlan({ archetype: "poster-text", headline: "WAITING FOR WW3" }, { n: 2, photos }).concepts.map((c) => c.archetype)[0]).toBe("poster-text");
    const unknownId = parsePlan({ concepts: [{ archetype: "face-text", headline: "A", photos: { subject: { photoId: "nope", query: "q" } } }] }, { n: 1, photos });
    expect(unknownId.concepts[0].photos.subject).toEqual({ query: "q" });
  });

  it("maps colors", () => {
    expect(toAccent("#16a34a")).toBe("green");
    expect(toAccent("Bright Yellow")).toBe("yellow");
    expect(toAccent(42)).toBe("yellow");
  });
});

const concept: Concept = { archetype: "face-text", idea: "", headline: "IT FAILED", accentWords: ["FAILED"], accentColor: "yellow", tone: "shock", type: "impact", photos: {} };

describe("parseCritique", () => {
  it("clamps and rescales scores, drops unknown fixes", () => {
    const c = parseCritique(
      '```json\n{"readText":"IT FAILED","scores":{"readability":"9","focus":0.8,"contrast":7,"emotion":4,"title_synergy":8},"notes":"ok","fixes":[{"type":"enlarge subject"},{"type":"make it pop"},{"type":"headline"},{"type":"accent","value":"IT","color":"#e11d2e"}]}\n```',
      concept,
    );
    expect(c.scores.readability).toBe(9);
    expect(c.scores.titleSynergy).toBe(8);
    expect(c.fixes.map((f) => f.type)).toEqual(["enlarge_subject", "accent"]);
    expect(c.fixes[1].color).toBe("red");
    expect(c.overall).toBeGreaterThan(0);
  });

  it("rescales 0–1 and 0–100 scales", () => {
    const a = parseCritique({ scores: { readability: 0.9, focus: 0.5, contrast: 0.5, emotion: 0.5, titleSynergy: 0.5 }, readText: "IT FAILED" }, concept);
    expect(a.scores.readability).toBe(9);
    const b = parseCritique({ scores: { readability: 90, focus: 50, contrast: 50, emotion: 50, titleSynergy: 50 }, readText: "IT FAILED" }, concept);
    expect(b.scores.readability).toBe(9);
  });

  it("caps readability when the critic can't read the text", () => {
    const c = parseCritique({ scores: { readability: 9, focus: 8, contrast: 8, emotion: 8, titleSynergy: 8 }, readText: "WATCH NOW", fixes: [] }, concept);
    expect(c.scores.readability).toBe(4);
    expect(c.fixes[0].type).toBe("enlarge_text");
    expect(readMatch("IT'S OVER", "its over")).toBe(1);
    expect(readMatch("IT'S OVER", "it is")).toBe(0);
  });

  it("never throws on garbage", () => {
    const c = parseCritique("lol", concept);
    expect(c.overall).toBe(5);
    expect(c.fixes).toEqual([]);
  });
});

describe("fixes", () => {
  const state = { concept, photoIds: { subject: "p1" }, tweaks: {} };
  it("applies slot-level fixes", () => {
    const out = applyFixes(state, [
      { type: "headline", value: "NEVER AGAIN" },
      { type: "accent", value: "NEVER", color: "red" },
      { type: "enlarge_subject" },
      { type: "flip_subject" },
      { type: "change_font", value: "condensed" },
    ]);
    expect(out.state.concept.headline).toBe("NEVER AGAIN");
    expect(out.state.concept.accentWords).toEqual(["NEVER"]);
    expect(out.state.concept.accentColor).toBe("red");
    expect(out.state.tweaks.subjectScale).toBeCloseTo(1.15);
    expect(out.state.tweaks.flip?.subject).toBe(true);
    expect(out.state.concept.type).toBe("condensed");
    expect(out.applied).toHaveLength(5);
    expect(toSlots(out.state).tweaks?.flip?.subject).toBe(true);
  });

  it("changes archetype and carries photos by slot order", () => {
    const out = applyFixes(state, [{ type: "change_archetype", value: "dramatic duo" }]);
    expect(out.state.concept.archetype).toBe("dramatic-duo");
    expect(out.state.photoIds.subject).toBe("p1");
  });

  it("ignores fixes that don't apply", () => {
    const out = applyFixes(state, [{ type: "accent", value: "BANANA" }, { type: "change_archetype", value: "nope" }]);
    expect(out.applied).toHaveLength(0);
  });

  it("derives fixes from low scores", () => {
    const crit: Critique = { scores: { readability: 9, focus: 3, contrast: 7, emotion: 3, titleSynergy: 7 }, overall: 5, readText: "", notes: "", fixes: [] };
    const derived = deriveFixes(crit, { ...concept, archetype: "three-panel" }, ["face-text"]);
    expect(derived.map((f) => f.type)).toEqual(["change_archetype"]);
    expect(derived[0].value).toBe("dramatic-duo");
    expect(deriveFixes(crit, concept).map((f) => f.type)).toEqual(["change_photo"]);
    expect(mergeFixes([{ type: "accent", value: "X" }], derived).map((f) => f.type)).toEqual(["change_archetype"]);
  });
});

describe("cleanHeadline", () => {
  it("never leaves a cut headline hanging on a function word", () => {
    expect(cleanHeadline("THE END OF JUNIOR DEVS", 3)).toBe("THE END");
    expect(cleanHeadline("Nobody saw this coming", 4)).toBe("Nobody saw this coming");
    expect(cleanHeadline("He lost it all to the bank", 5)).toBe("He lost it all");
    expect(cleanHeadline("Of the year", 1)).toBe("");
  });
});

describe("series-poster concepts", () => {
  it("uses the named subject as the headline", () => {
    const plan = parsePlan(JSON.stringify({ concepts: [{ archetype: "series-poster", headline: "THE WAR HERO", kicker: "1944", secondary: "From Hollywood to Berlin", photos: [{ slot: "image", subject: "Jimmy Stewart", query: "Jimmy Stewart" }] }] }), { n: 1, photos: [] });
    const c = plan.concepts[0];
    expect(c.headline).toBe("Jimmy Stewart");
    expect(c.kicker).toBe("1944");
    expect(c.secondary).toBe("From Hollywood to Berlin");
  });
});

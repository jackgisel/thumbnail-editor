import { describe, expect, it } from "vitest";
import { isStandIn, looksLikePhoto, mentionsName, namedIn, rankWebPhotos, showsOnly, slotSubject, subjectPenalty, titleMatch } from "../sourcing";

describe("web photo sourcing", () => {
  it("rejects artwork, logos and maps", () => {
    expect(looksLikePhoto("Engraving of a dog sled, 1890")).toBe(false);
    expect(looksLikePhoto("SoftBank logo")).toBe(false);
    expect(looksLikePhoto("Map of Iwo Jima")).toBe(false);
    expect(looksLikePhoto("Jon Taffer at Taffer's Tavern grand opening")).toBe(true);
  });

  it("matches query words in titles", () => {
    expect(titleMatch("Masayoshi Son on July 11, 2008", "Masayoshi Son")).toBe(1);
    expect(titleMatch("Sam Altman TechCrunch", "Masayoshi Son")).toBe(0);
  });

  it("keeps big photos of the named subject first and drops small ones", () => {
    const ranked = rankWebPhotos(
      [
        { title: "Businessman at a conference", width: 4000, height: 3000 },
        { title: "Masayoshi Son portrait drawing", width: 3000, height: 3000 },
        { title: "Masayoshi Son", width: 640, height: 480 },
        { title: "Masayoshi Son speaking", width: 1277, height: 1714 },
        { title: "Masayoshi Son (cropped)", width: null, height: null },
      ],
      "Masayoshi Son",
    );
    expect(ranked.map((r) => r.title)).toEqual(["Masayoshi Son speaking", "Masayoshi Son (cropped)", "Businessman at a conference"]);
  });

  it("checks that a photo names the subject and is of one subject", () => {
    expect(mentionsName({ title: "Masayoshi Son (孫正義) on July 11, 2008" }, "Masayoshi Son")).toBe(true);
    expect(mentionsName({ title: "Angry man yelling", description: "a man shouting" }, "Masayoshi Son")).toBe(false);
    expect(subjectPenalty("SoftBank CEO Masayoshi Son meets PM Modi")).toBe(1);
    expect(subjectPenalty("Jon Taffer with fans at Taffer's Tavern (cropped)")).toBe(1);
    expect(subjectPenalty("Taffer's Tavern Orlando, FL grand opening")).toBe(0);
    expect(subjectPenalty("Sam Altman TechCrunch SF 2019")).toBe(0);
  });

  it("reads a proper-name query as the slot's subject", () => {
    expect(slotSubject({ query: "Masayoshi Son" })).toBe("Masayoshi Son");
    expect(slotSubject({ query: "OpenAI" })).toBe("OpenAI");
    expect(slotSubject({ subject: "Jon Taffer", query: "angry chef" })).toBe("Jon Taffer");
    expect(slotSubject({ query: "Angry Man" })).toBeUndefined();
    expect(slotSubject({ query: "$65B BET" })).toBeUndefined();
    expect(slotSubject({ query: "shocked man portrait" })).toBeUndefined();
    const about = "The True Story of Jimmy Stewart";
    expect(slotSubject({ query: "Jimmy Stewart serious face" }, about)).toBe("Jimmy Stewart");
    expect(slotSubject({ query: "Jimmy Stewart WW2 bomber pilot" }, about)).toBe("Jimmy Stewart");
    expect(slotSubject({ query: "Burning Oil Rig at night" }, "Oil prices crash")).toBeUndefined();
    expect(slotSubject({ query: "Dramatic Stormy Sky over city" }, about)).toBeUndefined();
    expect(slotSubject({ query: "vintage 1940s Hollywood movie star" })).toBeUndefined();
    expect(slotSubject({ query: "Empty Restaurant Kitchen" })).toBeUndefined();
  });

  it("accepts a group photo for a named person only when one face was found", () => {
    const face = { label: "face" };
    const meets = { title: "SoftBank CEO Masayoshi Son meets PM Modi" };
    expect(showsOnly({ ...meets, subjects: [face, face] }, "Masayoshi Son")).toBe(false);
    expect(showsOnly({ ...meets, subjects: [face] }, "Masayoshi Son")).toBe(true);
    expect(showsOnly({ title: "Masayoshi Son", subjects: [face] }, "Masayoshi Son")).toBe(true);
    expect(showsOnly({ title: "Sam Altman", subjects: [face] }, "Masayoshi Son")).toBe(false);
  });
});

describe("named people as stand-ins", () => {
  it("reads the person's name from a photo title", () => {
    expect(namedIn("Sam Altman TechCrunch SF 2019 Day 2 Oct 3 (cropped)")).toBe("Sam Altman");
    expect(namedIn("Portrait of Barack Obama")).toBe("Barack Obama");
    expect(namedIn("Surprise! (182/365)")).toBeUndefined();
    expect(namedIn("shocked man with mouth open")).toBeUndefined();
    expect(namedIn("Angry Man Yelling")).toBeUndefined();
  });

  it("flags a named person the brief isn't about", () => {
    const altman = { title: "Sam Altman TechCrunch SF 2019" };
    expect(isStandIn(altman, "AI agents just replaced junior developers")).toBe(true);
    expect(isStandIn(altman, "Altman's OpenAI board fight")).toBe(false);
    expect(isStandIn({ title: "Surprise! (182/365)" }, "anything")).toBe(false);
  });
});

describe("photos of a person's things", () => {
  it("does not take a gravestone or house for the person", () => {
    const face = [{ label: "face" }];
    expect(showsOnly({ title: "Audie Murphy gravestone (cropped)", subjects: face }, "Audie Murphy")).toBe(false);
    expect(showsOnly({ title: "Elvis Presley's house, Graceland", subjects: face }, "Elvis Presley")).toBe(false);
    expect(showsOnly({ title: "Audie Murphy in uniform, 1948", subjects: face }, "Audie Murphy")).toBe(true);
    expect(showsOnly({ title: "Audie Murphy 1948 portrait", subjects: face }, "Audie Murphy")).toBe(true);
  });
});

import { archetypeCatalog, archetypeFit, ARCHETYPES } from "./archetypes";
import { hasCutout, hasFace, pixelSize } from "./geometry";
import { extractJson, obj, pick, str, strList } from "./json";
import { mentionsName, slotSubject } from "./sourcing";
import {
  ACCENT_COLORS,
  ARCHETYPE_IDS,
  TONES,
  TYPE_STYLES,
  type AccentName,
  type AiMessage,
  type ArchetypeId,
  type Brief,
  type Concept,
  type PhotoChoice,
  type PhotoMeta,
  type Plan,
} from "./types";

const ACCENTS = Object.keys(ACCENT_COLORS) as AccentName[];

export const PLANNER_SYSTEM = `You are a YouTube thumbnail art director. You plan thumbnails that get clicked: one clear focal point, an emotional face or a striking image, and 1–5 huge words that ADD to the video title instead of repeating it (curiosity gap).

You never draw layouts yourself. You pick an ARCHETYPE (a proven layout) and fill its slots; code does all geometry and styling.

## Archetypes
${archetypeCatalog()}

## Rules
- Each concept uses a DIFFERENT archetype and a different idea. Pick archetypes whose photo needs the available photos can meet.
- headline: ≤5 words, ideally 2–3, ALL the words short and punchy. Never restate the title. Numbers, money, verdicts, short quotes and provocations work.
- accentWords: the 1–2 headline words that carry the punch, copied exactly from the headline. accentColor: yellow (default), red (danger, loss, anger), green (money, success), white.
- wordColors: only for three-panel style multi-color titles, list of {word, color}.
- photos: one entry per photo slot of the archetype. Use photoId from the candidate list when one fits the slot (faces for person slots, a cutout for slots marked [needs cutout]). Otherwise leave photoId empty and give a short search query.
- Real thumbnails show the actual people, places and things the video is about. When a slot shows a specific named person, place or product from the title or notes, set subject to its exact name ("Jon Taffer", "Masayoshi Son", "Cheyenne Mountain") and the query to that name alone. Never use a generic stand-in ("angry man") for a named person, and never pick a candidate photo of someone else for that slot, even if its expression fits. Use generic queries (2–4 words, e.g. "empty restaurant") only for slots that show nothing named.
- Match the layout to the genre: the true story of one historical person (biography, war, crime) → series-poster (headline = their name exactly, kicker = the year it happened, secondary = a 3–5 word subtitle, image subject = their name); one company or CEO in trouble → title-behind (the company name, a short verdict); a quote or reaction → inset-quote; two sides → versus-split.
- Background slots: the library has designed grid backdrops (blue and dark). For tech, AI, money, business or explainer videos with no real place to show, set the background query to "dark grid background" (serious, shock, mystery) or "blue grid background" (hype, funny). Use a real place instead when the video is about one.
- For person slots, pick a photo whose expression matches the tone (shocked/angry for shock, serious for serious). A smiling face under a dramatic headline is a mismatch.
- Photos a creator marked MUST USE have to appear in at least one concept.
- flip: slot keys whose person faces AWAY from the side the text is on (only if the candidate notes say which way they look).
- tone: shock | serious | funny | mystery | hype. type (headline font, only used by face-text and poster-text; the other layouts use the font of the thumbnail style they copy): impact (Anton), condensed (Bebas), tall, wide (Montserrat Black).
- side: where the main person goes (left/right) for face-text and sticker-cutout.
Return JSON only.`;

export const PLAN_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    concepts: {
      type: "array",
      items: {
        type: "object",
        properties: {
          archetype: { type: "string", enum: [...ARCHETYPE_IDS] },
          idea: { type: "string" },
          headline: { type: "string" },
          accentWords: { type: "array", items: { type: "string" } },
          accentColor: { type: "string", enum: ACCENTS },
          wordColors: {
            type: "array",
            items: { type: "object", properties: { word: { type: "string" }, color: { type: "string", enum: ACCENTS } }, required: ["word", "color"] },
          },
          secondary: { type: "string" },
          kicker: { type: "string" },
          labels: { type: "array", items: { type: "string" } },
          labelColors: { type: "array", items: { type: "string", enum: ACCENTS } },
          tone: { type: "string", enum: [...TONES] },
          type: { type: "string", enum: [...TYPE_STYLES] },
          side: { type: "string", enum: ["left", "right"] },
          photos: {
            type: "array",
            items: {
              type: "object",
              properties: { slot: { type: "string" }, subject: { type: "string" }, photoId: { type: "string" }, query: { type: "string" } },
              required: ["slot"],
            },
          },
          flip: { type: "array", items: { type: "string" } },
        },
        required: ["archetype", "idea", "headline", "accentWords", "accentColor", "tone", "type", "photos"],
      },
    },
  },
  required: ["concepts"],
};

/** One line per candidate photo for the prompt. */
export function describePhoto(p: PhotoMeta): string {
  const { w, h } = pixelSize(p);
  const orient = w > h * 1.15 ? "landscape" : h > w * 1.15 ? "portrait" : "square";
  const bits = [
    `id=${p.id}`,
    orient,
    hasFace(p) ? `face${p.expression ? ` (${p.expression})` : ""}` : "no face",
    hasCutout(p) ? "cutout" : "",
    p.title ? `"${p.title.slice(0, 60)}"` : "",
    p.description ? p.description.slice(0, 160) : "",
    p.tags?.length ? `tags: ${p.tags.slice(0, 6).join(", ")}` : "",
  ].filter(Boolean);
  return `- ${bits.join(" · ")}`;
}

export function buildPlannerMessages(brief: Brief, candidates: PhotoMeta[], n: number, opts: { vision?: boolean } = {}): AiMessage[] {
  const must = new Set(brief.mustUsePhotoIds ?? []);
  const lines = [
    `Video title: ${brief.videoTitle}`,
    brief.angle ? `Angle / notes: ${brief.angle}` : "",
    brief.styleHints ? `Style hints: ${brief.styleHints}` : "",
    brief.referenceThumbnail ? `Reference thumbnail the creator likes (match its energy, not its words):\n${brief.referenceThumbnail.analysis.slice(0, 1200)}` : "",
    "",
    candidates.length
      ? `Candidate photos:\n${candidates.map((p) => describePhoto(p) + (must.has(p.id) ? " · MUST USE" : "")).join("\n")}`
      : "Candidate photos: none yet. Give a search query for every photo slot.",
    "",
    `Plan ${n} different thumbnail concepts.`,
  ].filter((l) => l !== "");
  const text = lines.join("\n");
  const ref = brief.referenceThumbnail?.imageUrl;
  if (opts.vision && ref) {
    return [
      { role: "system", content: PLANNER_SYSTEM },
      { role: "user", content: [{ type: "text", text }, { type: "image_url", image_url: { url: ref } }] },
    ];
  }
  return [
    { role: "system", content: PLANNER_SYSTEM },
    { role: "user", content: text },
  ];
}

const HEX_TO_ACCENT: [AccentName, number[]][] = ACCENTS.map((a) => [a, hexRgb(ACCENT_COLORS[a])]);

function hexRgb(hex: string): number[] {
  const n = parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Accent name from a name, synonym or hex color. */
export function toAccent(v: unknown, fallback: AccentName = "yellow"): AccentName {
  const s = str(v).toLowerCase();
  if (!s) return fallback;
  if ((ACCENTS as string[]).includes(s)) return s as AccentName;
  const synonyms: Record<string, AccentName> = { gold: "yellow", amber: "yellow", crimson: "red", scarlet: "red", lime: "green", emerald: "green", blue: "cyan", teal: "cyan" };
  for (const [k, a] of Object.entries(synonyms)) if (s.includes(k)) return a;
  for (const a of ACCENTS) if (s.includes(a)) return a;
  const m = /^#?([0-9a-f]{6})$/i.exec(s);
  if (m) {
    const rgb = hexRgb(m[1]);
    return HEX_TO_ACCENT.reduce((best, cur) => (dist(cur[1], rgb) < dist(best[1], rgb) ? cur : best))[0];
  }
  return fallback;
}

const dist = (a: number[], b: number[]) => a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0);

function words(s: string): string[] {
  return s.split(/\s+/).filter(Boolean);
}

/** Trim a headline to at most `max` words and strip wrapping quotes. */
/** Words a headline can't end on: cutting "THE END OF JUNIOR DEVS" to "THE END OF" reads as broken. */
const DANGLING = new Set("a an the of to for and or but in on at by with from into about as is are was were be my your his her their our its this that these those than".split(" "));

/**
 * Tidy a headline to at most `max` words. A cut headline loses its trailing
 * function words; if too little is left to stand alone, returns "" so callers
 * keep their current headline instead.
 */
export function cleanHeadline(s: string, max: number): string {
  const t = s.replace(/^["“'‘]+|["”'’]+$/g, "").replace(/\s+/g, " ").trim();
  const all = words(t);
  const kept = all.slice(0, Math.max(1, max));
  if (kept.length === all.length) return kept.join(" ");
  while (kept.length && DANGLING.has(kept[kept.length - 1].toLowerCase().replace(/[^\p{L}]/gu, ""))) kept.pop();
  return kept.length >= Math.min(2, all.length) ? kept.join(" ") : "";
}

function normWord(w: string) {
  return w.toUpperCase().replace(/^[^\p{L}\p{N}$]+|[^\p{L}\p{N}%]+$/gu, "");
}

export function normalizeConcept(raw: unknown, photos: PhotoMeta[]): Concept {
  const o = obj(raw);
  const archetype = pick(o.archetype ?? o.layout ?? o.template, ARCHETYPE_IDS, "face-text");
  const spec = ARCHETYPES[archetype];
  const maxWords = Math.max(spec.headlineWords[1], 1);
  const headline = spec.headlineWords[1] === 0 ? "" : cleanHeadline(str(o.headline ?? o.text ?? o.title, 120), Math.min(5, maxWords + 1));
  const hw = new Set(words(headline).map(normWord));
  const accentWords = strList(o.accentWords ?? o.accent_words ?? o.accents, 3).filter((w) => hw.has(normWord(w)));
  const wordColors: Record<string, AccentName> = {};
  const wc = o.wordColors ?? o.word_colors;
  if (Array.isArray(wc)) {
    for (const item of wc) {
      const it = obj(item);
      const w = str(it.word, 40);
      if (w && hw.has(normWord(w))) wordColors[w] = toAccent(it.color);
    }
  } else if (wc && typeof wc === "object") {
    for (const [w, c] of Object.entries(wc as Record<string, unknown>)) if (hw.has(normWord(w))) wordColors[w] = toAccent(c);
  }

  // Photos: accept [{slot, photoId, query}] or {slot: id | {photoId, query}}.
  const choices: Record<string, PhotoChoice> = {};
  const known = new Set(photos.map((p) => p.id));
  const addChoice = (slot: string, v: unknown) => {
    const key = spec.photoSlots.find((s) => s.key.toLowerCase() === slot.toLowerCase())?.key;
    if (!key) return;
    const it = typeof v === "string" ? (known.has(v) ? { photoId: v } : { query: v }) : obj(v);
    const id = str(it.photoId ?? it.photo_id ?? it.id, 100);
    const query = str(it.query ?? it.search, 80);
    const subject = str(it.subject ?? it.name, 60);
    choices[key] = { ...(id && known.has(id) ? { photoId: id } : {}), ...(query ? { query } : {}), ...(subject ? { subject } : {}) };
  };
  if (Array.isArray(o.photos)) for (const it of o.photos) addChoice(str(obj(it).slot ?? obj(it).key, 40), it);
  else for (const [k, v] of Object.entries(obj(o.photos))) addChoice(k, v);

  // A series poster's headline is the person's name: use the slot's named subject when the planner wrote something else.
  const posterName = archetype === "series-poster" ? Object.values(choices).map((c) => slotSubject(c)).find(Boolean) : undefined;
  const concept: Concept = {
    archetype,
    idea: str(o.idea ?? o.concept, 300),
    headline: posterName && !mentionsName({ title: headline }, posterName) ? cleanHeadline(posterName, 3) : headline,
    accentWords,
    accentColor: toAccent(o.accentColor ?? o.accent_color ?? o.accent),
    tone: pick(o.tone, TONES, "shock"),
    type: pick(o.type ?? o.font, TYPE_STYLES, "impact"),
    photos: choices,
  };
  if (Object.keys(wordColors).length) concept.wordColors = wordColors;
  const secondary = str(o.secondary ?? o.quote ?? o.subtext, 60);
  if (secondary && spec.secondary) concept.secondary = cleanHeadline(secondary, 5);
  const kicker = str(o.kicker ?? o.year, 16);
  if (kicker && spec.kicker) concept.kicker = cleanHeadline(kicker, 3);
  if (spec.labels) {
    concept.labels = strList(o.labels, 2, 20).map((l) => cleanHeadline(l, 2));
    concept.labelColors = (Array.isArray(o.labelColors ?? o.label_colors) ? (o.labelColors ?? o.label_colors) as unknown[] : []).slice(0, 2).map((c) => toAccent(c, "green"));
  }
  const side = str(o.side).toLowerCase();
  if (side === "left" || side === "right") concept.side = side;
  const flip = strList(o.flip, 4, 30).filter((k) => spec.photoSlots.some((s) => s.key === k));
  if (flip.length) concept.flip = flip;
  return concept;
}

/**
 * Normalize a planner reply into exactly `n` concepts with distinct
 * archetypes. Duplicates and missing concepts are reassigned to the
 * best-fitting unused archetype for the available photos, keeping the copy.
 */
export function parsePlan(reply: unknown, opts: { n: number; photos: PhotoMeta[]; model?: string }): Plan {
  const root = extractJson(reply);
  let list: unknown[] = [];
  if (root) {
    const c = root.concepts ?? root.variants ?? root.thumbnails ?? root.items;
    if (Array.isArray(c)) list = c;
    else if (root.archetype) list = [root];
  }
  const concepts = list.map((c) => normalizeConcept(c, opts.photos)).filter((c) => c.headline || ARCHETYPES[c.archetype].headlineWords[1] === 0);

  const used = new Set<ArchetypeId>();
  const ranked = rankArchetypes(opts.photos);
  const out: Concept[] = [];
  for (const c of concepts) {
    if (out.length >= opts.n) break;
    if (used.has(c.archetype)) {
      const alt = ranked.find((a) => !used.has(a) && ARCHETYPES[a].headlineWords[1] > 0);
      if (!alt) continue;
      out.push(retarget(c, alt));
      used.add(alt);
    } else {
      out.push(c);
      used.add(c.archetype);
    }
  }
  // Too few concepts: derive more from the first one (or the title).
  const seed = out[0] ?? concepts[0];
  while (out.length < opts.n) {
    const alt = ranked.find((a) => !used.has(a) && ARCHETYPES[a].headlineWords[1] > 0) ?? "face-text";
    used.add(alt);
    out.push(
      retarget(
        seed ?? { archetype: alt, idea: "fallback", headline: "", accentWords: [], accentColor: "yellow", tone: "shock", type: "impact", photos: {} },
        alt,
      ),
    );
  }
  return { concepts: out, model: opts.model };
}

/** Archetypes ordered by how well the photos suit them. */
export function rankArchetypes(photos: PhotoMeta[]): ArchetypeId[] {
  const prior: ArchetypeId[] = ["face-text", "dramatic-duo", "poster-text", "versus-split", "inset-quote", "three-panel", "sticker-cutout", "subject-labels", "title-behind", "series-poster"];
  return [...prior].sort((a, b) => archetypeFit(b, photos) - archetypeFit(a, photos) || prior.indexOf(a) - prior.indexOf(b));
}

/** Move a concept to another archetype, keeping copy and remapping photo slots by order. */
export function retarget(c: Concept, archetype: ArchetypeId): Concept {
  const spec = ARCHETYPES[archetype];
  // Carry choices by the old layout's slot order (the same order photo ids are carried in).
  const oldChoices = ARCHETYPES[c.archetype].photoSlots.map((s) => c.photos[s.key]);
  const photos: Record<string, PhotoChoice> = {};
  spec.photoSlots.forEach((s, i) => {
    if (oldChoices[i]) photos[s.key] = oldChoices[i];
  });
  const max = Math.max(1, spec.headlineWords[1]);
  const source = c.headline || (c.labels?.length ? c.labels.join(" vs ") : "");
  const headline = spec.headlineWords[1] === 0 ? "" : source ? cleanHeadline(source, max) : "";
  const hw = new Set(words(headline).map(normWord));
  const next: Concept = {
    ...c,
    archetype,
    headline,
    accentWords: c.accentWords.filter((w) => hw.has(normWord(w))),
    photos,
  };
  delete next.flip;
  if (!spec.secondary) delete next.secondary;
  if (!spec.kicker) delete next.kicker;
  if (!spec.labels) {
    delete next.labels;
    delete next.labelColors;
  }
  return next;
}

/**
 * Choosing which web search results to import for a photo slot.
 *
 * Real thumbnails use sharp photos of the actual subject. Web search returns
 * engravings, logos, maps and 400px snapshots too, and the first result is
 * often not the best. These rules keep only likely photographs that are big
 * enough to sit large in a 1280×720 frame, and rank them by how well the
 * title matches the query.
 */

export interface WebCandidate {
  title: string;
  width: number | null;
  height: number | null;
}

/** Titles that mark artwork, documents and graphics rather than photographs. */
const NOT_A_PHOTO =
  /\b(drawing|drawn|illustration|engraving|etching|woodcut|painting|painted|lithograph|sketch|cartoon|caricature|comic|logo|logotype|wordmark|map|diagram|chart|graph|infographic|poster|flyer|flag|coat of arms|seal|emblem|insignia|icon|signature|autograph|stamp|banknote|coin|medal|plaque|statue|bust|sculpture|mural|graffiti|screenshot|render|rendering|3d model|vector|clip ?art|scan of|page \d+|newspaper|magazine cover|book cover|album cover)\b/i;

/** Long side a photo needs so a face can sit large without visible upscaling. */
export const MIN_LONG_SIDE = 1000;

export function looksLikePhoto(title: string): boolean {
  return !NOT_A_PHOTO.test(title);
}

const STOP = new Set(["a", "an", "the", "of", "and", "or", "in", "on", "at", "for", "with", "photo", "image", "picture", "portrait"]);

function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP.has(w));
}

/** Fraction of the query's words that appear in the title (0–1). */
export function titleMatch(title: string, query: string): number {
  const q = words(query);
  if (!q.length) return 0;
  const t = new Set(words(title));
  return q.filter((w) => t.has(w)).length / q.length;
}

/**
 * Filter and order web results for import: photographs only, big enough,
 * best title match first, then larger first. Results with no reported size
 * are kept but ranked after sized ones.
 */
export function rankWebPhotos<T extends WebCandidate>(items: T[], query: string, opts: { minLongSide?: number } = {}): T[] {
  const min = opts.minLongSide ?? MIN_LONG_SIDE;
  const scored = items
    .filter((it) => looksLikePhoto(it.title))
    .filter((it) => !it.width || !it.height || Math.max(it.width, it.height) >= min)
    .map((it) => {
      const long = it.width && it.height ? Math.max(it.width, it.height) : 0;
      const size = long ? Math.min(1, long / 2000) : 0.3;
      // "(cropped)" is Commons' convention for a single-person crop of a group photo.
      const single = /\(cropped\)/i.test(it.title) ? 0.3 : 0;
      return { it, score: titleMatch(it.title, query) * 2 + size + single - subjectPenalty(it.title) * 0.8 };
    });
  return scored.sort((a, b) => b.score - a.score).map((s) => s.it);
}

/** Titles that name several subjects ("X meets Y", "X and Y"): the face found may be the other one. */
const SEVERAL_SUBJECTS = /\b(and|with|meets|meeting|met|vs\.?|versus|together|alongside|family|group|crowd|team)\b|&/i;

/** True when a photo's own text (title, description, tags) names `name`. */
export function mentionsName(p: { title?: string; description?: string; tags?: string[] }, name: string): boolean {
  const want = words(name);
  if (!want.length) return false;
  const text = [p.title ?? "", p.description ?? "", ...(p.tags ?? [])].join(" ");
  const have = new Set(words(text));
  return want.every((w) => have.has(w));
}

/** Prefer single-subject photos of `name`: lower is better. */
export function subjectPenalty(title: string | undefined): number {
  const t = title ?? "";
  return SEVERAL_SUBJECTS.test(t.replace(/\(cropped\)/gi, "")) ? 1 : 0;
}

/** Words that make a capitalised query generic rather than a name ("Angry Man", "City Background"). */
const GENERIC = new Set(
  "man woman men women person people boy girl kid child guy face portrait headshot photo picture image background logo crowd audience city street office restaurant bar kitchen money cash chart graph stock market crash fire explosion angry shocked surprised serious happy sad crying laughing screaming yelling scared confused worried smiling excited empty old young business businessman ceo host chef owner politician president the a an of and in on at with".split(" "),
);

/**
 * The named subject a slot must show: the planner's `subject`, else a query
 * written as a proper name ("Masayoshi Son", "OpenAI", "Cheyenne Mountain").
 * Planners often skip the field but still put the name in the query.
 */
export function slotSubject(choice: { subject?: string; query?: string }, context?: string): string | undefined {
  const explicit = choice.subject?.trim();
  if (explicit) return explicit;
  const q = (choice.query ?? "").trim();
  const ws = q.split(/\s+/).filter(Boolean);
  if (!ws.length) return undefined;
  const nameLike = ws.length <= 4 && ws.every((w) => /^\p{Lu}[\p{L}\p{N}'’.-]*$/u.test(w) && w !== w.toUpperCase() && !GENERIC.has(w.toLowerCase()));
  if (nameLike) return q;
  // A name inside a longer query ("Jimmy Stewart serious face") names who it must be, but only
  // when the video is about them: "Burning Oil Rig" in Title Case is not a name.
  const inner = namedIn(q);
  return inner && context !== undefined && mentionsName({ title: context }, inner) ? inner : undefined;
}

/**
 * Usable for a slot that must show `name`: the photo names them and shows
 * only them (a single-subject title, or exactly one detected face). In a
 * "X meets Y" photo the face found may be Y's.
 */
/** Titles of photos that name someone but show a thing of theirs, not them ("Audie Murphy gravestone"). */
const NOT_THE_PERSON = /\b(grave|gravestone|headstone|tombstone|tomb|grave ?site|burial|memorial|monument|plaque|signature|autograph|birthplace|house|residence|museum|exhibit|belongings|wax|mural)\b/i;

export function showsOnly(p: { title?: string; description?: string; tags?: string[]; subjects?: { label: string }[] }, name: string): boolean {
  if (!mentionsName(p, name)) return false;
  // The photo is of their grave, house or car: not them (detectors find "faces" on stones too).
  if (NOT_THE_PERSON.test((p.title ?? "").replace(new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), ""))) return false;
  const faces = (p.subjects ?? []).filter((b) => b.label === "face").length;
  return subjectPenalty(p.title) === 0 ? faces <= 1 || faces === 0 : faces === 1;
}

/**
 * The proper name a photo's title gives ("Sam Altman TechCrunch SF 2019" →
 * "Sam Altman"): the first run of two capitalised, non-generic words.
 */
export function namedIn(title: string | undefined): string | undefined {
  const ws = (title ?? "").split(/[\s_,;:()]+/).filter(Boolean);
  const isName = (w: string) => /^\p{Lu}[\p{L}'’.-]+$/u.test(w) && w !== w.toUpperCase() && !GENERIC.has(w.toLowerCase()) && !STOP.has(w.toLowerCase());
  for (let i = 0; i + 1 < ws.length; i++) if (isName(ws[i]) && isName(ws[i + 1])) return `${ws[i]} ${ws[i + 1]}`;
  return undefined;
}

/**
 * A photo of a named person the brief doesn't mention: using it as a generic
 * face ("a shocked developer") puts a real person on a video about something
 * else, which misleads viewers.
 */
export function isStandIn(p: { title?: string }, briefText: string): boolean {
  const name = namedIn(p.title);
  if (!name) return false;
  const have = new Set(words(briefText));
  return !words(name).some((w) => have.has(w));
}

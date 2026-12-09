import { validateDocument, type Document } from "@thumbnail-editor/editor-core/schema";
import { ARCHETYPES, compileArchetype } from "./archetypes";
import { buildCritiqueMessages, CRITIQUE_SCHEMA, parseCritique } from "./critique";
import { applyFixes, deriveFixes, mergeFixes, toSlots, type VariantState } from "./fixes";
import { faceBox, hasCutout, hasFace, pixelSize } from "./geometry";

const faceCount = (p: PhotoMeta) => (p.subjects ?? []).filter((b) => b.label === "face").length;

/**
 * Whether a photo may fill a slot. A slot naming a person/place takes only a
 * photo of them alone: person slots need exactly one detected face (zero means
 * they aren't visible, two means we can't tell which face is theirs).
 */
function fitsSlot(p: PhotoMeta, slot: PhotoSlotSpec, choice: PhotoChoice | undefined, briefText: string): boolean {
  const subject = choice ? slotSubject(choice, briefText) : undefined;
  // A generic person slot never shows a named person the video isn't about.
  // Only web imports: the creator's own uploads (their face, their frames) are theirs to use anywhere.
  if (!subject) return !(slot.wantsFace && p.source === "web" && isStandIn(p, briefText));
  return showsOnly(p, subject) && (!slot.wantsFace || faceCount(p) === 1);
}
import { isStandIn, mentionsName, showsOnly, slotSubject } from "./sourcing";
import { match } from "./json";
import { buildPlannerMessages, parsePlan, PLAN_SCHEMA, retarget } from "./plan";
import { ARCHETYPE_IDS } from "./types";
import type {
  ArchetypeId,
  Brief,
  Concept,
  Critique,
  Fix,
  GenerateOptions,
  HarnessAdapters,
  PhotoChoice,
  PhotoMeta,
  PhotoSlotSpec,
  Plan,
  ProgressEvent,
  Variant,
} from "./types";

/** Score at which a variant stops being revised. */
const GOOD_ENOUGH = 8;

export class HarnessAborted extends Error {
  constructor() {
    super("Generation stopped");
    this.name = "HarnessAborted";
  }
}

async function retry<T>(fn: () => Promise<T>, attempts: number, accept?: (v: T) => boolean): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      const v = await fn();
      if (!accept || accept(v) || i === attempts - 1) return v;
    } catch (err) {
      last = err;
    }
  }
  throw last instanceof Error ? last : new Error(String(last));
}

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Compile a variant state and validate it with editor-core. Invalid output
 * (a bug, never expected) falls back to face-text so the user still gets a
 * document.
 */
export function composeVariant(state: VariantState, pool: PhotoMeta[], useCutouts = true): { document: Document; warnings: string[] } {
  // Only the photos the loop chose: the compiler would otherwise fill an empty
  // slot with any face from the pool, bringing back a rejected stand-in.
  const chosen = new Set(Object.values(state.photoIds));
  const photos = pool.filter((p) => chosen.has(p.id));
  const doc = compileArchetype(state.concept.archetype, toSlots(state), photos, { useCutouts });
  const checked = validateDocument(doc);
  if (checked.ok) return { document: checked.document, warnings: checked.warnings };
  const fallback = validateDocument(compileArchetype("face-text", toSlots(state), photos, { useCutouts }));
  if (fallback.ok) return { document: fallback.document, warnings: [`${state.concept.archetype} failed validation: ${checked.errors.join("; ")}`] };
  throw new Error(`document failed validation: ${checked.errors.join("; ")}`);
}

/** Score a photo for a slot: faces for person slots, cutouts where wanted, not already used. */
/** Expressions that sell each tone; a match is worth a lot for person slots. */
const TONE_EXPRESSIONS: Record<string, RegExp> = {
  shock: /shock|surpris|scared|fear|horrif|stun|disbelief|amazed|angry|yell|scream/i,
  serious: /serious|stern|angry|intense|focused|concern|sad|grim/i,
  funny: /laugh|smil|happy|silly|goofy|excited|surpris/i,
  mystery: /serious|thought|suspici|confus|curious|stern/i,
  hype: /excited|happy|shout|yell|cheer|surpris|amazed/i,
};

function expressionScore(p: PhotoMeta, tone: string | undefined): number {
  const e = `${p.expression ?? ""} ${p.description ?? ""}`;
  if (!e.trim()) return 0;
  const re = TONE_EXPRESSIONS[tone ?? "shock"] ?? TONE_EXPRESSIONS.shock;
  if (re.test(p.expression ?? "")) return 3;
  if (re.test(e)) return 1;
  // A neutral/pleasant face under a dramatic headline reads as a mismatch.
  return /smil|neutral|calm|pleasant/i.test(p.expression ?? "") && tone !== "funny" ? -1 : 0;
}

/** Layouts with one clear focal point, used when the critic asks for a layout change. */
const SINGLE_FOCUS: ArchetypeId[] = ["face-text", "dramatic-duo", "inset-quote", "sticker-cutout", "poster-text"];

/** A critic's photo description ("subject with an extreme disgusted expression") → a short library query. */
function shortQuery(text: string): string {
  const stop = /^(a|an|the|with|of|and|or|more|very|extreme|extremely|high|strong|clear|photo|image|picture|subject|person|someone|showing|face|expression|replace|use|that|is|to|for|in|on|their|his|her|like)$/i;
  return text
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !stop.test(w))
    .slice(0, 3)
    .join(" ");
}

/** A headline from the title when the planner gave none: its strongest few words. */
function titleHeadline(title: string): string {
  const stop = /^(i|a|an|the|at|in|on|of|my|me|to|for|and|or|is|it|we|you|this|that|with|ate|was|be|how|why|what)$/i;
  const words = title.replace(/[^\p{L}\p{N}$%'\s-]/gu, " ").split(/\s+/).filter(Boolean);
  const strong = words.filter((w) => !stop.test(w));
  return (strong.length ? strong : words).slice(0, 3).join(" ").toUpperCase();
}

/**
 * Make sure a concept has something to read: a label layout without two
 * labels becomes a single-focus layout, and an empty headline comes from the
 * title.
 */
function ensureText(c: Concept, brief: Brief, otherArchetypes: ArchetypeId[]): Concept {
  let concept = c;
  const spec = ARCHETYPES[concept.archetype];
  if (spec.labels && (concept.labels?.filter((l) => l.trim()).length ?? 0) < spec.labels) {
    const alt = SINGLE_FOCUS.find((a) => !otherArchetypes.includes(a)) ?? "face-text";
    concept = retarget(concept, alt);
  }
  const next = ARCHETYPES[concept.archetype];
  if (!next.labels && next.headlineWords[1] > 0 && !concept.headline.trim()) {
    concept = { ...concept, headline: titleHeadline(brief.videoTitle) || "WATCH THIS", accentWords: [] };
  }
  return concept;
}

const EXPRESSION_WORD = /\b(shocked|surprised|angry|furious|disgusted|scared|terrified|guilty|laughing|smiling|crying|sad|excited|confused|serious|yelling|screaming)\b/;

/** Library searches that surface expressive faces when the title search finds none. */
const EXPRESSION_QUERIES = ["shocked", "surprised", "angry", "excited", "serious"];

function slotScore(p: PhotoMeta, spec: PhotoSlotSpec, tone?: string): number {
  let s = 0;
  if (spec.wantsFace && hasFace(p)) s += expressionScore(p, tone);
  if (spec.wantsFace) s += hasFace(p) ? 3 : -2;
  // Layouts show heads at 35–80% of the frame (250–580 px); a small face gets blown up and goes soft.
  const face = spec.wantsFace ? faceBox(p) : null;
  if (face) {
    const px = face.height * pixelSize(p).h;
    s += px < 180 ? -3 : px < 280 ? -1 : 0;
  }
  if (spec.cutout === "required") s += hasCutout(p) ? 2 : 0;
  if (spec.cutout === "preferred" && hasCutout(p)) s += 1;
  if (spec.kind === "scene" && hasFace(p)) s -= 1;
  return s;
}

function pickFor(spec: PhotoSlotSpec, pool: PhotoMeta[], avoid: Set<string>, tone?: string): PhotoMeta | null {
  const seen = new Set<string>();
  const unique = pool.filter((p) => !avoid.has(p.id) && !seen.has(p.id) && seen.add(p.id));
  const ranked = unique.sort((a, b) => slotScore(b, spec, tone) - slotScore(a, spec, tone));
  return ranked[0] ?? null;
}

/**
 * Brief → ranked thumbnail variants.
 *
 * planning → finding photos → cutouts → composing → critiquing → revising.
 * The planner fills archetype slots; compilers do all geometry; the critic's
 * fixes are applied as slot edits (see fixes.ts), and a revision is kept only
 * if it does not score worse.
 */
export async function generateThumbnails(brief: Brief, adapters: HarnessAdapters, options: GenerateOptions = {}): Promise<Variant[]> {
  const n = Math.min(Math.max(options.variants ?? 3, 1), 6);
  const maxRounds = Math.min(Math.max(options.maxRounds ?? 2, 1), 4);
  const emit = (e: ProgressEvent) => options.onProgress?.(e);
  // Who the video is about: named people outside it are never used as generic faces.
  let briefText = [brief.videoTitle, brief.angle].filter(Boolean).join(" ");
  const check = () => {
    if (options.signal?.aborted) throw new HarnessAborted();
  };

  /* ---------------- candidate photos ---------------- */
  const pool = new Map<string, PhotoMeta>();
  const addAll = (ps: PhotoMeta[]) => ps.forEach((p) => pool.set(p.id, { ...(pool.get(p.id) ?? {}), ...p }));
  addAll(options.candidatePhotos ?? []);
  for (const id of brief.mustUsePhotoIds ?? []) {
    if (pool.has(id)) continue;
    const p = await adapters.photos.get(id).catch(() => null);
    if (p) addAll([p]);
  }
  const pinned = new Set((brief.mustUsePhotoIds ?? []).filter((id) => pool.has(id)));
  // People in photos the creator picked are part of the story.
  for (const id of brief.mustUsePhotoIds ?? []) briefText += ` ${pool.get(id)?.title ?? ""}`;
  if (pool.size < 4) {
    emit({ stage: "photos", message: "Looking for photos that match the title…" });
    const found = await adapters.photos.search(brief.videoTitle, 12).catch(() => [] as PhotoMeta[]);
    addAll(found);
    const angleQ = brief.angle ? shortQuery(brief.angle) : "";
    if (angleQ) addAll(await adapters.photos.search(angleQ, 8).catch(() => [] as PhotoMeta[]));
  }
  // Title searches find places and things; make sure there are expressive faces to choose from.
  const faces = () => [...pool.values()].filter((p) => hasFace(p) && /\w/.test(p.expression ?? "") && !/neutral|calm/i.test(p.expression ?? "")).length;
  for (const q of EXPRESSION_QUERIES) {
    if (faces() >= 6 || (options.candidatePhotos?.length ?? 0) >= 4) break;
    addAll(await adapters.photos.search(q, 4).catch(() => [] as PhotoMeta[]));
  }
  check();

  /* ---------------- plan ---------------- */
  emit({ stage: "planning", message: `Planning ${n} concepts from ${pool.size} candidate photo${pool.size === 1 ? "" : "s"}…` });
  const candidates = [...pool.values()]
    .map((p, k) => ({ p, k: k - (hasFace(p) ? 6 : 0) }))
    .sort((a, b) => a.k - b.k)
    .map((x) => x.p)
    .slice(0, 24);
  let plan: Plan;
  try {
    const res = await retry(
      () =>
        adapters.llm.chat({
          role: "planner",
          model: options.plannerModel,
          messages: buildPlannerMessages(brief, candidates, n),
          schema: PLAN_SCHEMA,
          maxTokens: 3000,
          temperature: 0.8,
        }),
      2,
      (r) => parsePlan(r.json ?? r.text, { n: 1, photos: candidates }).concepts[0]?.idea !== "fallback",
    );
    plan = parsePlan(res.json ?? res.text, { n, photos: candidates, model: res.model });
  } catch (err) {
    emit({ stage: "planning", message: `Planner failed (${errMsg(err)}); using fallback concepts.` });
    plan = parsePlan(null, { n, photos: candidates });
  }
  // Every concept needs text to read (the planner can fail, return garbage or leave slots empty).
  plan.concepts = plan.concepts.map((c, i) => ensureText(c, brief, plan.concepts.filter((_, k) => k !== i).map((x) => x.archetype)));
  emit({ stage: "planning", message: plan.concepts.map((c, i) => `${i + 1}. ${c.archetype}: “${c.headline || c.labels?.join(" / ")}” — ${c.idea}`).join("\n") });
  check();

  /* ---------------- photos per slot ---------------- */
  const heroUsed = new Set<string>();
  const states: VariantState[] = [];
  const triedPhotos = new Map<number, Set<string>>();
  const searched = new Map<string, PhotoMeta[]>();
  const search = async (q: string) => {
    if (!searched.has(q)) {
      const r = await adapters.photos.search(q, 8).catch(() => [] as PhotoMeta[]);
      searched.set(q, r);
      addAll(r);
    }
    return searched.get(q)!;
  };

  for (const [i, concept] of plan.concepts.entries()) {
    const spec = ARCHETYPES[concept.archetype];
    const photoIds: Record<string, string> = {};
    const usedHere = new Set<string>();
    for (const [si, slot] of spec.photoSlots.entries()) {
      const choice = concept.photos[slot.key] ?? {};
      const subject = slotSubject(choice, briefText);
      let photo: PhotoMeta | null = choice.photoId ? (pool.get(choice.photoId) ?? null) : null;
      if (photo && usedHere.has(photo.id)) photo = null;
      // A named subject must be that person/place: never a stand-in the planner liked.
      // Person slots need exactly one detected face: zero means the person isn't visible
      // (e.g. "Son (via video)" shows the audience), two means we can't tell which is them.
      const fits = (p: PhotoMeta) => !!subject && fitsSlot(p, slot, choice, briefText);
      const ok = (p: PhotoMeta) => fitsSlot(p, slot, choice, briefText);
      if (photo && !ok(photo)) photo = null;
      if (!photo && subject) {
        emit({ stage: "photos", message: `Variant ${i + 1}: finding photos of ${subject} for ${slot.key}…` });
        let found = (await search(subject)).filter((p) => mentionsName(p, subject));
        // Library has only group shots (or nothing): look on the web for portraits of them.
        if (!found.some(fits) && adapters.photos.searchWeb) {
          const web = await adapters.photos.searchWeb(subject, 6).catch(() => [] as PhotoMeta[]);
          addAll(web);
          found = [...found, ...web.filter((p) => mentionsName(p, subject))];
        }
        const single = found.filter(fits);
        const avoid = new Set([...usedHere, ...(si === 0 ? heroUsed : [])]);
        photo = pickFor(slot, single, avoid, concept.tone) ?? pickFor(slot, single, usedHere, concept.tone) ?? pickFor(slot, found, avoid, concept.tone);
        if (!photo) emit({ stage: "photos", message: `Variant ${i + 1}: no photo of ${subject} found; add one to the library for a better result.` });
      }
      if (!photo && choice.query) {
        emit({ stage: "photos", message: `Variant ${i + 1}: searching “${choice.query}” for ${slot.key}…` });
        const found = (await search(choice.query)).filter(ok);
        photo = pickFor(slot, found, new Set([...usedHere, ...(si === 0 ? heroUsed : [])]), concept.tone);
      }
      if (!photo && !slot.optional) {
        const all = [...pool.values()].filter(ok);
        photo = pickFor(slot, all, new Set([...usedHere, ...(si === 0 ? heroUsed : [])]), concept.tone) ?? pickFor(slot, all, usedHere, concept.tone);
      }
      if (photo) {
        photoIds[slot.key] = photo.id;
        usedHere.add(photo.id);
        if (si === 0) heroUsed.add(photo.id);
      }
    }
    triedPhotos.set(i, new Set(Object.values(photoIds)));
    states.push({ concept, photoIds, tweaks: {} });
  }
  // Photos the creator must use appear somewhere.
  for (const id of brief.mustUsePhotoIds ?? []) {
    if (!pool.has(id) || states.some((s) => Object.values(s.photoIds).includes(id))) continue;
    const s = states[0];
    if (!s) break;
    const key = ARCHETYPES[s.concept.archetype].photoSlots[0]?.key;
    if (key) s.photoIds[key] = id;
  }
  check();

  /* ---------------- cutouts ---------------- */
  const needCutout = new Set<string>();
  for (const s of states) {
    for (const slot of ARCHETYPES[s.concept.archetype].photoSlots) {
      const id = s.photoIds[slot.key];
      if (id && slot.cutout !== "no" && !hasCutout(pool.get(id)!)) needCutout.add(id);
    }
  }
  if (needCutout.size && adapters.photos.ensureCutout) {
    emit({ stage: "cutouts", message: `Cutting out ${needCutout.size} subject${needCutout.size === 1 ? "" : "s"}…` });
    for (const id of needCutout) {
      check();
      try {
        const updated = await adapters.photos.ensureCutout(id);
        addAll([updated]);
      } catch (err) {
        emit({ stage: "cutouts", message: `No cutout for ${pool.get(id)?.title || id}: ${errMsg(err)}` });
      }
    }
  } else if (needCutout.size) {
    emit({ stage: "cutouts", message: "Background removal unavailable; using photo-panel layouts." });
  }
  // Layouts that only work as cutouts fall back when the cutout is missing.
  for (const s of states) {
    const spec = ARCHETYPES[s.concept.archetype];
    const missing = spec.photoSlots.some((slot) => slot.cutout === "required" && s.photoIds[slot.key] && !hasCutout(pool.get(s.photoIds[slot.key])!));
    if (missing) {
      const used = new Set(states.map((x) => x.concept.archetype));
      const alt = (["face-text", "inset-quote", "poster-text"] as const).find((a) => !used.has(a)) ?? "face-text";
      // Photos travel with their slot's choice, in slot order (as retarget carries choices).
      const ids = spec.photoSlots.map((slot) => s.photoIds[slot.key]);
      s.concept = retarget(s.concept, alt);
      s.photoIds = {};
      ARCHETYPES[alt].photoSlots.forEach((slot, k) => {
        if (ids[k]) s.photoIds[slot.key] = ids[k];
      });
    }
  }
  check();

  /* ---------------- compose + critique ---------------- */
  const photosArr = () => [...pool.values()];
  const reference = brief.referenceThumbnail?.imageUrl;

  const critique = async (v: Variant): Promise<Critique | null> => {
    if (!adapters.render) return null;
    try {
      const preview = await adapters.render(v.document);
      v.preview = preview;
      const res = await retry(
        () =>
          adapters.llm.chat({
            role: "vision",
            model: options.visionModel,
            messages: buildCritiqueMessages(preview, brief, v.concept, { slots: ARCHETYPES[v.archetype].photoSlots.map((s) => s.key), reference }),
            schema: CRITIQUE_SCHEMA,
            maxTokens: 900,
            temperature: 0.2,
          }),
        2,
        (r) => !!(r.json ?? r.text),
      );
      return parseCritique(res.json ?? res.text, v.concept, res.model);
    } catch (err) {
      emit({ stage: "critiquing", variantId: v.id, message: `Critique failed for ${v.id}: ${errMsg(err)}` });
      return null;
    }
  };

  const build = (id: string, state: VariantState, critiques: Critique[] = []): Variant => {
    const { document } = composeVariant(state, photosArr());
    return {
      id,
      archetype: state.concept.archetype,
      concept: state.concept,
      slots: toSlots(state),
      document,
      critiques,
      score: critiques.length ? critiques[critiques.length - 1].overall : null,
      photoIds: [...new Set(Object.values(state.photoIds))],
    };
  };

  emit({ stage: "composing", message: "Composing layouts…" });
  const variants: Variant[] = states.map((s, i) => {
    const v = build(`v${i + 1}`, s);
    emit({ stage: "composing", variantId: v.id, message: `Composed ${v.id} (${v.archetype})`, variant: v });
    return v;
  });
  check();

  if (adapters.render) {
    emit({ stage: "critiquing", message: "Critic is looking at each variant at feed size…" });
    await Promise.all(
      variants.map(async (v) => {
        const c = await critique(v);
        if (c) {
          v.critiques.push(c);
          v.score = c.overall;
        }
        emit({ stage: "critiquing", variantId: v.id, message: c ? `${v.id}: ${c.overall}/10 — ${c.notes}` : `${v.id}: no critique`, variant: v });
      }),
    );
  }

  /* ---------------- revise ---------------- */
  for (let round = 2; round <= maxRounds && adapters.render; round++) {
    check();
    const plans = new Map<string, Fix[]>();
    // Keep the set diverse: no two variants end on the same layout or headline.
    const claimedArch = new Set(variants.map((v) => v.archetype));
    const claimedHead = new Set(variants.map((v) => v.concept.headline.toUpperCase()).filter(Boolean));
    for (const v of variants) {
      const last = v.critiques.at(-1);
      if (!last || (v.score ?? 0) >= GOOD_ENOUGH) {
        plans.set(v.id, []);
        continue;
      }
      const fixes = mergeFixes(last.fixes, deriveFixes(last, v.concept, [...claimedArch]))
        .map((f) => {
          if (f.type === "change_archetype") {
            const target = match(f.value, ARCHETYPE_IDS);
            if (target && !claimedArch.has(target)) return f;
            const alt = SINGLE_FOCUS.find((a) => !claimedArch.has(a));
            return alt ? { ...f, value: alt } : null;
          }
          if (f.type === "headline" && f.value && claimedHead.has(f.value.trim().toUpperCase())) return null;
          return f;
        })
        .filter((f): f is Fix => !!f);
      for (const f of fixes) {
        if (f.type === "change_archetype" && f.value) claimedArch.add(f.value as ArchetypeId);
        if (f.type === "headline" && f.value) claimedHead.add(f.value.trim().toUpperCase());
      }
      plans.set(v.id, fixes);
    }
    const todo = variants.map((v, i) => ({ v, i })).filter(({ v }) => v.score !== null && v.score < GOOD_ENOUGH && (plans.get(v.id)?.length ?? 0) > 0);
    if (!todo.length) break;
    emit({ stage: "revising", message: `Round ${round}: revising ${todo.map((t) => t.v.id).join(", ")}…` });
    await Promise.all(
      todo.map(async ({ v, i }) => {
        const state: VariantState = { concept: v.concept, photoIds: { ...v.slots.photos }, tweaks: { ...(v.slots.tweaks ?? {}) } };
        const out = applyFixes(state, plans.get(v.id) ?? []);
        out.state.concept = ensureText(out.state.concept, brief, variants.filter((x) => x !== v).map((x) => x.archetype));
        // After a layout change, slots that need a face but got a faceless photo are re-picked.
        for (const slot of ARCHETYPES[out.state.concept.archetype].photoSlots) {
          const id = out.state.photoIds[slot.key];
          const p = id ? pool.get(id) : undefined;
          // ...and so are photos that no longer fit a named subject (layout changes carry photos by slot order).
          if ((!p && !slot.optional) || (p && slot.wantsFace && !hasFace(p)) || (p && !fitsSlot(p, slot, out.state.concept.photos[slot.key], briefText))) {
            if (!out.replacePhotos.includes(slot.key)) out.replacePhotos.push(slot.key);
          }
        }
        // Swap photos the critic disliked for the next best untried candidate.
        for (const slotKey of out.replacePhotos) {
          const spec = ARCHETYPES[out.state.concept.archetype].photoSlots.find((s) => s.key === slotKey);
          if (!spec) continue;
          const tried = triedPhotos.get(i) ?? new Set<string>();
          const described = plans
            .get(v.id)
            ?.find((f) => f.type === "change_photo" && f.value && !ARCHETYPES[out.state.concept.archetype].photoSlots.some((s) => s.key === f.value))?.value;
          // A critic's description of the photo it wants rarely matches library text; search the expression it names.
          const expression = described?.toLowerCase().match(EXPRESSION_WORD)?.[0];
          const choice = out.state.concept.photos[slotKey];
          const subject = choice ? slotSubject(choice, briefText) : undefined;
          const q = subject || (slotKey === ARCHETYPES[out.state.concept.archetype].photoSlots[0]?.key && expression ? expression : "") || choice?.query;
          const current = out.state.photoIds[slotKey] ? pool.get(out.state.photoIds[slotKey]) : undefined;
          // The creator's own photos (their face, their frames) are never traded for a stranger's:
          // the critic may only swap one of them for another of them.
          const keepOwn = !!current && pinned.has(current.id) && fitsSlot(current, spec, choice, briefText);
          const fromQuery = q && !keepOwn ? await search(q) : [];
          const options = (keepOwn ? [...pinned].map((id) => pool.get(id)!).filter(Boolean) : [...fromQuery, ...photosArr()]).filter((p) => fitsSlot(p, spec, choice, briefText));
          const next = pickFor(spec, options, new Set([...tried, ...Object.values(out.state.photoIds)]), out.state.concept.tone);
          // Nothing fits: a photo of the wrong person is worse than none (same rule as the first pick).
          if (!next && current && !fitsSlot(current, spec, choice, briefText)) delete out.state.photoIds[slotKey];
          if (next) {
            out.state.photoIds[slotKey] = next.id;
            tried.add(next.id);
            triedPhotos.set(i, tried);
          }
        }
        if (!out.applied.length) return;
        // A new layout or photo may want a cutout it doesn't have yet.
        if (adapters.photos.ensureCutout) {
          for (const slot of ARCHETYPES[out.state.concept.archetype].photoSlots) {
            const id = out.state.photoIds[slot.key];
            const p = id ? pool.get(id) : undefined;
            if (p && slot.cutout !== "no" && !hasCutout(p)) {
              try {
                addAll([await adapters.photos.ensureCutout(p.id)]);
              } catch {
                // compiler falls back to a photo panel
              }
            }
          }
        }
        const revised = build(v.id, out.state, [...v.critiques]);
        const c = await critique(revised);
        if (!c) return;
        revised.critiques.push(c);
        revised.score = c.overall;
        const kept = c.overall >= (v.score ?? 0) - 0.2;
        emit({
          stage: "revising",
          variantId: v.id,
          message: `${v.id}: applied ${out.applied.map((f) => f.type + (f.value ? ` “${f.value}”` : "")).join(", ")} → ${c.overall}/10 (${kept ? "kept" : "reverted"})`,
          variant: kept ? revised : v,
        });
        if (kept) variants[i] = revised;
        // Keep the critique of the version on show last, so its scores match.
        else v.critiques.splice(-1, 0, { ...c, notes: `[reverted] ${c.notes}` });
      }),
    );
  }

  const ranked = [...variants].sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  emit({ stage: "done", message: `Done: ${ranked.map((v) => `${v.id} ${v.score ?? "–"}`).join(", ")}` });
  return ranked;
}

export type { Concept };

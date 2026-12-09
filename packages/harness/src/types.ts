import type { Document } from "@thumbnail-editor/editor-core/schema";

/* ------------------------------------------------------------------ */
/* Copies of the app's API contract (apps/web/src/shared/api.ts).       */
/* The harness keeps its own structural copies so it builds on its own; */
/* the real `Photo` and `AiChatRequest` types are assignable to these.  */
/* ------------------------------------------------------------------ */

/** A labelled region as fractions (0–1) of the image. */
export interface PhotoBox {
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The parts of a library Photo the harness reads. */
export interface PhotoMeta {
  id: string;
  /** Same-origin URL of the original. */
  url: string;
  width: number | null;
  height: number | null;
  title?: string;
  description?: string;
  tags?: string[];
  colors?: string[];
  /** "web" for photos imported from a web search, "upload" for the creator's own. */
  source?: string;
  /** "face" and "person" boxes. */
  subjects?: PhotoBox[];
  expression?: string;
  /** Background-removed PNG, same pixel size as the original. */
  cutoutUrl?: string | null;
  cutoutBox?: PhotoBox | null;
}

export type AiRole = "planner" | "vision" | "detect";

export type AiContentPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };

export interface AiMessage {
  role: "system" | "user" | "assistant";
  content: string | AiContentPart[];
}

export interface AiChatRequest {
  model?: string;
  role?: AiRole;
  messages: AiMessage[];
  schema?: Record<string, unknown>;
  maxTokens?: number;
  temperature?: number;
  reasoning?: boolean;
}

export interface AiChatResponse {
  model: string;
  text: string;
  json: Record<string, unknown> | null;
}

/* ------------------------------------------------------------------ */
/* Composition                                                          */
/* ------------------------------------------------------------------ */

export const ARCHETYPE_IDS = [
  "face-text",
  "versus-split",
  "three-panel",
  "subject-labels",
  "dramatic-duo",
  "sticker-cutout",
  "inset-quote",
  "poster-text",
  "series-poster",
  "title-behind",
] as const;
export type ArchetypeId = (typeof ARCHETYPE_IDS)[number];

export const ACCENT_COLORS = {
  yellow: "#FFD400",
  red: "#E11D2E",
  green: "#16A34A",
  white: "#FFFFFF",
  orange: "#FF7A00",
  cyan: "#22D3EE",
} as const;
export type AccentName = keyof typeof ACCENT_COLORS;

export const TONES = ["shock", "serious", "funny", "mystery", "hype"] as const;
export type Tone = (typeof TONES)[number];

/** Headline typeface choices exposed to the planner (mapped to real fonts). */
export const TYPE_STYLES = ["impact", "condensed", "tall", "wide"] as const;
export type TypeStyle = (typeof TYPE_STYLES)[number];

/** Deterministic knobs the critic loop turns. All optional. */
export interface Tweaks {
  /** Multiplies the main subject's size. 0.7–1.4. */
  subjectScale?: number;
  /** Multiplies the headline's maximum size. 0.7–1.3. */
  textScale?: number;
  /** Background photo brightness. 0.4–1.2. */
  backgroundBrightness?: number;
  /** Mirror these photo slots (e.g. make a face look toward the text). */
  flip?: Record<string, boolean>;
  /** Override the canvas background color (plain-background layouts). */
  background?: string;
}

/**
 * What the planner fills in. Geometry and styling come from the archetype
 * compiler; slots only carry choices.
 */
export interface Slots {
  /** Main text, ≤5 words. In dramatic-duo this is the left word/number. */
  headline: string;
  /** Words of the headline to color with `accentColor` (or per-word colors). */
  accentWords?: string[];
  accentColor?: AccentName;
  /** Per-word colors, e.g. { "LOTUS": "red", "METHOD": "yellow" }. Overrides accentWords. */
  wordColors?: Record<string, AccentName>;
  /**
   * Second text: the right word in dramatic-duo, the quote in inset-quote,
   * the name-tag text in sticker-cutout.
   */
  secondary?: string;
  /** Small line above the headline, e.g. a year ("1945") in series-poster. */
  kicker?: string;
  /** Two item labels for subject-labels, e.g. ["OPEN", "CLOSED"]. */
  labels?: string[];
  /** Box color for each label. */
  labelColors?: AccentName[];
  /** Photo slot key → photo id. */
  photos: Record<string, string>;
  tone?: Tone;
  type?: TypeStyle;
  /** Which side the main subject sits on (face-text, sticker-cutout). */
  side?: "left" | "right";
  tweaks?: Tweaks;
}

export interface CompileOptions {
  /** Use cutouts when a photo has one. Default true. */
  useCutouts?: boolean;
}

export type PhotoKind = "person" | "object" | "scene" | "any";

export interface PhotoSlotSpec {
  key: string;
  /** What should be in the photo, for the planner. */
  role: string;
  kind: PhotoKind;
  /** Whether the compiler needs a face box to place this photo well. */
  wantsFace: boolean;
  /** "required": layout only works as a cutout; "preferred": better with one. */
  cutout: "required" | "preferred" | "no";
  optional?: boolean;
}

export interface ArchetypeSpec {
  id: ArchetypeId;
  name: string;
  /** One line, what it looks like. */
  look: string;
  /** When the planner should pick it. */
  whenToUse: string;
  photoSlots: PhotoSlotSpec[];
  headlineWords: [number, number];
  /** What `secondary` means here, if used. */
  secondary?: string;
  /** What `kicker` means here, if used. */
  kicker?: string;
  /** Number of labels used, if any. */
  labels?: number;
  compile: (slots: Slots, photos: PhotoMeta[], options?: CompileOptions) => Document;
}

/* ------------------------------------------------------------------ */
/* Brief, plan, critique, loop                                          */
/* ------------------------------------------------------------------ */

export interface Brief {
  videoTitle: string;
  /** Angle, hook, notes from the creator. */
  angle?: string;
  /** Photos the creator picked; the planner must use them. */
  mustUsePhotoIds?: string[];
  referenceThumbnail?: { id: string; analysis: string; imageUrl?: string };
  styleHints?: string;
}

export interface PhotoChoice {
  /** Photo id from the candidates, if one fits. */
  photoId?: string;
  /** Search query to find a better photo. */
  query?: string;
  /** The specific named person, place or thing this slot must show ("Jon Taffer"), if any. */
  subject?: string;
}

export interface Concept {
  archetype: ArchetypeId;
  /** One-line idea behind the variant. */
  idea: string;
  headline: string;
  accentWords: string[];
  accentColor: AccentName;
  wordColors?: Record<string, AccentName>;
  secondary?: string;
  kicker?: string;
  labels?: string[];
  labelColors?: AccentName[];
  tone: Tone;
  type: TypeStyle;
  side?: "left" | "right";
  /** Photo slot key → choice. */
  photos: Record<string, PhotoChoice>;
  /** Slot keys whose subject faces away from where the text goes. */
  flip?: string[];
}

export interface Plan {
  concepts: Concept[];
  /** Planner model that produced it. */
  model?: string;
}

export const FIX_TYPES = [
  "headline",
  "accent",
  "enlarge_subject",
  "shrink_subject",
  "enlarge_text",
  "brighten_background",
  "darken_background",
  "flip_subject",
  "swap_side",
  "change_photo",
  "change_archetype",
  "change_font",
] as const;
export type FixType = (typeof FIX_TYPES)[number];

/** A slot-level change the loop can apply without free-form editing. */
export interface Fix {
  type: FixType;
  /** New headline (headline), word to accent (accent), photo slot (change_photo, flip_subject), archetype id, font style. */
  value?: string;
  /** Accent color name (accent). */
  color?: AccentName;
  reason?: string;
}

export interface CritiqueScores {
  /** Can the text be read at 320×180? 0–10 */
  readability: number;
  /** One clear focal point? */
  focus: number;
  contrast: number;
  emotion: number;
  /** 10 = adds to the title instead of repeating it. */
  titleSynergy: number;
}

export interface Critique {
  scores: CritiqueScores;
  /** Weighted 0–10. */
  overall: number;
  /** Text the critic read in the image (sanity check on readability). */
  readText: string;
  notes: string;
  fixes: Fix[];
  model?: string;
}

export interface Variant {
  id: string;
  archetype: ArchetypeId;
  concept: Concept;
  slots: Slots;
  document: Document;
  critiques: Critique[];
  /** Latest critique overall (0–10), or null if never critiqued. */
  score: number | null;
  /** Data URL of the latest 640×360 render, when the loop rendered it. */
  preview?: string;
  /** Photos used (for provenance and the UI). */
  photoIds: string[];
}

export type Stage = "planning" | "photos" | "cutouts" | "composing" | "critiquing" | "revising" | "done" | "error";

export interface ProgressEvent {
  stage: Stage;
  message: string;
  variantId?: string;
  /** Present when a variant was (re)composed or critiqued. */
  variant?: Variant;
}

export interface HarnessAdapters {
  llm: { chat: (req: AiChatRequest) => Promise<AiChatResponse> };
  photos: {
    search: (query: string, limit?: number) => Promise<PhotoMeta[]>;
    get: (id: string) => Promise<PhotoMeta | null>;
    /** Search the web and import results even when the library has matches (named subjects). */
    searchWeb?: (query: string, limit?: number) => Promise<PhotoMeta[]>;
    /** Make (or return) a cutout. Absent or throwing → cutout layouts fall back. */
    ensureCutout?: (id: string) => Promise<PhotoMeta>;
  };
  /** Render a document to a 640×360 JPEG data URL. Absent → no critique. */
  render?: (document: Document) => Promise<string>;
}

export interface GenerateOptions {
  variants?: number;
  maxRounds?: number;
  plannerModel?: string;
  visionModel?: string;
  signal?: AbortSignal;
  onProgress?: (event: ProgressEvent) => void;
  /** Photos to consider before searching (e.g. the user's picks). */
  candidatePhotos?: PhotoMeta[];
}

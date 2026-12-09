import type { PhotoBox } from "../../shared/api";
import { errorMessage } from "./ai";
import { normalizeHexColor, normalizeTags } from "./analysis";
import { isRecord } from "./http";
import { AI_DEFAULTS, r2ImageResolver, runChat, runDetect } from "./models";
import { getPhotoRow } from "./photos-repo";
import { type PhotoRow, stringList } from "./rows";

/** Same limit models.ts uses when inlining an image. */
const MAX_MODEL_IMAGE_BYTES = 8 * 1024 * 1024;

export const PHOTO_SYSTEM_PROMPT = `You catalogue source photos for a YouTube thumbnail designer. The designer cuts people and objects out of photos and places them beside huge text, so they need to know who or what is in each photo, the facial expression, the pose, and whether it will cut out cleanly.

Return ONLY a JSON object with:
- description: 2-3 sentences. Who or what is shown (name a person only if the provided title, filename or attribution names them, or they are unmistakably a famous public figure), their expression and pose, clothing, the setting and lighting.
- thumbnailNotes: 1-2 sentences on how useful it is for a thumbnail: framing (close-up, waist-up, full body), where the subject faces, whether the subject is cut off by the frame, background clutter, sharpness, and what headline mood it suits.
- expression: one or two lowercase words for the main face's expression (e.g. "shocked", "smiling", "angry", "serious", "laughing", "confused"), or "" if there is no visible face.
- tags: 8-15 lowercase search tags: the person's name if known, subject type (man, woman, child, dog, car, food...), expression, pose (pointing, arms crossed, hands on head), framing (close-up, waist-up), setting, lighting, notable objects, and "clean background" or "busy background".
- colors: 3-5 dominant colours as #rrggbb, most prominent first.`;

export const PHOTO_JSON_SCHEMA = {
  type: "object",
  properties: {
    description: { type: "string" },
    thumbnailNotes: { type: "string" },
    expression: { type: "string" },
    tags: { type: "array", items: { type: "string" } },
    colors: { type: "array", items: { type: "string" } },
  },
  required: ["description", "thumbnailNotes", "expression", "tags", "colors"],
} as const;

export interface PhotoAnalysis {
  description: string;
  expression: string;
  tags: string[];
  colors: string[];
}

function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

/** Coerces loose model output; null when it has no description. */
export function normalizePhotoAnalysis(raw: unknown): PhotoAnalysis | null {
  if (!isRecord(raw)) return null;
  const description = str(raw.description, 1500);
  if (!description) return null;
  const notes = str(raw.thumbnailNotes ?? raw.thumbnail_notes, 800);
  let expression = str(raw.expression, 40).toLowerCase();
  if (/^(none|n\/a|no face|null)$/.test(expression)) expression = "";
  const colors = (Array.isArray(raw.colors) ? raw.colors : [])
    .filter((c): c is string => typeof c === "string")
    .map(normalizeHexColor)
    .filter((c): c is string => c !== null);
  return {
    description: notes ? `${description}\n\nFor thumbnails: ${notes}` : description,
    expression,
    tags: normalizeTags(raw.tags, 20),
    colors: [...new Set(colors)].slice(0, 8),
  };
}

/** Keeps tags added by hand (anything not produced by the previous analysis). */
export function mergePhotoTags(current: string[], previousAi: string[], nextAi: string[]): string[] {
  const manual = current.filter((t) => !previousAi.includes(t));
  return [...new Set([...nextAi, ...manual])].slice(0, 50);
}

/** Thrown for failures retrying will not fix. */
export class PermanentPhotoError extends Error {}

async function imagePath(env: Env, row: PhotoRow): Promise<string> {
  const key = row.preview_key ?? row.original_key;
  const head = await env.BUCKET.head(key);
  if (!head) throw new PermanentPhotoError(`image missing from storage (${key})`);
  if (head.size > MAX_MODEL_IMAGE_BYTES) {
    throw new PermanentPhotoError(
      `image is ${(head.size / 1048576).toFixed(1)} MB and has no preview; re-upload it from the app or the CLI so one is made`,
    );
  }
  return `/api/photos/${row.id}/${row.preview_key ? "preview" : "original"}`;
}

/** Caption + tags with Gemma, faces and people with Moondream. */
export async function analyzePhoto(env: Env, id: string): Promise<"ready" | "missing"> {
  const row = await getPhotoRow(env.DB, id);
  if (!row) return "missing";
  await env.DB.prepare("UPDATE photos SET status = 'analyzing', error = NULL WHERE id = ?").bind(id).run();
  const resolver = r2ImageResolver(env);
  const image = await imagePath(env, row);

  const hints = [
    row.title && `Title: ${row.title}`,
    row.filename && `Filename: ${row.filename}`,
    row.attribution && `Attribution: ${row.attribution}`,
  ]
    .filter(Boolean)
    .join("\n");

  const [chat, faces, people] = await Promise.all([
    runChat(
      env,
      {
        role: "vision",
        messages: [
          { role: "system", content: PHOTO_SYSTEM_PROMPT },
          {
            role: "user",
            content: [
              { type: "text", text: `Catalogue this photo.${hints ? `\n${hints}` : ""}` },
              { type: "image_url", image_url: { url: image } },
            ],
          },
        ],
        schema: PHOTO_JSON_SCHEMA,
        maxTokens: 900,
        temperature: 0.2,
      },
      resolver,
    ),
    // Detection failures are not worth failing the caption for.
    runDetect(env, image, "face", resolver).catch((err: unknown) => errorMessage(err)),
    runDetect(env, image, "person", resolver).catch((err: unknown) => errorMessage(err)),
  ]);

  const analysis = normalizePhotoAnalysis(chat.json);
  if (!analysis) throw new PermanentPhotoError(`model returned no usable caption: ${chat.text.slice(0, 200)}`);

  const subjects: PhotoBox[] = [...(Array.isArray(faces) ? faces : []), ...(Array.isArray(people) ? people : [])];
  const detectErrors = [faces, people].filter((r): r is string => typeof r === "string");
  // Colours measured from pixels at upload beat the model's guesses.
  const measured = stringList(row.colors);
  const tags = mergePhotoTags(stringList(row.tags), stringList(row.ai_tags), analysis.tags);

  await env.DB.prepare(
    `UPDATE photos SET status = 'ready', error = ?, description = ?, expression = ?, tags = ?, ai_tags = ?, colors = ?,
       subjects = ?, model = ?, analyzed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?`,
  )
    .bind(
      detectErrors.length ? `subject detection failed: ${detectErrors[0]}`.slice(0, 500) : null,
      analysis.description,
      analysis.expression,
      JSON.stringify(tags),
      JSON.stringify(analysis.tags),
      JSON.stringify(measured.length ? measured : analysis.colors),
      JSON.stringify(subjects),
      `${chat.model} + ${AI_DEFAULTS.detect}`,
      id,
    )
    .run();
  return "ready";
}

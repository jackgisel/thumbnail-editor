import { DOCUMENT_FORMAT_GUIDE } from "@thumbnail-editor/editor-core";
import {
  ACCENT_COLORS,
  ARCHETYPE_IDS,
  ARCHETYPES,
  archetypeCatalog,
  compileArchetype,
  normalizeConcept,
  toSlots,
  TONES,
  TYPE_STYLES,
  type ArchetypeId,
  type PhotoMeta,
} from "@thumbnail-editor/harness";
import type { Photo, Thumbnail, WebPhotoProvider } from "../../shared/api";
import { HttpError } from "../lib/http";
import { toBase64 } from "../lib/images";
import {
  PROJECT_URL_BASE,
  createProject,
  getProject,
  listProjects,
  updateProject,
  validateProjectFields,
} from "../lib/projects-repo";
import { importPhoto, parseImportRequest } from "../lib/photo-ingest";
import { getPhotoRow, searchPhotos } from "../lib/photos-repo";
import { toPhoto, toThumbnail } from "../lib/rows";
import { searchWebPhotos } from "../lib/web-photos";
import {
  getThumbnailRow,
  libraryStats,
  listTags,
  parseThumbnailPatch,
  searchThumbnails,
  updateThumbnail,
} from "../lib/thumbnails-repo";
import { type Args, ToolInputError, optBool, optInt, optString, reqString } from "./args";

export const APP_ORIGIN = "https://thumbnails.jackpacklabs.com";
const MAX_INLINE_ORIGINAL = 1.5 * 1024 * 1024;

export type ToolContent = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };
export interface ToolResult {
  content: ToolContent[];
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
}

export interface ToolDefinition {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean };
  run: (env: Env, args: Args) => Promise<ToolResult>;
}

const text = (value: unknown): ToolResult => ({
  content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }],
});

function urls(t: Thumbnail) {
  return {
    previewUrl: APP_ORIGIN + t.previewUrl,
    originalUrl: APP_ORIGIN + t.originalUrl,
    libraryUrl: `${APP_ORIGIN}/library/${t.id}`,
  };
}

function compact(t: Thumbnail) {
  return {
    id: t.id,
    status: t.status,
    favorite: t.favorite,
    description: t.description,
    ocrText: t.ocrText,
    tags: t.tags,
    layout: t.layout,
    whyItWorks: t.analysis?.whyItWorks ?? "",
    videoTitle: t.videoTitle,
    channel: t.channel,
    ...urls(t),
  };
}

/** Photo-library item for tools. `src` / `cutoutSrc` are the same-origin paths to put in an image layer's `src`. */
function compactPhoto(p: Photo) {
  return {
    id: p.id,
    title: p.title,
    status: p.status,
    favorite: p.favorite,
    description: p.description,
    expression: p.expression,
    tags: p.tags,
    colors: p.colors,
    width: p.width,
    height: p.height,
    subjects: p.subjects,
    src: p.url,
    cutoutSrc: p.cutoutUrl,
    cutoutBox: p.cutoutBox,
    license: p.license,
    attribution: p.attribution,
    previewUrl: APP_ORIGIN + p.previewUrl,
    photoUrl: `${APP_ORIGIN}/photos/${p.id}`,
  };
}

const documentSchema = {
  type: "object",
  description: "Editor document JSON. Call get_editor_format first for the full specification.",
  properties: {
    width: { type: "number" },
    height: { type: "number" },
    background: { type: "string" },
    layers: { type: "array", items: { type: "object" } },
  },
  required: ["width", "height", "background", "layers"],
};

function projectResult(project: { id: string }, data: unknown, warnings: string[] = []): ToolResult {
  return text({ url: PROJECT_URL_BASE + project.id, project: data, ...(warnings.length ? { warnings } : {}) });
}

/** Maps API validation errors to tool input errors so they come back as isError results. */
async function guard<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof HttpError) throw new ToolInputError(err.detail ? `${err.message}: ${err.detail}` : err.message);
    throw err;
  }
}

export const TOOLS: ToolDefinition[] = [
  {
    name: "search_thumbnails",
    title: "Search thumbnail library",
    description:
      "Full-text search over the owner's library of great YouTube thumbnails. Each item was AI-analysed: description, verbatim on-image text (ocrText), tags, layout and why it works. Use it to find inspiration for a video topic, a style (e.g. 'red arrow', 'shocked face', 'before after'), or text patterns. Omit query to list the newest. Returns a compact list; call get_thumbnail for the full analysis, recreate recipe and the image.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Free-text search (words are ANDed, last word prefix-matched)." },
        tag: { type: "string", description: "Only items with this exact tag (see list_tags)." },
        favorite: { type: "boolean", description: "Only favourites when true." },
        limit: { type: "integer", minimum: 1, maximum: 50, default: 20 },
      },
    },
    annotations: { readOnlyHint: true },
    run: async (env, args) => {
      const result = await searchThumbnails(env.DB, {
        q: optString(args, "query", 500),
        tag: optString(args, "tag", 100),
        favorite: optBool(args, "favorite"),
        limit: optInt(args, "limit", 1, 50) ?? 20,
      });
      return text({ total: result.total, returned: result.items.length, items: result.items.map(compact) });
    },
  },
  {
    name: "get_thumbnail",
    title: "Get thumbnail",
    description:
      "Full record for one library thumbnail: the complete AI analysis (description, ocrText, tags, colours, layout, whyItWorks, a step-by-step 'recreate' recipe for the editor, emotion), the owner's notes, and the image itself (a downscaled preview) so you can look at it.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Thumbnail id from search_thumbnails." },
        include_image: { type: "boolean", default: true, description: "Attach the preview image." },
      },
      required: ["id"],
    },
    annotations: { readOnlyHint: true },
    run: async (env, args) => {
      const row = await getThumbnailRow(env.DB, reqString(args, "id", 100));
      if (!row) throw new ToolInputError("thumbnail not found");
      const t = toThumbnail(row);
      const { analysis, previewUrl: _p, originalUrl: _o, ...rest } = t;
      const content: ToolContent[] = [{ type: "text", text: JSON.stringify({ ...rest, ...urls(t), analysis }, null, 2) }];
      if (optBool(args, "include_image") !== false) {
        const key = row.preview_key ?? row.original_key;
        const obj = await env.BUCKET.get(key);
        if (!obj) {
          content.push({ type: "text", text: "Note: image file is missing from storage." });
        } else if (!row.preview_key && obj.size > MAX_INLINE_ORIGINAL) {
          content.push({ type: "text", text: `Note: no preview exists and the original is ${(obj.size / 1048576).toFixed(1)} MB, so the image was not attached. View it at ${urls(t).originalUrl}` });
        } else {
          const data = toBase64(new Uint8Array(await obj.arrayBuffer()));
          content.push({ type: "image", data, mimeType: obj.httpMetadata?.contentType ?? row.content_type });
        }
      }
      return { content };
    },
  },
  {
    name: "list_tags",
    title: "List tags",
    description: "All tags in the library with how many thumbnails use each, most common first. Useful to discover styles and niches before searching.",
    inputSchema: { type: "object", properties: { limit: { type: "integer", minimum: 1, maximum: 500, default: 200 } } },
    annotations: { readOnlyHint: true },
    run: async (env, args) => text(await listTags(env.DB, optInt(args, "limit", 1, 500) ?? 200)),
  },
  {
    name: "library_stats",
    title: "Library stats",
    description: "Counts: total thumbnails, by analysis status (pending/analyzing/ready/failed), favourites and projects.",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true },
    run: async (env) => text(await libraryStats(env.DB)),
  },
  {
    name: "get_editor_format",
    title: "Editor document format",
    description:
      "The JSON document format used by the thumbnail editor (canvas size, layer types and fields, design tips, example). Read this before create_project or update_project.",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true },
    run: async () => text(DOCUMENT_FORMAT_GUIDE),
  },
  {
    name: "list_projects",
    title: "List projects",
    description: "Editor projects (thumbnails being made), newest first, with their URLs and referenced library thumbnails.",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true },
    run: async (env) =>
      text((await listProjects(env.DB)).map((p) => ({ ...p, url: PROJECT_URL_BASE + p.id, previewUrl: p.previewUrl ? APP_ORIGIN + p.previewUrl : null }))),
  },
  {
    name: "get_project",
    title: "Get project",
    description: "One editor project including its full document JSON.",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
    annotations: { readOnlyHint: true },
    run: async (env, args) => {
      const project = await getProject(env.DB, reqString(args, "id", 100));
      if (!project) throw new ToolInputError("project not found");
      return projectResult(project, project);
    },
  },
  {
    name: "create_project",
    title: "Create project",
    description:
      "Create a new editor project from a document (see get_editor_format), e.g. a recreation or remix of library thumbnails. Returns the project URL the owner can open in the editor.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        document: documentSchema,
        reference_ids: { type: "array", items: { type: "string" }, description: "Library thumbnail ids used as inspiration." },
      },
      required: ["name", "document"],
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
    run: async (env, args) =>
      guard(async () => {
        const fields = validateProjectFields({ name: args.name, document: args.document, referenceIds: args.reference_ids }, true);
        const project = await createProject(env.DB, fields);
        return projectResult(project, { id: project.id, name: project.name, referenceIds: project.referenceIds }, fields.warnings);
      }),
  },
  {
    name: "update_project",
    title: "Update project",
    description: "Rename a project and/or replace its whole document (validated). Fetch it with get_project first to edit incrementally.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" }, name: { type: "string" }, document: documentSchema },
      required: ["id"],
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    run: async (env, args) =>
      guard(async () => {
        const id = reqString(args, "id", 100);
        const fields = validateProjectFields({ name: args.name, document: args.document }, false);
        const project = await updateProject(env.DB, id, fields);
        if (!project) throw new ToolInputError("project not found");
        return projectResult(project, { id: project.id, name: project.name, updatedAt: project.updatedAt }, fields.warnings);
      }),
  },
  {
    name: "update_thumbnail",
    title: "Update thumbnail",
    description: "Edit a library thumbnail's notes, tags (replaces the full list) or favourite flag.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        notes: { type: "string" },
        tags: { type: "array", items: { type: "string" } },
        favorite: { type: "boolean" },
      },
      required: ["id"],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    run: async (env, args) =>
      guard(async () => {
        const id = reqString(args, "id", 100);
        const patch = parseThumbnailPatch(
          Object.fromEntries(Object.entries(args).filter(([k]) => ["notes", "tags", "favorite"].includes(k))),
        );
        const row = await updateThumbnail(env.DB, id, patch);
        if (!row) throw new ToolInputError("thumbnail not found");
        return text(compact(toThumbnail(row)));
      }),
  },
  {
    name: "search_photos",
    title: "Search photo library",
    description:
      "Full-text search over the owner's source photo library (people, faces, objects to put in thumbnails). Each photo has an AI caption, expression, tags, colours and detected subject boxes (label 'face' or 'person', fractions 0-1 of the image). Photos with a background-removed cutout have cutoutSrc (a transparent PNG the same size as the original) and cutoutBox (its opaque area). To place one in an editor document use an image layer with src = cutoutSrc (or src), photoId = id, and crop = cutoutBox (x/y/width/height) to trim the empty margin. Omit query to list the newest.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Free-text search, e.g. 'shocked man', 'pointing', 'laptop'." },
        tag: { type: "string", description: "Only photos with this exact tag." },
        has_cutout: { type: "boolean", description: "Only photos that already have a background-removed cutout." },
        favorite: { type: "boolean", description: "Only favourites when true." },
        limit: { type: "integer", minimum: 1, maximum: 50, default: 20 },
      },
    },
    annotations: { readOnlyHint: true },
    run: async (env, args) => {
      const result = await searchPhotos(env.DB, {
        q: optString(args, "query", 500),
        tag: optString(args, "tag", 100),
        favorite: optBool(args, "favorite"),
        hasCutout: optBool(args, "has_cutout"),
        limit: optInt(args, "limit", 1, 50) ?? 20,
      });
      return text({ total: result.total, returned: result.items.length, items: result.items.map(compactPhoto) });
    },
  },
  {
    name: "get_photo",
    title: "Get photo",
    description:
      "One library photo: caption, expression, tags, colours, subject boxes, cutout info, license/credit and notes, plus the image itself (a downscaled preview) so you can look at it.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Photo id from search_photos." },
        include_image: { type: "boolean", default: true, description: "Attach the preview image." },
      },
      required: ["id"],
    },
    annotations: { readOnlyHint: true },
    run: async (env, args) => {
      const row = await getPhotoRow(env.DB, reqString(args, "id", 100));
      if (!row) throw new ToolInputError("photo not found");
      const p = toPhoto(row);
      const details = { ...compactPhoto(p), notes: p.notes, source: p.source, sourcePage: p.sourcePage, error: p.error, createdAt: p.createdAt };
      const content: ToolContent[] = [{ type: "text", text: JSON.stringify(details, null, 2) }];
      if (optBool(args, "include_image") !== false) {
        const key = row.preview_key ?? row.original_key;
        const obj = await env.BUCKET.get(key);
        if (!obj) {
          content.push({ type: "text", text: "Note: image file is missing from storage." });
        } else if (!row.preview_key && obj.size > MAX_INLINE_ORIGINAL) {
          content.push({ type: "text", text: `Note: no preview exists and the original is ${(obj.size / 1048576).toFixed(1)} MB, so the image was not attached. View it at ${details.photoUrl}` });
        } else {
          const data = toBase64(new Uint8Array(await obj.arrayBuffer()));
          content.push({ type: "image", data, mimeType: obj.httpMetadata?.contentType ?? row.content_type });
        }
      }
      return { content };
    },
  },
  {
    name: "search_web_photos",
    title: "Search web photos",
    description:
      "Search freely licensed photos on Openverse (only licenses allowing commercial use and modification) or Wikimedia Commons (best for public figures; check each license). Nothing is saved: pass a result's url (and thumbnailUrl as preview_url) to import_photo to add it to the library.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        provider: { type: "string", enum: ["openverse", "wikimedia"], default: "openverse" },
        page: { type: "integer", minimum: 1, maximum: 50, default: 1 },
      },
      required: ["query"],
    },
    annotations: { readOnlyHint: true },
    run: async (_env, args) =>
      guard(async () => {
        const provider = (optString(args, "provider", 20) ?? "openverse") as WebPhotoProvider;
        if (provider !== "openverse" && provider !== "wikimedia") throw new ToolInputError("provider must be openverse or wikimedia");
        return text(await searchWebPhotos(reqString(args, "query", 200), provider, optInt(args, "page", 1, 50) ?? 1));
      }),
  },
  {
    name: "import_photo",
    title: "Import photo",
    description:
      "Download a public image URL (http/https, max 25 MB, JPEG/PNG/WebP/GIF) into the photo library, keeping its license and credit. Identical files are deduplicated. AI tagging and face detection run in the background (status 'pending' until done). Background removal runs in the owner's browser from the Photos page, so a new import has no cutout yet.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "Direct image URL (e.g. a search_web_photos result's url)." },
        preview_url: { type: "string", description: "Smaller copy of the same image, stored as the preview (e.g. thumbnailUrl)." },
        title: { type: "string" },
        source_page: { type: "string", description: "Human page for the image." },
        license: { type: "string" },
        attribution: { type: "string" },
        tags: { type: "array", items: { type: "string" } },
      },
      required: ["url"],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    run: async (env, args) =>
      guard(async () => {
        const req = parseImportRequest({
          url: args.url,
          previewUrl: args.preview_url,
          title: args.title,
          sourcePage: args.source_page,
          license: args.license,
          attribution: args.attribution,
          tags: args.tags,
        });
        const { result } = await importPhoto(env, req);
        return text({ duplicate: result.duplicate, photo: compactPhoto(result.photo) });
      }),
  },  {
    name: "list_archetypes",
    title: "List thumbnail archetypes",
    description:
      "The proven thumbnail layouts compose_thumbnail can build (face + text, versus split, three panels, labels, dramatic duo, sticker cutout, inset + quote, poster text): what each looks like, when to use it, its photo slots and its text slots. Code does the geometry and styling, so you only choose a layout and fill slots.",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true },
    run: async () =>
      text({
        catalog: archetypeCatalog(),
        archetypes: Object.values(ARCHETYPES).map((a) => ({
          id: a.id,
          name: a.name,
          look: a.look,
          whenToUse: a.whenToUse,
          photoSlots: a.photoSlots.map(({ key, role, kind, wantsFace, cutout, optional }) => ({ key, role, kind, wantsFace, cutout, optional: !!optional })),
          headlineWords: a.headlineWords,
          secondary: a.secondary ?? null,
          labels: a.labels ?? 0,
        })),
        accentColors: ACCENT_COLORS,
        tones: TONES,
        typeStyles: { impact: "Anton", condensed: "Bebas Neue", tall: "League Gothic", wide: "Montserrat Black" },
      }),
  },
  {
    name: "compose_thumbnail",
    title: "Compose thumbnail",
    description:
      "Build a finished 1280×720 thumbnail from an archetype (see list_archetypes) plus slots: photo ids from the photo library per slot, a ≤5-word headline, accent words and colors. Faces are placed and sized from detected face boxes, cutouts are used when the photo has one, and text is auto-fitted with outline and shadow. Creates an editor project and returns its URL; refine it with get_project/update_project.",
    inputSchema: {
      type: "object",
      properties: {
        archetype: { type: "string", enum: [...ARCHETYPE_IDS] },
        name: { type: "string", description: "Project name. Defaults to the headline." },
        photos: { type: "object", description: "Photo slot key → photo library id, e.g. { \"subject\": \"<id>\" }.", additionalProperties: { type: "string" } },
        headline: { type: "string", description: "≤5 words. In dramatic-duo, the left word/number." },
        accent_words: { type: "array", items: { type: "string" }, description: "Headline words to color." },
        accent_color: { type: "string", enum: Object.keys(ACCENT_COLORS) },
        word_colors: { type: "object", description: "Per-word colors, e.g. { \"LOTUS\": \"red\" }.", additionalProperties: { type: "string" } },
        secondary: { type: "string", description: "dramatic-duo right word, inset-quote quote, sticker-cutout name tag." },
        kicker: { type: "string", description: "series-poster: small line above the name, e.g. a year." },
        labels: { type: "array", items: { type: "string" }, description: "subject-labels: two labels." },
        label_colors: { type: "array", items: { type: "string" } },
        tone: { type: "string", enum: [...TONES] },
        type: { type: "string", enum: [...TYPE_STYLES], description: "Headline font style." },
        side: { type: "string", enum: ["left", "right"], description: "Where the main person goes (face-text, sticker-cutout)." },
        flip: { type: "array", items: { type: "string" }, description: "Photo slot keys to mirror (make a face look toward the text)." },
        reference_ids: { type: "array", items: { type: "string" }, description: "Library thumbnails used as inspiration." },
      },
      required: ["archetype", "photos"],
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
    run: async (env, args) =>
      guard(async () => {
        const archetype = reqString(args, "archetype", 40) as ArchetypeId;
        const spec = ARCHETYPES[archetype];
        if (!spec) throw new ToolInputError(`archetype must be one of ${ARCHETYPE_IDS.join(", ")}`);
        const rawPhotos = args.photos && typeof args.photos === "object" && !Array.isArray(args.photos) ? (args.photos as Record<string, unknown>) : {};
        const photoIds: Record<string, string> = {};
        const photos: PhotoMeta[] = [];
        const missing: string[] = [];
        for (const slot of spec.photoSlots) {
          const id = rawPhotos[slot.key];
          if (typeof id !== "string" || !id) continue;
          const row = await getPhotoRow(env.DB, id.slice(0, 100));
          if (!row) {
            missing.push(`${slot.key}: photo ${id} not found`);
            continue;
          }
          photos.push(toPhoto(row));
          photoIds[slot.key] = row.id;
        }
        for (const slot of spec.photoSlots) if (!slot.optional && !photoIds[slot.key]) missing.push(`${slot.key}: no photo (${slot.role})`);
        const concept = normalizeConcept(
          {
            archetype,
            headline: args.headline,
            accentWords: args.accent_words,
            accentColor: args.accent_color,
            wordColors: args.word_colors,
            secondary: args.secondary,
            kicker: args.kicker,
            labels: args.labels,
            labelColors: args.label_colors,
            tone: args.tone,
            type: args.type,
            side: args.side,
            flip: args.flip,
          },
          photos,
        );
        const notes: string[] = [];
        for (const slot of spec.photoSlots) {
          const p = photos.find((x) => x.id === photoIds[slot.key]);
          if (p && slot.cutout === "required" && !p.cutoutUrl)
            notes.push(`${slot.key}: photo ${p.id} has no cutout, so it is shown as a framed photo. Make one in the app (Photos → Remove background) and compose again for the sticker look.`);
        }
        if (spec.labels && (concept.labels?.length ?? 0) < spec.labels) notes.push(`${archetype} needs ${spec.labels} labels; without them the thumbnail has no text.`);
        if (!spec.labels && spec.headlineWords[1] > 0 && !concept.headline) notes.push("No headline given; the thumbnail has no main text.");
        const document = compileArchetype(archetype, toSlots({ concept, photoIds, tweaks: {} }), photos);
        const name = optString(args, "name", 200) || concept.headline || concept.labels?.join(" / ") || spec.name;
        const fields = validateProjectFields({ name, document, referenceIds: args.reference_ids }, true);
        const project = await createProject(env.DB, fields);
        return projectResult(
          project,
          {
            id: project.id,
            name: project.name,
            archetype,
            headline: concept.headline,
            photos: photoIds,
            layers: document.layers.map((l) => l.name),
            ...(missing.length ? { missingPhotos: missing } : {}),
            ...(notes.length ? { notes } : {}),
            cutoutsUsed: photos.filter((p) => p.cutoutUrl).map((p) => p.id),
          },
          fields.warnings,
        );
      }),
  },
];

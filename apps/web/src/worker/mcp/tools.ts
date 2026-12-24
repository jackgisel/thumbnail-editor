import { DOCUMENT_FORMAT_GUIDE } from "@thumbnail-editor/editor-core";
import type { Thumbnail } from "../../shared/api";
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
import { toThumbnail } from "../lib/rows";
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
];

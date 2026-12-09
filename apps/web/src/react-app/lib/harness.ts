/**
 * Browser adapters for @thumbnail-editor/harness: the AI proxy, the photo
 * library (with web search + import fallback and on-device face detection
 * for fresh imports), in-browser background removal, and canvas rendering.
 */
import { exportDocumentPng, type Document } from "@thumbnail-editor/editor-core";
import { rankWebPhotos, titleMatch, type HarnessAdapters, type PhotoMeta } from "@thumbnail-editor/harness";
import type { AiChatRequest, AiChatResponse, AiModelConfig, Photo, PhotoBox } from "../../shared/api";
import { api, ApiError } from "./api";
import { removeBackground } from "./background-removal";

async function postJson<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    credentials: "same-origin",
    signal,
  });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    let detail: string | undefined;
    try {
      const b = (await res.json()) as { error?: string; detail?: string };
      if (b.error) message = b.error;
      detail = b.detail;
    } catch {
      // non-JSON
    }
    throw new ApiError(res.status, message, detail);
  }
  return (await res.json()) as T;
}

export const aiApi = {
  models: async (): Promise<AiModelConfig> => {
    const res = await fetch("/api/ai/models", { credentials: "same-origin" });
    if (!res.ok) throw new ApiError(res.status, "Couldn't load AI models");
    return (await res.json()) as AiModelConfig;
  },
  chat: (req: AiChatRequest, signal?: AbortSignal) => postJson<AiChatResponse>("/api/ai/chat", req, signal),
  detect: (image: string, target: string, signal?: AbortSignal) =>
    postJson<{ boxes: PhotoBox[] }>("/api/ai/detect", { image, target }, signal),
};

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error ?? new Error("read failed"));
    r.readAsDataURL(blob);
  });
}

/** 640×360 JPEG data URL of a document (what the critic sees). */
export async function renderPreview(doc: Document): Promise<string> {
  const blob = await exportDocumentPng(doc, { type: "image/jpeg", quality: 0.85, scale: 0.5 });
  return blobToDataUrl(blob);
}

export type AdapterOptions = {
  /** Search Openverse/Wikimedia and import results when the library has nothing. */
  findWebPhotos?: boolean;
  signal?: AbortSignal;
  /** Called when a photo is imported or gets a cutout, so the UI can show it. */
  onPhoto?: (photo: Photo) => void;
  log?: (message: string) => void;
};

/**
 * Faces for photos whose analysis has not run yet (fresh imports): ask the
 * detect model directly so layouts can still be face-aware. Cached per id.
 */
const faceCache = new Map<string, Promise<PhotoBox[]>>();
async function withFaces(p: Photo, signal?: AbortSignal): Promise<PhotoMeta> {
  if (p.subjects?.length || p.status === "ready") return p;
  if (!faceCache.has(p.id)) {
    faceCache.set(
      p.id,
      aiApi
        .detect(p.previewUrl || p.url, "face", signal)
        .then((r) => r.boxes.map((b) => ({ ...b, label: "face" })))
        .catch(() => []),
    );
  }
  const faces = await faceCache.get(p.id)!;
  return { ...p, subjects: faces };
}

export function createBrowserAdapters(opts: AdapterOptions = {}): HarnessAdapters {
  const { signal } = opts;
  const imported = new Map<string, Photo[]>();

  const webFallback = async (query: string, limit: number, why = `Nothing in the library for “${query}”`, max = 3): Promise<Photo[]> => {
    if (!opts.findWebPhotos) return [];
    if (imported.has(query)) return imported.get(query)!;
    opts.log?.(`${why}; importing from the web…`);
    // Commons has real photos of named people and places; Openverse covers
    // generic subjects. Search both, keep big photographs, best match first.
    const [commons, openverse] = await Promise.all([
      api.webPhotos.search(query, "wikimedia", 1, signal).catch(() => null),
      api.webPhotos.search(query, "openverse", 1, signal).catch(() => null),
    ]);
    const ranked = rankWebPhotos([...(commons?.items ?? []), ...(openverse?.items ?? [])], query);
    // When some titles name every query word (e.g. the person), import only those:
    // imports are tagged with the query, so an off-topic one would pass as a match later.
    const exact = ranked.filter((w) => titleMatch(w.title, query) === 1);
    const items = (exact.length ? exact : ranked).slice(0, Math.min(limit, max));
    const out: Photo[] = [];
    for (const w of items) {
      try {
        const r = await api.photos.import({
          url: w.url,
          title: w.title,
          sourcePage: w.sourcePage,
          license: w.license,
          attribution: w.attribution,
          // Only query words the result's own title contains: a tag is a claim about the photo.
          tags: query.split(/\s+/).filter((t) => titleMatch(w.title, t) === 1).slice(0, 4),
        });
        out.push(r.photo);
        opts.onPhoto?.(r.photo);
      } catch {
        // skip images the Worker can't fetch
      }
    }
    imported.set(query, out);
    return out;
  };

  return {
    llm: { chat: (req) => aiApi.chat(req, signal) },
    photos: {
      search: async (query, limit = 8) => {
        const res = await api.photos.search({ q: query, limit }, signal).catch(() => null);
        let items: Photo[] = res?.items ?? [];
        if (!items.length) {
          // Full-text search is AND-ish; retry with the single most specific word.
          const word = query.split(/\s+/).sort((a, b) => b.length - a.length)[0];
          if (word && word !== query) items = (await api.photos.search({ q: word, limit }, signal).catch(() => null))?.items ?? [];
        }
        if (!items.length) items = await webFallback(query, limit);
        return Promise.all(items.map((p) => withFaces(p, signal)));
      },
      searchWeb: async (query, limit = 6) => {
        const items = await webFallback(query, limit, `Looking for portraits of ${query}`, 6);
        return Promise.all(items.map((p) => withFaces(p, signal)));
      },
      get: async (id) => {
        const p = await api.photos.get(id, signal).catch(() => null);
        return p ? withFaces(p, signal) : null;
      },
      ensureCutout: async (id) => {
        const p = await api.photos.get(id, signal);
        if (p.cutoutUrl && p.cutoutBox) return withFaces(p, signal);
        opts.log?.(`Removing the background from “${p.title || p.filename}”…`);
        const res = await fetch(p.url, { credentials: "same-origin", signal });
        if (!res.ok) throw new Error(`couldn't load the photo (${res.status})`);
        const cut = await removeBackground(await res.blob());
        if (!cut.box) throw new Error("no subject found");
        const updated = await api.photos.putCutout(id, cut.png, cut.box);
        opts.onPhoto?.(updated);
        return withFaces(updated, signal);
      },
    },
    render: renderPreview,
  };
}

import type {
  AnalysisStatus,
  ApiError as ApiErrorBody,
  LibraryStats,
  Photo,
  PhotoBox,
  PhotoImportRequest,
  PhotoList,
  PhotoPatch,
  PhotoUploadResult,
  WebPhoto,
  WebPhotoList,
  WebPhotoProvider,
  Project,
  ProjectInput,
  ProjectSummary,
  TagCount,
  Thumbnail,
  ThumbnailList,
  ThumbnailPatch,
  UploadResult,
} from "../../shared/api";

export type {
  AnalysisStatus,
  LibraryStats,
  Photo,
  PhotoBox,
  PhotoImportRequest,
  PhotoList,
  PhotoPatch,
  PhotoUploadResult,
  WebPhoto,
  WebPhotoList,
  WebPhotoProvider,
  Project,
  ProjectInput,
  ProjectSummary,
  TagCount,
  Thumbnail,
  ThumbnailList,
  ThumbnailPatch,
  UploadResult,
};

export class ApiError extends Error {
  readonly status: number;
  readonly detail?: string;
  constructor(status: number, message: string, detail?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

type UnauthorizedListener = () => void;
const unauthorizedListeners = new Set<UnauthorizedListener>();

/** Subscribe to "any request came back 401". Returns an unsubscribe fn. */
export function onUnauthorized(listener: UnauthorizedListener): () => void {
  unauthorizedListeners.add(listener);
  return () => unauthorizedListeners.delete(listener);
}

async function parseError(res: Response): Promise<ApiError> {
  let message = `Request failed (${res.status})`;
  let detail: string | undefined;
  try {
    const body = (await res.json()) as Partial<ApiErrorBody>;
    if (body.error) message = body.error;
    detail = body.detail;
  } catch {
    // non-JSON error body
  }
  return new ApiError(res.status, message, detail);
}

type RequestOptions = {
  method?: string;
  json?: unknown;
  body?: BodyInit;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /** Skip global 401 handling (used by auth endpoints). */
  silent401?: boolean;
};

async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { ...opts.headers };
  let body = opts.body;
  if (opts.json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(opts.json);
  }
  let res: Response;
  try {
    res = await fetch(path, {
      method: opts.method ?? (body ? "POST" : "GET"),
      headers,
      body,
      credentials: "same-origin",
      signal: opts.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new ApiError(0, "Network error. Check your connection and try again.");
  }
  if (res.status === 401 && !opts.silent401) {
    unauthorizedListeners.forEach((l) => l());
  }
  if (!res.ok) throw await parseError(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export type ThumbnailQuery = {
  q?: string;
  tag?: string;
  status?: AnalysisStatus | "";
  favorite?: boolean;
  cursor?: string | null;
  limit?: number;
};

function qs(params: Record<string, string | number | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "") continue;
    sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export type UploadMeta = {
  preview?: Blob;
  width?: number;
  height?: number;
  /** Dominant colors measured from pixels (#rrggbb). */
  colors?: string[];
  sourceUrl?: string;
  videoTitle?: string;
  channel?: string;
  notes?: string;
};

export type PhotoQuery = {
  q?: string;
  tag?: string;
  favorite?: boolean;
  /** Only photos that already have a background-removed cutout. */
  hasCutout?: boolean;
  cursor?: string | null;
  limit?: number;
};

export type PhotoUploadMeta = {
  preview?: Blob;
  width?: number;
  height?: number;
  colors?: string[];
  title?: string;
  tags?: string[];
  sourceUrl?: string;
  sourcePage?: string;
  license?: string;
  attribution?: string;
};

/** XHR upload so we get progress events (fetch has no upload progress). */
function uploadWithProgress<T>(
  url: string,
  form: FormData,
  onProgress?: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.withCredentials = true;
    xhr.responseType = "text";
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      let parsed: unknown = null;
      try {
        parsed = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        parsed = null;
      }
      if (xhr.status === 401) unauthorizedListeners.forEach((l) => l());
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(parsed as T);
      } else {
        const body = (parsed ?? {}) as Partial<ApiErrorBody>;
        reject(
          new ApiError(xhr.status, body.error ?? `Upload failed (${xhr.status})`, body.detail),
        );
      }
    };
    xhr.onerror = () => reject(new ApiError(0, "Network error during upload"));
    xhr.onabort = () => reject(new DOMException("Aborted", "AbortError"));
    signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(form);
  });
}

export const api = {
  auth: {
    me: () =>
      request<{ authenticated: boolean }>("/api/auth/me", { silent401: true }),
    login: (token: string) =>
      request<{ authenticated: true }>("/api/auth/login", {
        method: "POST",
        json: { token },
        silent401: true,
      }),
    logout: () =>
      request<{ authenticated: false }>("/api/auth/logout", {
        method: "POST",
        silent401: true,
      }),
  },

  thumbnails: {
    list: (query: ThumbnailQuery = {}, signal?: AbortSignal) =>
      request<ThumbnailList>(
        `/api/thumbnails${qs({
          q: query.q?.trim(),
          tag: query.tag,
          status: query.status,
          favorite: query.favorite ? 1 : undefined,
          cursor: query.cursor,
          limit: query.limit,
        })}`,
        { signal },
      ),
    get: (id: string, signal?: AbortSignal) =>
      request<Thumbnail>(`/api/thumbnails/${encodeURIComponent(id)}`, { signal }),
    patch: (id: string, patch: ThumbnailPatch) =>
      request<Thumbnail>(`/api/thumbnails/${encodeURIComponent(id)}`, {
        method: "PATCH",
        json: patch,
      }),
    remove: (id: string) =>
      request<{ ok: true }>(`/api/thumbnails/${encodeURIComponent(id)}`, {
        method: "DELETE",
      }),
    analyze: (id: string) =>
      request<Thumbnail>(`/api/thumbnails/${encodeURIComponent(id)}/analyze`, {
        method: "POST",
      }),
    analyzePending: () =>
      request<{ queued: number }>("/api/thumbnails/analyze-pending", { method: "POST" }),
    upload: (
      file: File,
      meta: UploadMeta = {},
      onProgress?: (fraction: number) => void,
      signal?: AbortSignal,
    ) => {
      const form = new FormData();
      form.append("file", file, file.name);
      if (meta.preview) form.append("preview", meta.preview, "preview.webp");
      if (meta.width) form.append("width", String(meta.width));
      if (meta.height) form.append("height", String(meta.height));
      if (meta.colors?.length) form.append("colors", JSON.stringify(meta.colors));
      if (meta.sourceUrl) form.append("source_url", meta.sourceUrl);
      if (meta.videoTitle) form.append("video_title", meta.videoTitle);
      if (meta.channel) form.append("channel", meta.channel);
      if (meta.notes) form.append("notes", meta.notes);
      return uploadWithProgress<UploadResult>("/api/thumbnails", form, onProgress, signal);
    },
    originalUrl: (id: string) => `/api/thumbnails/${encodeURIComponent(id)}/original`,
    previewUrl: (id: string) => `/api/thumbnails/${encodeURIComponent(id)}/preview`,
  },

  tags: () => request<TagCount[]>("/api/tags"),
  stats: () => request<LibraryStats>("/api/stats"),

  projects: {
    list: () => request<ProjectSummary[]>("/api/projects"),
    get: (id: string, signal?: AbortSignal) =>
      request<Project>(`/api/projects/${encodeURIComponent(id)}`, { signal }),
    create: (input: ProjectInput) =>
      request<Project>("/api/projects", { method: "POST", json: input }),
    update: (id: string, input: ProjectInput, opts: { keepalive?: boolean } = {}) => {
      const body = JSON.stringify(input);
      // Browsers cap keepalive bodies at 64 KB; larger saves use a normal request.
      if (opts.keepalive && body.length < 60_000) {
        // Used while the page is unloading; fire and forget.
        return fetch(`/api/projects/${encodeURIComponent(id)}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body,
          credentials: "same-origin",
          keepalive: true,
        }).then(() => undefined as unknown as Project);
      }
      return request<Project>(`/api/projects/${encodeURIComponent(id)}`, {
        method: "PUT",
        json: input,
      });
    },
    remove: (id: string) =>
      request<{ ok: true }>(`/api/projects/${encodeURIComponent(id)}`, {
        method: "DELETE",
      }),
    putPreview: (id: string, png: Blob) =>
      request<{ previewUrl: string }>(`/api/projects/${encodeURIComponent(id)}/preview`, {
        method: "PUT",
        body: png,
        headers: { "Content-Type": "image/png" },
      }),
  },

  photos: {
    /** Search/browse the photo library (q is full text; cutout: only photos with a cutout). */
    search: (query: PhotoQuery = {}, signal?: AbortSignal) =>
      request<PhotoList>(
        `/api/photos${qs({
          q: query.q?.trim(),
          tag: query.tag,
          favorite: query.favorite ? 1 : undefined,
          cutout: query.hasCutout ? 1 : undefined,
          cursor: query.cursor,
          limit: query.limit,
        })}`,
        { signal },
      ),
    get: (id: string, signal?: AbortSignal) => request<Photo>(`/api/photos/${encodeURIComponent(id)}`, { signal }),
    tags: () => request<TagCount[]>("/api/photos/tags"),
    patch: (id: string, patch: PhotoPatch) =>
      request<Photo>(`/api/photos/${encodeURIComponent(id)}`, { method: "PATCH", json: patch }),
    remove: (id: string) => request<{ ok: true }>(`/api/photos/${encodeURIComponent(id)}`, { method: "DELETE" }),
    analyze: (id: string) => request<Photo>(`/api/photos/${encodeURIComponent(id)}/analyze`, { method: "POST" }),
    upload: (file: File, meta: PhotoUploadMeta = {}, onProgress?: (fraction: number) => void, signal?: AbortSignal) => {
      const form = new FormData();
      form.append("file", file, file.name);
      if (meta.preview) form.append("preview", meta.preview, "preview.webp");
      if (meta.width) form.append("width", String(meta.width));
      if (meta.height) form.append("height", String(meta.height));
      if (meta.colors?.length) form.append("colors", JSON.stringify(meta.colors));
      if (meta.title) form.append("title", meta.title);
      if (meta.tags?.length) form.append("tags", JSON.stringify(meta.tags));
      if (meta.sourceUrl) form.append("source_url", meta.sourceUrl);
      if (meta.sourcePage) form.append("source_page", meta.sourcePage);
      if (meta.license) form.append("license", meta.license);
      if (meta.attribution) form.append("attribution", meta.attribution);
      return uploadWithProgress<PhotoUploadResult>("/api/photos", form, onProgress, signal);
    },
    /** The Worker downloads the image (public http/https URLs only). */
    import: (req: PhotoImportRequest) => request<PhotoUploadResult>("/api/photos/import", { method: "POST", json: req }),
    /** Store a background-removed PNG (same pixel size as the original) and its opaque box. */
    putCutout: (id: string, png: Blob, box: PhotoBox) => {
      const form = new FormData();
      form.append("file", png, "cutout.png");
      form.append("box", JSON.stringify(box));
      return request<Photo>(`/api/photos/${encodeURIComponent(id)}/cutout`, { method: "PUT", body: form });
    },
    removeCutout: (id: string) =>
      request<Photo>(`/api/photos/${encodeURIComponent(id)}/cutout`, { method: "DELETE" }),
  },

  webPhotos: {
    search: (q: string, provider: WebPhotoProvider = "openverse", page = 1, signal?: AbortSignal) =>
      request<WebPhotoList>(`/api/web-photos${qs({ q: q.trim(), provider, page })}`, { signal }),
  },

  uploads: {
    create: async (file: File) => {
      const form = new FormData();
      form.append("file", file, file.name);
      return request<{ url: string }>("/api/uploads", { method: "POST", body: form });
    },
  },
};

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.detail ? `${err.message}: ${err.detail}` : err.message;
  if (err instanceof Error) return err.message;
  return "Something went wrong";
}

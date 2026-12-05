import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import {
  addLayer,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  createBlankDocument,
  createEmptyDocument,
  createImageLayer,
  type ImageLayer,
} from "@thumbnail-editor/editor-core";
import { Button } from "@/components/ui/button";
import { useLibrary } from "@/components/app/AppState";
import { api, errorMessage, type Project, type Thumbnail } from "@/lib/api";
import { remixName } from "@/lib/format";
import { useDocumentTitle } from "@/lib/hooks";
import { Link, navigate, useLocation } from "@/lib/router";

/** Fit an image of w×h inside the canvas, centered (contain). */
export function fitToCanvas(w: number | null, h: number | null) {
  if (!w || !h) return { x: 0, y: 0, width: CANVAS_WIDTH, height: CANVAS_HEIGHT };
  const scale = Math.min(CANVAS_WIDTH / w, CANVAS_HEIGHT / h);
  const width = Math.round(w * scale);
  const height = Math.round(h * scale);
  return { x: Math.round((CANVAS_WIDTH - width) / 2), y: Math.round((CANVAS_HEIGHT - height) / 2), width, height };
}

export function createReferenceLayer(t: Thumbnail): ImageLayer {
  // `role: "reference"` marks a tracing overlay that is never exported.
  return createImageLayer(t.originalUrl, {
    name: "Reference",
    opacity: 0.5,
    role: "reference",
    ...fitToCanvas(t.width, t.height),
  });
}

// StrictMode runs effects twice in dev; dedupe creations by key.
const inflight = new Map<string, Promise<Project>>();

function createProject(ref: string | null): Promise<Project> {
  const key = ref ?? "__blank__";
  const existing = inflight.get(key);
  if (existing) return existing;
  const p = (async () => {
    if (!ref) {
      return api.projects.create({ name: "Untitled project", document: createEmptyDocument() });
    }
    const t = await api.thumbnails.get(ref);
    return api.projects.create({
      name: remixName(t),
      document: addLayer(createBlankDocument(), createReferenceLayer(t)),
      referenceIds: [t.id],
    });
  })();
  inflight.set(key, p);
  p.finally(() => window.setTimeout(() => inflight.delete(key), 2000));
  return p;
}

export function NewProjectPage() {
  useDocumentTitle("New project");
  const { search } = useLocation();
  const ref = search.get("ref");
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const { refreshStats } = useLibrary();

  useEffect(() => {
    let cancelled = false;
    setError(null);
    createProject(ref)
      .then((project) => {
        refreshStats();
        if (!cancelled) navigate(`/projects/${encodeURIComponent(project.id)}`, { replace: true });
      })
      .catch((err) => !cancelled && setError(errorMessage(err)));
    return () => {
      cancelled = true;
    };
  }, [ref, attempt, refreshStats]);

  return (
    <div className="flex h-full items-center justify-center p-6">
      {error ? (
        <div className="max-w-sm text-center">
          <h1 className="text-lg font-semibold text-slate-50">Couldn't create the project</h1>
          <p className="mt-2 text-sm text-slate-400">{error}</p>
          <div className="mt-5 flex justify-center gap-2">
            <Button onClick={() => setAttempt((a) => a + 1)}>Try again</Button>
            <Button asChild variant="secondary">
              <Link to={ref ? `/library/${encodeURIComponent(ref)}` : "/projects"}>Go back</Link>
            </Button>
          </div>
        </div>
      ) : (
        <p role="status" className="flex items-center gap-2 text-sm text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          {ref ? "Setting up the remix…" : "Creating project…"}
        </p>
      )}
    </div>
  );
}

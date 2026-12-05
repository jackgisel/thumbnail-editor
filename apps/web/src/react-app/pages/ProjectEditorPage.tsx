import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, Check, ImagePlus, Loader2, Monitor, X } from "lucide-react";
import type { Document } from "@thumbnail-editor/editor-core";
import { EditorWorkspace, type EditorReference } from "@/components/editor/EditorWorkspace";
import { Button } from "@/components/ui/button";
import { useLibrary } from "@/components/app/AppState";
import { ReferencePicker } from "@/components/projects/ReferencePicker";
import { api, errorMessage, type Project, type Thumbnail } from "@/lib/api";
import { thumbnailLabel } from "@/lib/format";
import { useDocumentTitle, useMediaQuery } from "@/lib/hooks";
import { Link, useBeforeNavigate } from "@/lib/router";

type SaveState = "saved" | "dirty" | "saving" | "error";

const SAVE_DELAY = 1000;

function SaveIndicator({ state, error, onRetry }: { state: SaveState; error: string | null; onRetry: () => void }) {
  return (
    <div role="status" aria-live="polite" className="flex items-center gap-1.5 whitespace-nowrap text-xs">
      {state === "saved" && (
        <span className="inline-flex items-center gap-1 text-slate-400">
          <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden />
          Saved
        </span>
      )}
      {(state === "saving" || state === "dirty") && (
        <span className="inline-flex items-center gap-1 text-slate-400">
          <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden />
          Saving…
        </span>
      )}
      {state === "error" && (
        <span className="inline-flex items-center gap-1.5 text-rose-300" title={error ?? undefined}>
          <AlertCircle className="h-3.5 w-3.5" aria-hidden />
          Save failed
          <button
            type="button"
            onClick={onRetry}
            className="rounded px-1 font-medium text-rose-200 underline underline-offset-2 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60"
          >
            Retry
          </button>
        </span>
      )}
    </div>
  );
}

export function ProjectEditorPage({ id }: { id: string }) {
  const [project, setProject] = useState<Project | null>(null);
  const [loadError, setLoadError] = useState<{ status: number; message: string } | null>(null);
  const [name, setName] = useState("");
  const [referenceIds, setReferenceIds] = useState<string[]>([]);
  const [refMeta, setRefMeta] = useState<Record<string, string>>({});
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [dismissedNarrow, setDismissedNarrow] = useState(false);
  const narrow = useMediaQuery("(max-width: 899px)");
  const { refreshStats } = useLibrary();
  useDocumentTitle(name || "Project");

  // Latest values for the saver, independent of renders.
  const docRef = useRef<Document | null>(null);
  const nameRef = useRef("");
  const refsRef = useRef<string[]>([]);
  const dirty = useRef(false);
  const saving = useRef<Promise<void> | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const failed = useRef(false);

  useEffect(() => {
    const ac = new AbortController();
    setProject(null);
    setLoadError(null);
    api.projects
      .get(id, ac.signal)
      .then((p) => {
        docRef.current = p.document;
        nameRef.current = p.name;
        refsRef.current = p.referenceIds;
        dirty.current = false;
        setName(p.name);
        setReferenceIds(p.referenceIds);
        setSaveState("saved");
        setProject(p);
      })
      .catch((err) => {
        if (ac.signal.aborted) return;
        setLoadError({ status: (err as { status?: number }).status ?? 0, message: errorMessage(err) });
      });
    return () => ac.abort();
  }, [id]);

  // Labels for reference thumbnails.
  useEffect(() => {
    const missing = referenceIds.filter((r) => !(r in refMeta));
    if (!missing.length) return;
    Promise.allSettled(missing.map((r) => api.thumbnails.get(r))).then((results) => {
      const next: Record<string, string> = {};
      results.forEach((res, i) => {
        next[missing[i]] = res.status === "fulfilled" ? thumbnailLabel(res.value) : "Reference";
      });
      setRefMeta((m) => ({ ...m, ...next }));
    });
  }, [referenceIds, refMeta]);

  const save = useCallback(async (): Promise<void> => {
    window.clearTimeout(timer.current);
    if (saving.current) {
      // Wait for the in-flight save, then save again if more changes came in.
      await saving.current;
      if (dirty.current) return save();
      return;
    }
    if (!dirty.current || !docRef.current) return;
    dirty.current = false;
    setSaveState("saving");
    const run = api.projects
      .update(id, {
        name: nameRef.current.trim() || "Untitled project",
        document: docRef.current,
        referenceIds: refsRef.current,
      })
      .then(() => {
        failed.current = false;
        setSaveError(null);
        setSaveState(dirty.current ? "dirty" : "saved");
      })
      .catch((err) => {
        failed.current = true;
        dirty.current = true;
        setSaveError(errorMessage(err));
        setSaveState("error");
      })
      .finally(() => {
        saving.current = null;
      });
    saving.current = run;
    await run;
    // Edits made during the request: save them on the normal debounce.
    if (dirty.current && !failed.current) {
      timer.current = window.setTimeout(() => void save(), SAVE_DELAY);
    }
  }, [id]);

  const scheduleSave = useCallback(() => {
    dirty.current = true;
    setSaveState((s) => (s === "saving" ? s : "dirty"));
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void save(), SAVE_DELAY);
  }, [save]);

  // Flush on in-app navigation and on tab close.
  const flush = useCallback(() => {
    if (dirty.current) void save();
  }, [save]);
  useBeforeNavigate(flush);
  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => {
      if (!dirty.current || !docRef.current) return;
      void api.projects.update(
        id,
        { name: nameRef.current.trim() || "Untitled project", document: docRef.current, referenceIds: refsRef.current },
        { keepalive: true },
      );
      e.preventDefault();
      e.returnValue = "";
    };
    const onHidden = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("beforeunload", onUnload);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      document.removeEventListener("visibilitychange", onHidden);
      flush();
    };
  }, [id, flush]);

  const onDocumentChange = useCallback(
    (doc: Document) => {
      if (doc === docRef.current) return;
      docRef.current = doc;
      scheduleSave();
    },
    [scheduleSave],
  );

  const uploadImage = useCallback(async (file: File) => (await api.uploads.create(file)).url, []);

  const onExport = useCallback(
    (blob: Blob) => {
      // Flush first so the stored document matches the preview.
      void save();
      api.projects
        .putPreview(id, blob)
        .then(() => refreshStats())
        .catch(() => {});
    },
    [id, save, refreshStats],
  );

  const addReference = (t: Thumbnail) => {
    if (refsRef.current.includes(t.id)) return;
    const next = [...refsRef.current, t.id];
    refsRef.current = next;
    setReferenceIds(next);
    setRefMeta((m) => ({ ...m, [t.id]: thumbnailLabel(t) }));
    setPickerOpen(false);
    scheduleSave();
  };

  const references: EditorReference[] = useMemo(
    () =>
      referenceIds.map((r) => ({
        id: r,
        url: api.thumbnails.originalUrl(r),
        label: refMeta[r] ?? "Reference",
      })),
    [referenceIds, refMeta],
  );

  const title = (
    <div className="flex min-w-0 items-center gap-3">
      <label htmlFor="project-name" className="sr-only">
        Project name
      </label>
      <input
        id="project-name"
        value={name}
        onChange={(e) => {
          setName(e.target.value);
          nameRef.current = e.target.value;
          scheduleSave();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === "Escape") (e.target as HTMLInputElement).blur();
        }}
        placeholder="Untitled project"
        className="h-8 w-[min(18rem,40vw)] min-w-0 truncate rounded-md border border-transparent bg-transparent px-2 text-sm font-semibold text-slate-50 hover:border-slate-700 focus-visible:border-slate-600 focus-visible:bg-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/50"
      />
      <SaveIndicator state={saveState} error={saveError} onRetry={() => void save()} />
    </div>
  );

  const toolbarActions = (
    <Button variant="secondary" size="sm" onClick={() => setPickerOpen(true)}>
      <ImagePlus className="h-4 w-4" aria-hidden />
      Add reference
    </Button>
  );

  if (loadError) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <div className="max-w-sm text-center">
          <h1 className="text-lg font-semibold text-slate-50">
            {loadError.status === 404 ? "This project doesn't exist" : "Couldn't open the project"}
          </h1>
          <p className="mt-2 text-sm text-slate-400">
            {loadError.status === 404 ? "It may have been deleted." : loadError.message}
          </p>
          <Button asChild className="mt-5" variant="secondary">
            <Link to="/projects">Back to projects</Link>
          </Button>
        </div>
      </div>
    );
  }

  if (!project) {
    return (
      <div className="flex h-full items-center justify-center text-slate-400">
        <Loader2 className="h-5 w-5 animate-spin" aria-label="Loading project" />
      </div>
    );
  }

  return (
    <div className="flex h-full min-w-0 flex-col overflow-hidden">
      <h1 className="sr-only">{name || "Untitled project"}</h1>
      {narrow && !dismissedNarrow && (
        <div className="flex items-center gap-3 border-b border-amber-500/20 bg-amber-500/10 px-4 py-2 text-sm text-amber-100">
          <Monitor className="h-4 w-4 shrink-0" aria-hidden />
          <p className="flex-1">The editor works best in a wider window. Your changes still save here.</p>
          <button
            type="button"
            onClick={() => setDismissedNarrow(true)}
            aria-label="Dismiss"
            className="inline-flex h-9 w-9 items-center justify-center rounded-md text-amber-200 hover:bg-amber-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
      )}
      {/* Below ~900px the editor keeps its desktop layout and scrolls sideways here. */}
      <div className="min-h-0 flex-1 overflow-x-auto">
        <div className="h-full min-w-[900px] md:min-w-0">
        <EditorWorkspace
          initialDocument={project.document}
          onDocumentChange={onDocumentChange}
          uploadImage={uploadImage}
          references={references}
          title={title}
          toolbarActions={toolbarActions}
          onExport={onExport}
        />
        </div>
      </div>
      <ReferencePicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        selectedIds={referenceIds}
        onPick={addReference}
      />
    </div>
  );
}

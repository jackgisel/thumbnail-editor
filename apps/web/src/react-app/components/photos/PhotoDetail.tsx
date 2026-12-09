import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Download, ExternalLink, Heart, Loader2, RefreshCw, Scissors, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useConfirm } from "@/components/ui/dialog";
import { TagEditor } from "@/components/library/TagEditor";
import { api, errorMessage, type Photo, type PhotoPatch } from "@/lib/api";
import { formatBytes, relativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CHECKERBOARD, PhotoStatusBadge, photoLabel } from "./PhotoCard";
import { useCutout } from "./useCutout";

type Props = {
  id: string;
  initial?: Photo;
  prevHref: string | null;
  nextHref: string | null;
  onClose: () => void;
  onNavigate: (href: string) => void;
  onChange: (photo: Photo) => void;
  onRemoved: (id: string) => void;
};

function Section({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={cn("space-y-2", className)}>
      <h3 className="text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

function subjectSummary(p: Photo): string {
  const faces = p.subjects.filter((s) => s.label === "face").length;
  const people = p.subjects.filter((s) => s.label === "person").length;
  const parts = [faces && `${faces} face${faces === 1 ? "" : "s"}`, people && `${people} ${people === 1 ? "person" : "people"}`].filter(Boolean);
  return parts.length ? parts.join(", ") : "No faces or people found";
}

type View = "original" | "cutout";

export function PhotoDetail({ id, initial, prevHref, nextHref, onClose, onNavigate, onChange, onRemoved }: Props) {
  const [photo, setPhoto] = useState<Photo | null>(initial ?? null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState<"analyze" | "delete" | "uncut" | null>(null);
  const [view, setView] = useState<View>(initial?.cutoutUrl ? "cutout" : "original");
  const [showBoxes, setShowBoxes] = useState(false);
  const confirm = useConfirm();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  const accept = useCallback(
    (next: Photo) => {
      setPhoto(next);
      onChange(next);
    },
    [onChange],
  );
  const cutout = useCutout(
    useCallback(
      (next: Photo) => {
        accept(next);
        setView("cutout");
        setMessage({ tone: "info", text: "Background removed." });
      },
      [accept],
    ),
  );

  useEffect(() => {
    const el = dialogRef.current;
    if (el && !el.open) el.showModal();
    closeRef.current?.focus();
  }, []);

  useEffect(() => {
    const ac = new AbortController();
    setLoadError(null);
    setMessage(null);
    cutout.reset();
    setPhoto((cur) => (cur?.id === id ? cur : (initial ?? null)));
    setView(initial?.cutoutUrl ? "cutout" : "original");
    api.photos
      .get(id, ac.signal)
      .then(setPhoto)
      .catch((err) => !ac.signal.aborted && setLoadError(errorMessage(err)));
    return () => ac.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const processing = photo?.status === "pending" || photo?.status === "analyzing";
  useEffect(() => {
    if (!processing) return;
    const t = window.setInterval(() => {
      api.photos.get(id).then(accept).catch(() => {});
    }, 4000);
    return () => window.clearInterval(t);
  }, [id, processing, accept]);

  const patch = useCallback(
    async (p: PhotoPatch) => {
      if (!photo) return;
      const prev = photo;
      setPhoto({ ...photo, ...p });
      try {
        accept(await api.photos.patch(photo.id, p));
        setMessage({ tone: "info", text: "Saved" });
      } catch (err) {
        setPhoto(prev);
        setMessage({ tone: "error", text: `Couldn't save: ${errorMessage(err)}` });
      }
    },
    [photo, accept],
  );

  const act = async (kind: "analyze" | "delete" | "uncut") => {
    if (!photo) return;
    if (kind === "delete") {
      const ok = await confirm({
        title: "Delete this photo?",
        description: "Its cutout is deleted too. Projects that already use it keep their copy.",
        confirmLabel: "Delete photo",
        destructive: true,
      });
      if (!ok) return;
    }
    setBusy(kind);
    try {
      if (kind === "analyze") accept(await api.photos.analyze(photo.id));
      else if (kind === "uncut") {
        accept(await api.photos.removeCutout(photo.id));
        setView("original");
      } else {
        await api.photos.remove(photo.id);
        onRemoved(photo.id);
        if (nextHref || prevHref) onNavigate(nextHref ?? prevHref ?? "");
        else onClose();
      }
    } catch (err) {
      setMessage({ tone: "error", text: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).closest("input, textarea, [contenteditable=true]")) return;
    if (e.key === "ArrowLeft" && prevHref) {
      e.preventDefault();
      onNavigate(prevHref);
    } else if (e.key === "ArrowRight" && nextHref) {
      e.preventDefault();
      onNavigate(nextHref);
    }
  };

  const running = cutout.state.phase === "running";
  const showingCutout = view === "cutout" && !!photo?.cutoutUrl;
  const label = photo ? photoLabel(photo) : "Photo";

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="photo-detail-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onKeyDown={onKeyDown}
      onClick={(e) => e.target === dialogRef.current && onClose()}
      className="m-0 ml-auto h-dvh max-h-dvh w-full max-w-3xl overflow-hidden border-0 border-l border-border bg-card p-0 text-foreground shadow-2xl backdrop:bg-background/60 backdrop:backdrop-blur-sm"
    >
      <div className="flex h-full flex-col">
        <header className="flex min-h-14 shrink-0 items-center gap-2 border-b border-border px-4 py-2">
          <h2 id="photo-detail-title" className="min-w-0 flex-1 truncate text-sm font-semibold leading-5">
            {label}
          </h2>
          <Button variant="ghost" size="icon" disabled={!prevHref} onClick={() => prevHref && onNavigate(prevHref)} aria-label="Previous photo" title="Previous (←)">
            <ChevronLeft className="size-4" aria-hidden />
          </Button>
          <Button variant="ghost" size="icon" disabled={!nextHref} onClick={() => nextHref && onNavigate(nextHref)} aria-label="Next photo" title="Next (→)">
            <ChevronRight className="size-4" aria-hidden />
          </Button>
          <Button ref={closeRef} variant="ghost" size="icon" onClick={onClose} aria-label="Close details">
            <X className="size-4" aria-hidden />
          </Button>
        </header>

        <div className="relative min-h-0 flex-1 overflow-y-auto [scrollbar-color:var(--color-border)_transparent] [scrollbar-width:thin]">
          {!photo && !loadError && (
            <div className="flex h-64 items-center justify-center text-muted-foreground">
              <Loader2 className="size-5 animate-spin" aria-label="Loading" />
            </div>
          )}
          {!photo && loadError && (
            <div className="p-6">
              <p className="text-sm text-destructive">We couldn't load this photo. {loadError}</p>
              <Button className="mt-3" variant="secondary" onClick={onClose}>
                Back to photos
              </Button>
            </div>
          )}
          {photo && (
            <div className="space-y-6 p-4 sm:p-6">
              <div className="space-y-2">
                <div
                  className="relative flex justify-center overflow-hidden rounded-lg bg-background ring-1 ring-border/60"
                  style={showingCutout ? CHECKERBOARD : undefined}
                >
                  {/* Wrapper hugs the image so subject boxes (fractions) line up. */}
                  <div className="relative">
                    <img
                      src={showingCutout ? photo.cutoutUrl! : photo.url}
                      alt={photo.description || label}
                      decoding="async"
                      className="block max-h-[60vh] w-auto max-w-full"
                      style={showingCutout ? undefined : { backgroundImage: `url(${photo.previewUrl})`, backgroundSize: "cover" }}
                    />
                    {showBoxes &&
                      [...photo.subjects, ...(photo.cutoutBox ? [photo.cutoutBox] : [])].map((b, i) => (
                        <div
                          key={`${b.label}-${i}`}
                          aria-hidden
                          className={cn(
                            "pointer-events-none absolute rounded-sm border-2",
                            b.label === "face" ? "border-warm" : b.label === "cutout" ? "border-success border-dashed" : "border-accent",
                          )}
                          style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.width * 100}%`, height: `${b.height * 100}%` }}
                        >
                          <span
                            className={cn(
                              "absolute -top-5 left-0 rounded-sm px-1 text-xs font-medium text-background",
                              b.label === "face" ? "bg-warm" : b.label === "cutout" ? "bg-success" : "bg-accent",
                            )}
                          >
                            {b.label}
                          </span>
                        </div>
                      ))}
                  </div>
                  <div className="absolute left-2 top-2">
                    <PhotoStatusBadge photo={photo} />
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {photo.cutoutUrl && (
                    <div role="group" aria-label="Show" className="flex rounded-md border border-border p-0.5">
                      {(["cutout", "original"] as const).map((v) => (
                        <Button
                          key={v}
                          size="sm"
                          variant="ghost"
                          aria-pressed={view === v}
                          onClick={() => setView(v)}
                          className={cn("rounded px-3", view === v ? "bg-panel-edge text-foreground" : "text-muted-foreground")}
                        >
                          {v === "cutout" ? "Cutout" : "Original"}
                        </Button>
                      ))}
                    </div>
                  )}
                  <Button size="sm" variant="ghost" aria-pressed={showBoxes} onClick={() => setShowBoxes((s) => !s)} className={cn(showBoxes && "text-foreground")}>
                    {showBoxes ? "Hide boxes" : "Show subject boxes"}
                  </Button>
                  <span className="text-xs text-muted-foreground">{photo.status === "ready" ? subjectSummary(photo) : ""}</span>
                </div>
              </div>

              <div className="space-y-3 rounded-lg border border-border p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Button onClick={() => void cutout.run(photo)} disabled={running} aria-busy={running}>
                    {running ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Scissors className="size-4" aria-hidden />}
                    {photo.cutoutUrl ? "Redo cutout" : "Remove background"}
                  </Button>
                  {photo.cutoutUrl && !running && (
                    <>
                      <Button asChild variant="outline">
                        <a href={photo.cutoutUrl} download={`${label.slice(0, 60)} cutout.png`}>
                          <Download className="size-4" aria-hidden />
                          Download PNG
                        </a>
                      </Button>
                      <Button variant="ghost" onClick={() => void act("uncut")} disabled={busy === "uncut"}>
                        Delete cutout
                      </Button>
                    </>
                  )}
                </div>
                {cutout.state.phase === "running" ? (
                  <div className="space-y-1.5" role="status" aria-live="polite">
                    <p className="text-sm text-muted-foreground">{cutout.state.label}</p>
                    <div className="h-1.5 overflow-hidden rounded-full bg-background">
                      {cutout.state.fraction === null ? (
                        <div className="h-full w-1/3 animate-pulse rounded-full bg-primary motion-reduce:animate-none" />
                      ) : (
                        <div className="h-full origin-left rounded-full bg-primary transition-transform" style={{ transform: `scaleX(${cutout.state.fraction})` }} />
                      )}
                    </div>
                  </div>
                ) : cutout.state.phase === "error" ? (
                  <p className="text-sm text-destructive" role="alert">
                    Couldn't remove the background: {cutout.state.message}
                  </p>
                ) : photo.cutoutUrl ? null : (
                  <p className="text-xs text-muted-foreground">Runs in your browser. First use downloads a 26 MB model.</p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" onClick={() => void patch({ favorite: !photo.favorite })} aria-pressed={photo.favorite}>
                  <Heart className={cn("size-4", photo.favorite && "fill-current text-destructive")} aria-hidden />
                  {photo.favorite ? "Favorited" : "Favorite"}
                </Button>
                <Button variant="outline" onClick={() => void act("analyze")} disabled={busy === "analyze" || processing}>
                  <RefreshCw className={cn("size-4", busy === "analyze" && "animate-spin")} aria-hidden />
                  Re-analyze
                </Button>
                <p role="status" aria-live="polite" className={cn("text-xs sm:ml-auto", message?.tone === "error" ? "text-destructive" : "text-muted-foreground")}>
                  {message?.text}
                </p>
                <Button variant="ghost" className="text-destructive hover:bg-destructive/10" onClick={() => void act("delete")} disabled={busy === "delete"}>
                  <Trash2 className="size-4" aria-hidden />
                  Delete
                </Button>
              </div>

              {photo.status === "failed" && (
                <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
                  Analysis failed{photo.error ? `: ${photo.error}` : "."} Use Re-analyze to try again.
                </div>
              )}

              <div className="grid gap-6 md:grid-cols-2">
                <Section title="Description" className="md:col-span-2">
                  {photo.description ? (
                    <p className="whitespace-pre-line text-sm leading-6">{photo.description}</p>
                  ) : (
                    <p className="text-sm text-muted-foreground">{processing ? "Analyzing…" : "No description yet."}</p>
                  )}
                </Section>
                <Section title="Expression">
                  <p className="text-sm">{photo.expression || <span className="text-muted-foreground">No face</span>}</p>
                </Section>
                <Section title="Colors">
                  {photo.colors.length ? (
                    <div className="flex flex-wrap gap-1.5">
                      {photo.colors.map((c) => (
                        <span key={c} className="inline-flex items-center gap-1.5 rounded border border-border px-1.5 py-1 font-mono text-xs">
                          <span className="size-4 rounded-sm ring-1 ring-inset ring-foreground/10" style={{ background: c }} aria-hidden />
                          {c}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">None yet</p>
                  )}
                </Section>
                <Section title="Tags" className="md:col-span-2">
                  <label htmlFor="photo-tags" className="sr-only">
                    Add tag
                  </label>
                  <TagEditor id="photo-tags" tags={photo.tags} onChange={(tags) => void patch({ tags })} />
                </Section>
              </div>

              <div className="space-y-4 border-t border-border pt-6">
                <Field key={`title-${photo.id}`} id="photo-title" label="Title" value={photo.title} onSave={(title) => patch({ title })} />
                <NotesField key={`notes-${photo.id}`} value={photo.notes} onSave={(notes) => patch({ notes })} />
                <Section title="Source and license">
                  <dl className="grid grid-cols-[6rem_1fr] gap-x-3 gap-y-1 text-sm">
                    <dt className="text-muted-foreground">License</dt>
                    <dd>{photo.license || "Not recorded"}</dd>
                    <dt className="text-muted-foreground">Credit</dt>
                    <dd className="break-words">{photo.attribution || "Not recorded"}</dd>
                    {photo.sourcePage && (
                      <>
                        <dt className="text-muted-foreground">Page</dt>
                        <dd className="min-w-0">
                          <a href={photo.sourcePage} target="_blank" rel="noreferrer" className="inline-flex min-h-11 max-w-full items-center gap-1 text-primary underline-offset-4 hover:underline sm:min-h-6">
                            <span className="truncate">{new URL(photo.sourcePage).hostname}</span>
                            <ExternalLink className="size-3 shrink-0" aria-hidden />
                          </a>
                        </dd>
                      </>
                    )}
                  </dl>
                </Section>
                <p className="font-mono text-xs text-muted-foreground">
                  {photo.filename}
                  {photo.width && photo.height ? ` · ${photo.width}×${photo.height}` : ""} · {formatBytes(photo.bytes)} · added {relativeTime(photo.createdAt)}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
}

function Field({ id, label, value, onSave }: { id: string; label: string; value: string; onSave: (v: string) => Promise<void> | void }) {
  const [draft, setDraft] = useState(value);
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground">
        {label}
      </label>
      <Input
        id={id}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => draft.trim() !== value && void onSave(draft.trim())}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      />
    </div>
  );
}

function NotesField({ value, onSave }: { value: string; onSave: (v: string) => Promise<void> | void }) {
  const [draft, setDraft] = useState(value);
  return (
    <div className="space-y-2">
      <label htmlFor="photo-notes" className="text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground">
        Notes
      </label>
      <Textarea
        id="photo-notes"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => draft !== value && void onSave(draft)}
        placeholder="What is this photo good for?"
        rows={3}
      />
      <p className="text-xs text-muted-foreground">Saves when you click away.</p>
    </div>
  );
}

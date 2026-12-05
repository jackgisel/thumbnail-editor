import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Check,
  ExternalLink,
  Heart,
  Loader2,
  RefreshCw,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useConfirm } from "@/components/ui/dialog";
import { useLibrary } from "@/components/app/AppState";
import { api, errorMessage, type Thumbnail, type ThumbnailPatch } from "@/lib/api";
import { formatBytes, relativeTime } from "@/lib/format";
import { Link } from "@/lib/router";
import { cn } from "@/lib/utils";
import { StatusBadge } from "./ThumbnailCard";
import { TagEditor } from "./TagEditor";

type Props = {
  id: string;
  /** Item from the grid, shown instantly while the full record loads. */
  initial?: Thumbnail;
  prevHref: string | null;
  nextHref: string | null;
  onClose: () => void;
  onNavigate: (href: string) => void;
};

/** Short header title: the video title, else the words in the image. */
function detailTitle(t: Thumbnail) {
  const ocr = t.ocrText.replace(/\s+/g, " ").trim();
  return t.videoTitle || (ocr.length > 60 ? `${ocr.slice(0, 57)}…` : ocr) || t.filename;
}

function Section({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={cn("space-y-2", className)}>
      <h3 className="text-xs font-medium uppercase tracking-[0.08em] text-slate-400">{title}</h3>
      {children}
    </section>
  );
}

function Prose({ text, empty }: { text: string | undefined | null; empty: string }) {
  if (!text) return <p className="text-sm italic text-slate-500">{empty}</p>;
  return <p className="whitespace-pre-line text-sm leading-6 text-slate-200">{text}</p>;
}

function Swatch({ hex }: { hex: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard?.writeText(hex).then(() => {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1200);
        });
      }}
      aria-label={`Copy ${hex}`}
      className="group flex h-11 items-center gap-2 rounded-md border border-slate-800 px-1.5 text-left hover:border-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
    >
      <span className="h-8 w-8 shrink-0 rounded ring-1 ring-inset ring-white/10" style={{ background: hex }} />
      <span className="pr-1 font-mono text-xs uppercase text-slate-300">
        {copied ? (
          <span className="inline-flex items-center gap-1 text-emerald-300">
            <Check className="h-3 w-3" aria-hidden /> Copied
          </span>
        ) : (
          hex
        )}
      </span>
    </button>
  );
}

type SaveState = "idle" | "saving" | "saved" | "error";

export function ThumbnailDetail({ id, initial, prevHref, nextHref, onClose, onNavigate }: Props) {
  const [thumb, setThumb] = useState<Thumbnail | null>(initial ?? null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [save, setSave] = useState<{ state: SaveState; message?: string }>({ state: "idle" });
  const [busy, setBusy] = useState<"analyze" | "delete" | null>(null);
  const { publish } = useLibrary();
  const confirm = useConfirm();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  // Open as a modal so the grid behind is inert.
  useEffect(() => {
    const el = dialogRef.current;
    if (el && !el.open) el.showModal();
    closeRef.current?.focus();
  }, []);

  useEffect(() => {
    const ac = new AbortController();
    setLoadError(null);
    setThumb((cur) => (cur?.id === id ? cur : initial ?? null));
    api.thumbnails
      .get(id, ac.signal)
      .then(setThumb)
      .catch((err) => !ac.signal.aborted && setLoadError(errorMessage(err)));
    return () => ac.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // Keep polling while analysis runs.
  useEffect(() => {
    if (!thumb || (thumb.status !== "pending" && thumb.status !== "analyzing")) return;
    const t = window.setInterval(() => {
      api.thumbnails
        .get(id)
        .then((next) => {
          setThumb(next);
          publish({ type: "upserted", thumbnail: next });
        })
        .catch(() => {});
    }, 4000);
    return () => window.clearInterval(t);
  }, [id, thumb?.status, thumb, publish]);

  const patch = useCallback(
    async (p: ThumbnailPatch) => {
      if (!thumb) return;
      const prev = thumb;
      setThumb({ ...thumb, ...p });
      setSave({ state: "saving" });
      try {
        const next = await api.thumbnails.patch(thumb.id, p);
        setThumb(next);
        publish({ type: "upserted", thumbnail: next });
        setSave({ state: "saved" });
      } catch (err) {
        setThumb(prev);
        setSave({ state: "error", message: errorMessage(err) });
      }
    },
    [thumb, publish],
  );

  const reanalyze = async () => {
    if (!thumb) return;
    setBusy("analyze");
    try {
      const next = await api.thumbnails.analyze(thumb.id);
      setThumb(next);
      publish({ type: "upserted", thumbnail: next });
    } catch (err) {
      setSave({ state: "error", message: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!thumb) return;
    const ok = await confirm({
      title: "Delete this thumbnail?",
      description: "Projects that use it keep their copy.",
      confirmLabel: "Delete thumbnail",
      destructive: true,
    });
    if (!ok) return;
    setBusy("delete");
    try {
      await api.thumbnails.remove(thumb.id);
      publish({ type: "removed", id: thumb.id });
      onNavigate(nextHref ?? prevHref ?? "");
      if (!nextHref && !prevHref) onClose();
    } catch (err) {
      setSave({ state: "error", message: errorMessage(err) });
      setBusy(null);
    }
  };

  // Arrow keys move between thumbnails (outside text fields).
  const onKeyDown = (e: React.KeyboardEvent) => {
    const el = e.target as HTMLElement;
    if (el.closest("input, textarea, [contenteditable=true]")) return;
    if (e.key === "ArrowLeft" && prevHref) {
      e.preventDefault();
      onNavigate(prevHref);
    } else if (e.key === "ArrowRight" && nextHref) {
      e.preventDefault();
      onNavigate(nextHref);
    }
  };

  const a = thumb?.analysis;
  const label = thumb ? detailTitle(thumb) : "Thumbnail";

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="detail-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onKeyDown={onKeyDown}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="m-0 ml-auto h-dvh max-h-dvh w-full max-w-3xl overflow-hidden border-0 border-l border-slate-800 bg-[color:var(--color-panel)] p-0 text-slate-100 shadow-2xl shadow-black/60 backdrop:bg-slate-950/60 backdrop:backdrop-blur-[2px]"
    >
      <div className="flex h-full flex-col">
        <header className="flex min-h-14 shrink-0 items-center gap-2 border-b border-slate-800 px-4 py-2">
          <h2 id="detail-title" className="min-w-0 flex-1 break-words text-sm font-semibold leading-5 text-slate-50">
            {label}
          </h2>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              disabled={!prevHref}
              onClick={() => prevHref && onNavigate(prevHref)}
              aria-label="Previous thumbnail"
              title="Previous (←)"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              disabled={!nextHref}
              onClick={() => nextHref && onNavigate(nextHref)}
              aria-label="Next thumbnail"
              title="Next (→)"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
            <Button ref={closeRef} variant="ghost" size="icon" onClick={onClose} aria-label="Close details">
              <X className="h-4 w-4" />
            </Button>
          </div>
        </header>

        <div className="relative min-h-0 flex-1 overflow-y-auto">
          {!thumb && !loadError && (
            <div className="flex h-64 items-center justify-center text-slate-400">
              <Loader2 className="h-5 w-5 animate-spin" aria-label="Loading" />
            </div>
          )}
          {!thumb && loadError && (
            <div className="p-6">
              <p className="text-sm text-rose-300">We couldn't load this thumbnail. {loadError}</p>
              <Button className="mt-3" variant="secondary" onClick={onClose}>
                Back to library
              </Button>
            </div>
          )}
          {thumb && (
            <div className="space-y-6 p-4 sm:p-6">
              <div className="relative overflow-hidden rounded-lg bg-slate-950 ring-1 ring-slate-800">
                <img
                  src={thumb.originalUrl}
                  alt={thumb.description || thumb.ocrText || thumb.filename}
                  decoding="async"
                  className="aspect-video w-full object-contain"
                  style={{ backgroundImage: `url(${thumb.previewUrl})`, backgroundSize: "cover" }}
                />
                <div className="absolute left-2 top-2">
                  <StatusBadge status={thumb.status} />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button asChild>
                  <Link to={`/projects/new?ref=${encodeURIComponent(thumb.id)}`}>
                    <Wand2 className="h-4 w-4" aria-hidden />
                    Remix in editor
                  </Link>
                </Button>
                <Button
                  variant="outline"
                  onClick={() => void patch({ favorite: !thumb.favorite })}
                  aria-pressed={thumb.favorite}
                >
                  <Heart className={cn("h-4 w-4", thumb.favorite && "fill-rose-400 text-rose-400")} aria-hidden />
                  {thumb.favorite ? "Favorited" : "Favorite"}
                </Button>
                <Button variant="outline" onClick={() => void reanalyze()} disabled={busy === "analyze"}>
                  <RefreshCw className={cn("h-4 w-4", busy === "analyze" && "animate-spin")} aria-hidden />
                  Re-analyze
                </Button>
                <p role="status" aria-live="polite" className="text-xs text-slate-400 sm:ml-auto">
                  {save.state === "saving" && "Saving…"}
                  {save.state === "saved" && "Saved"}
                  {save.state === "error" && <span className="text-rose-300">Couldn't save: {save.message}</span>}
                </p>
                <Button
                  variant="ghost"
                  className="text-rose-300 hover:bg-rose-500/10 hover:text-rose-200"
                  onClick={() => void remove()}
                  disabled={busy === "delete"}
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                  Delete
                </Button>
              </div>

              {thumb.status === "failed" && (
                <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">
                  Analysis failed{thumb.error ? `: ${thumb.error}` : "."} Use Re-analyze to try again.
                </div>
              )}
              {(thumb.status === "pending" || thumb.status === "analyzing") && (
                <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-3 text-sm text-slate-300">
                  {thumb.status === "pending" ? "Analysis queued." : "Analyzing…"}
                </div>
              )}

              <div className="grid gap-6 md:grid-cols-2">
                <Section title="Description" className="md:col-span-2">
                  <Prose text={a?.description ?? thumb.description} empty="No description yet." />
                </Section>
                <Section title="Text in image">
                  {thumb.ocrText ? (
                    <p className="whitespace-pre-line rounded-md bg-slate-950 px-3 py-2 font-mono text-sm text-slate-100 ring-1 ring-slate-800">
                      {thumb.ocrText}
                    </p>
                  ) : (
                    <p className="text-sm italic text-slate-500">No text detected.</p>
                  )}
                </Section>
                <Section title="Layout">
                  <Prose text={a?.layout ?? thumb.layout} empty="Not analyzed yet." />
                  {a && (a.emotion || a.hasFace !== undefined || a.textWordCount !== undefined) && (
                    <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-400">
                      {a.emotion && (
                        <div>
                          <dt className="inline">Emotion: </dt>
                          <dd className="inline text-slate-200">{a.emotion}</dd>
                        </div>
                      )}
                      {a.hasFace !== undefined && (
                        <div>
                          <dt className="inline">Face: </dt>
                          <dd className="inline text-slate-200">{a.hasFace ? "yes" : "no"}</dd>
                        </div>
                      )}
                      {a.textWordCount !== undefined && (
                        <div>
                          <dt className="inline">Words: </dt>
                          <dd className="inline tabular-nums text-slate-200">{a.textWordCount}</dd>
                        </div>
                      )}
                    </dl>
                  )}
                </Section>
                <Section title="Why it works">
                  <Prose text={a?.whyItWorks} empty="Not analyzed yet." />
                </Section>
                <Section title="How to recreate">
                  <Prose text={a?.recreate} empty="Not analyzed yet." />
                </Section>
                <Section title="Colors" className="md:col-span-2">
                  {thumb.colors.length ? (
                    <div className="flex flex-wrap gap-2">
                      {thumb.colors.map((c) => (
                        <Swatch key={c} hex={c} />
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm italic text-slate-500">No colors yet.</p>
                  )}
                </Section>
                <Section title="Tags" className="md:col-span-2">
                  <label htmlFor="detail-tags" className="sr-only">
                    Add tag
                  </label>
                  <TagEditor id="detail-tags" tags={thumb.tags} onChange={(tags) => void patch({ tags })} />
                </Section>
              </div>

              <div className="space-y-4 border-t border-slate-800 pt-6">
                <NotesField key={`notes-${thumb.id}`} value={thumb.notes} onSave={(notes) => patch({ notes })} />
                <details
                  className="group/source"
                  open={!!(thumb.videoTitle || thumb.channel || thumb.sourceUrl) || undefined}
                >
                  <summary className="flex h-9 cursor-pointer list-none items-center gap-2 rounded-md text-xs font-medium uppercase tracking-[0.08em] text-slate-400 hover:text-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60 [&::-webkit-details-marker]:hidden">
                    <ChevronRight className="h-3.5 w-3.5 transition-transform group-open/source:rotate-90" aria-hidden />
                    Source
                    {(thumb.videoTitle || thumb.channel) && (
                      <span className="truncate normal-case tracking-normal text-slate-500">
                        {[thumb.videoTitle, thumb.channel].filter(Boolean).join(" · ")}
                      </span>
                    )}
                  </summary>
                <div className="mt-3 space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <BlurField
                    key={`title-${thumb.id}`}
                    id="video-title"
                    label="Video title"
                    value={thumb.videoTitle ?? ""}
                    onSave={(v) => patch({ videoTitle: v || null })}
                  />
                  <BlurField
                    key={`channel-${thumb.id}`}
                    id="channel"
                    label="Channel"
                    value={thumb.channel ?? ""}
                    onSave={(v) => patch({ channel: v || null })}
                  />
                </div>
                <BlurField
                  key={`src-${thumb.id}`}
                  id="source-url"
                  label="Source URL"
                  type="url"
                  placeholder="https://youtube.com/watch?v=…"
                  value={thumb.sourceUrl ?? ""}
                  onSave={(v) => patch({ sourceUrl: v || null })}
                  trailing={
                    thumb.sourceUrl ? (
                      <a
                        href={thumb.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        aria-label="Open source URL in new tab"
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-slate-700 text-slate-300 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60"
                      >
                        <ExternalLink className="h-4 w-4" aria-hidden />
                      </a>
                    ) : null
                  }
                />
                </div>
                </details>
                <p className="font-mono text-xs text-slate-500">
                  {thumb.filename}
                  {thumb.width && thumb.height ? ` · ${thumb.width}×${thumb.height}` : ""} · {formatBytes(thumb.bytes)} · added{" "}
                  {relativeTime(thumb.createdAt)}
                  {thumb.model ? ` · ${thumb.model}` : ""}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
}

function NotesField({ value, onSave }: { value: string; onSave: (v: string) => Promise<void> | void }) {
  const [draft, setDraft] = useState(value);
  return (
    <div className="space-y-2">
      <label htmlFor="notes" className="text-xs font-medium uppercase tracking-[0.08em] text-slate-400">
        Notes
      </label>
      <Textarea
        id="notes"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => draft !== value && void onSave(draft)}
        placeholder="What do you want to steal from this one?"
        rows={3}
      />
      <p className="text-xs text-slate-500">Saves when you click away.</p>
    </div>
  );
}

function BlurField({
  id,
  label,
  value,
  onSave,
  type = "text",
  placeholder,
  trailing,
}: {
  id: string;
  label: string;
  value: string;
  onSave: (v: string) => Promise<void> | void;
  type?: string;
  placeholder?: string;
  trailing?: ReactNode;
}) {
  const [draft, setDraft] = useState(value);
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="text-xs font-medium uppercase tracking-[0.08em] text-slate-400">
        {label}
      </label>
      <div className="flex gap-2">
        <Input
          id={id}
          type={type}
          value={draft}
          placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => draft.trim() !== value && void onSave(draft.trim())}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          }}
        />
        {trailing}
      </div>
    </div>
  );
}

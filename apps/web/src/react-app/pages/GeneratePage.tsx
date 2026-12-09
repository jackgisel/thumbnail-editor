import { useCallback, useEffect, useRef, useState, type FormEvent, type ImgHTMLAttributes } from "react";
import { AlertTriangle, Check, ImageOff, ImagePlus, Loader2, PenSquare, RefreshCw, Sparkles, Square, X } from "lucide-react";
import { ARCHETYPES, generateThumbnails, HarnessAborted, type Brief, type ProgressEvent, type Stage, type Variant } from "@thumbnail-editor/harness";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useLibrary } from "@/components/app/AppState";
import { PhotoPicker } from "@/components/generate/PhotoPicker";
import { ReferencePicker } from "@/components/projects/ReferencePicker";
import { api, errorMessage, type Thumbnail } from "@/lib/api";
import { createBrowserAdapters, renderPreview } from "@/lib/harness";
import { useDocumentTitle } from "@/lib/hooks";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import type { Photo } from "../../shared/api";

const STEPS: { stage: Stage; label: string }[] = [
  { stage: "planning", label: "Plan" },
  { stage: "photos", label: "Photos" },
  { stage: "cutouts", label: "Cutouts" },
  { stage: "composing", label: "Compose" },
  { stage: "critiquing", label: "Critique" },
  { stage: "revising", label: "Revise" },
];
const ORDER: Stage[] = ["photos", "planning", "cutouts", "composing", "critiquing", "revising", "done"];

const SCORE = new Intl.NumberFormat(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Hides itself when the address is dead instead of showing a broken icon. */
function Thumb({ alt, className, ...rest }: ImgHTMLAttributes<HTMLImageElement> & { alt: string }) {
  const [broken, setBroken] = useState(false);
  if (broken) return <span className={cn(className, "block bg-card")} aria-hidden />;
  return <img alt={alt} className={className} {...rest} onError={() => setBroken(true)} />;
}

type LogEntry = { id: number; stage: Stage; message: string };
type RunState = "idle" | "running" | "done" | "stopped" | "failed";

function referenceAnalysis(t: Thumbnail): string {
  const a = t.analysis;
  return [
    t.ocrText && `Text: ${t.ocrText}`,
    t.layout && `Layout: ${t.layout}`,
    t.description && `Description: ${t.description}`,
    a?.whyItWorks && `Why it works: ${a.whyItWorks}`,
    t.colors?.length ? `Colors: ${t.colors.join(", ")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function Preview({ variant, title }: { variant: Variant; title: string }) {
  const [src, setSrc] = useState<string | null>(variant.preview ?? null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (variant.preview) {
      setSrc(variant.preview);
      return;
    }
    let cancelled = false;
    renderPreview(variant.document)
      .then((url) => !cancelled && setSrc(url))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [variant]);
  return (
    <div className="relative aspect-video overflow-hidden rounded-lg bg-card ring-1 ring-border">
      {src && !failed ? (
        <img src={src} alt={`Draft: ${title}`} onError={() => setFailed(true)} className="size-full object-cover" />
      ) : failed ? (
        <div className="flex size-full flex-col items-center justify-center gap-2 text-muted-foreground">
          <ImageOff className="size-6" aria-hidden />
          <span className="text-xs">Couldn't render the preview</span>
        </div>
      ) : (
        <div className="flex size-full items-center justify-center text-muted-foreground">
          <Loader2 className="size-5 animate-spin" aria-label="Rendering" />
        </div>
      )}
    </div>
  );
}

function VariantCard({ variant, rank, onOpen, opening }: { variant: Variant; rank: number | null; onOpen: () => void; opening: boolean }) {
  const last = variant.critiques.at(-1);
  const text = [variant.concept.headline, variant.concept.secondary, ...(variant.concept.labels ?? [])].filter(Boolean).join(" / ");
  const revised = variant.critiques.some((c, i) => i > 0 && !c.notes.startsWith("[reverted]"));
  return (
    <li className="flex flex-col gap-3">
      <Preview variant={variant} title={text} />
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-foreground">{text || "Untitled"}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {ARCHETYPES[variant.archetype].name}
            {revised ? ", revised" : ""}
          </p>
        </div>
        {variant.score !== null ? (
          <Badge variant={variant.score >= 7 ? "success" : variant.score >= 5 ? "default" : "warning"} className="tabular-nums">
            {rank === 1 && <Check className="size-3" aria-hidden />}
            {SCORE.format(variant.score)} / 10
          </Badge>
        ) : (
          <Badge>Not scored</Badge>
        )}
      </div>
      {last?.notes && <p className="flex-1 text-sm leading-6 text-muted-foreground">{last.notes}</p>}
      {last && (
        <dl className="grid grid-cols-5 gap-1 text-center text-xs text-muted-foreground">
          {(
            [
              ["Read", last.scores.readability],
              ["Focus", last.scores.focus],
              ["Contrast", last.scores.contrast],
              ["Emotion", last.scores.emotion],
              ["Adds", last.scores.titleSynergy],
            ] as const
          ).map(([k, v]) => (
            <div key={k} className="rounded-md bg-card py-1">
              <dt>{k}</dt>
              <dd className="tabular-nums text-foreground">{Math.round(v)}</dd>
            </div>
          ))}
        </dl>
      )}
      <Button className="self-start" variant={rank === 1 ? "default" : "outline"} onClick={onOpen} disabled={opening}>
        {opening ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <PenSquare className="size-4" aria-hidden />}
        Open in editor
      </Button>
    </li>
  );
}

export function GeneratePage() {
  useDocumentTitle("Generate");
  const { refreshStats } = useLibrary();
  const [title, setTitle] = useState("");
  const [angle, setAngle] = useState("");
  const [reference, setReference] = useState<Thumbnail | null>(null);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [findWeb, setFindWeb] = useState(true);
  const [refOpen, setRefOpen] = useState(false);
  const [photosOpen, setPhotosOpen] = useState(false);
  const [titleError, setTitleError] = useState<string | null>(null);

  const [run, setRun] = useState<RunState>("idle");
  const [stage, setStage] = useState<Stage | null>(null);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [variants, setVariants] = useState<Variant[]>([]);
  const [ranked, setRanked] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const logId = useRef(0);
  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  const onProgress = useCallback((e: ProgressEvent) => {
    if (e.stage !== "error") setStage((s) => (s && ORDER.indexOf(s) > ORDER.indexOf(e.stage) && e.stage !== "done" ? s : e.stage));
    setLog((l) => [...l, { id: ++logId.current, stage: e.stage, message: e.message }].slice(-80));
    if (e.variant) {
      const v = e.variant;
      setVariants((list) => {
        const i = list.findIndex((x) => x.id === v.id);
        if (i < 0) return [...list, v];
        const next = [...list];
        next[i] = v;
        return next;
      });
    }
  }, []);

  const generate = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!title.trim()) {
      setTitleError("Enter the video title so the AI knows what the video is about.");
      titleRef.current?.focus();
      return;
    }
    setTitleError(null);
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setRun("running");
    setStage("planning");
    setLog([]);
    setVariants([]);
    setRanked(false);
    setFailure(null);

    const brief: Brief = {
      videoTitle: title.trim(),
      angle: angle.trim() || undefined,
      mustUsePhotoIds: photos.map((p) => p.id),
      referenceThumbnail: reference ? { id: reference.id, analysis: referenceAnalysis(reference), imageUrl: reference.previewUrl } : undefined,
    };
    const adapters = createBrowserAdapters({
      findWebPhotos: findWeb,
      signal: ac.signal,
      log: (message) => onProgress({ stage: "photos", message }),
    });
    try {
      const result = await generateThumbnails(brief, adapters, {
        variants: 3,
        maxRounds: 2,
        candidatePhotos: photos,
        signal: ac.signal,
        onProgress,
      });
      if (ac.signal.aborted) return;
      setVariants(result);
      setRanked(true);
      setRun("done");
      setStage("done");
    } catch (err) {
      if (err instanceof HarnessAborted || ac.signal.aborted) {
        setRun("stopped");
        return;
      }
      setFailure(errorMessage(err));
      setRun("failed");
    }
  };

  const stop = () => {
    abortRef.current?.abort();
    setRun("stopped");
  };

  const openInEditor = async (v: Variant) => {
    setOpening(v.id);
    try {
      const project = await api.projects.create({
        name: `${title.trim() || "Generated"} (${ARCHETYPES[v.archetype].name})`,
        document: v.document,
        referenceIds: reference ? [reference.id] : [],
      });
      refreshStats();
      navigate(`/projects/${encodeURIComponent(project.id)}`);
    } catch (err) {
      setFailure(`Couldn't create the project: ${errorMessage(err)}`);
      setOpening(null);
    }
  };

  const running = run === "running";
  const stageIndex = stage ? STEPS.findIndex((s) => s.stage === stage) : -1;

  return (
    <ScrollArea className="touch-targets h-full">
      <div className="mx-auto max-w-[110rem] px-4 pb-24 pt-6 sm:px-6">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Generate</h1>

        <div className="mt-8 grid gap-8 lg:grid-cols-[22rem_minmax(0,1fr)]">
          <form onSubmit={(e) => void generate(e)} noValidate className="flex flex-col gap-6 lg:sticky lg:top-6 lg:self-start">
            <div>
              <Label htmlFor="gen-title">Video title</Label>
              <Input
                id="gen-title"
                ref={titleRef}
                className="mt-2"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="I Tried Saving The Worst Restaurant In America"
                aria-invalid={!!titleError}
                aria-describedby={titleError ? "gen-title-error" : undefined}
                maxLength={200}
              />
              {titleError && (
                <p id="gen-title-error" className="mt-1.5 text-sm text-destructive">
                  {titleError}
                </p>
              )}
            </div>

            <div>
              <Label htmlFor="gen-angle">Angle or notes (optional)</Label>
              <Input
                id="gen-angle"
                className="mt-2"
                value={angle}
                onChange={(e) => setAngle(e.target.value)}
                placeholder="The owner closes three weeks later"
                maxLength={600}
              />
            </div>

            <div>
              <p className="text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground" id="gen-ref-label">
                Reference thumbnail (optional)
              </p>
              {reference ? (
                <div className="mt-2 flex items-center gap-3">
                  <Thumb src={reference.previewUrl} alt="" className="aspect-video w-28 rounded-md object-cover ring-1 ring-border" />
                  <p className="min-w-0 flex-1 truncate text-sm text-foreground">{reference.videoTitle || reference.ocrText || "Reference"}</p>
                  <Button type="button" variant="ghost" size="icon" aria-label="Remove reference" onClick={() => setReference(null)}>
                    <X className="size-4" aria-hidden />
                  </Button>
                </div>
              ) : (
                <Button type="button" variant="outline" className="mt-2 w-full" onClick={() => setRefOpen(true)} aria-describedby="gen-ref-label">
                  <ImagePlus className="size-4" aria-hidden />
                  Choose from library
                </Button>
              )}
            </div>

            <div>
              <p className="text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground" id="gen-photos-label">
                Photos to use (optional)
              </p>
              {photos.length > 0 && (
                <ul className="mt-2 grid grid-cols-4 gap-2" aria-labelledby="gen-photos-label">
                  {photos.map((p) => (
                    <li key={p.id} className="relative">
                      <Thumb src={p.previewUrl} alt={p.title || p.filename} className="aspect-square w-full rounded-md object-cover ring-1 ring-border" />
                      <Button
                        type="button"
                        variant="secondary"
                        size="icon"
                        aria-label={`Remove ${p.title || p.filename}`}
                        onClick={() => setPhotos((list) => list.filter((x) => x.id !== p.id))}
                        className="hit-44 absolute right-1 top-1 size-6 rounded-full p-0"
                      >
                        <X className="size-3" aria-hidden />
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
              <Button type="button" variant="outline" className="mt-2 w-full" onClick={() => setPhotosOpen(true)} aria-describedby="gen-photos-label">
                <ImagePlus className="size-4" aria-hidden />
                {photos.length ? "Change photos" : "Choose photos"}
              </Button>
              <label className="mt-3 flex items-start gap-2 text-sm text-foreground">
                <Checkbox checked={findWeb} onChange={(e) => setFindWeb(e.target.checked)} className="mt-0.5" />
                <span>
                  Find missing photos on the web
                  <span className="block text-xs text-muted-foreground">Adds Openverse images to your library.</span>
                </span>
              </label>
            </div>

            <div className="flex gap-2">
              <Button type="submit" className="flex-1" disabled={running}>
                {running ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Sparkles className="size-4" aria-hidden />}
                {variants.length && !running ? "Generate again" : "Generate 3 thumbnails"}
              </Button>
              {running && (
                <Button type="button" variant="secondary" onClick={stop}>
                  <Square className="size-4" aria-hidden />
                  Stop
                </Button>
              )}
            </div>
          </form>

          <section aria-labelledby="gen-results" className="min-w-0">
            <h2 id="gen-results" className="sr-only">
              Results
            </h2>
            {run === "idle" ? (
              <div className="rounded-2xl border border-dashed border-border bg-card/60 px-6 py-12 text-center">
                <Sparkles className="mx-auto size-6 text-muted-foreground" aria-hidden />
                <p className="mt-3 text-base font-semibold text-foreground">Your drafts appear here</p>
                <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">Enter a video title to get three layouts.</p>
              </div>
            ) : (
              <>
                <ol className="flex flex-wrap gap-x-4 gap-y-2" aria-label="Progress">
                  {STEPS.map((s, i) => {
                    const doneStep = run === "done" || (stageIndex >= 0 && i < stageIndex);
                    const current = running && i === stageIndex;
                    return (
                      <li
                        key={s.stage}
                        aria-current={current ? "step" : undefined}
                        className={cn("flex items-center gap-1.5 text-sm", current ? "text-foreground" : doneStep ? "text-success" : "text-muted-foreground")}
                      >
                        {current ? (
                          <Loader2 className="size-4 animate-spin" aria-hidden />
                        ) : doneStep ? (
                          <Check className="size-4" aria-hidden />
                        ) : (
                          <span className="size-4 rounded-full border border-border" aria-hidden />
                        )}
                        {s.label}
                      </li>
                    );
                  })}
                </ol>

                {(run === "failed" || failure) && (
                  <div role="alert" className="mt-4 flex items-start gap-3 rounded-lg border border-destructive/40 bg-destructive/10 p-4">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-foreground">Generation failed</p>
                      <p className="mt-1 text-sm text-muted-foreground">{failure}</p>
                    </div>
                    <Button variant="secondary" size="sm" onClick={() => void generate()}>
                      <RefreshCw className="size-4" aria-hidden />
                      Try again
                    </Button>
                  </div>
                )}
                {run === "stopped" && (
                  <p role="status" className="mt-4 text-sm text-muted-foreground">
                    Stopped. {variants.length ? "Drafts made so far are kept below." : "No drafts were finished."}
                  </p>
                )}

                {variants.length > 0 ? (
                  <ul aria-label="Drafts" className="mt-6 grid gap-x-6 gap-y-8 sm:grid-cols-2 2xl:grid-cols-3">
                    {variants.map((v, i) => (
                      <VariantCard key={v.id} variant={v} rank={ranked ? i + 1 : null} opening={opening === v.id} onOpen={() => void openInEditor(v)} />
                    ))}
                  </ul>
                ) : running ? (
                  <ul aria-hidden className="mt-6 grid gap-x-6 gap-y-8 sm:grid-cols-2 2xl:grid-cols-3">
                    {[0, 1, 2].map((i) => (
                      <li key={i}>
                        <div className="aspect-video animate-pulse rounded-lg bg-card motion-reduce:animate-none" />
                        <div className="mt-3 h-4 w-2/3 animate-pulse rounded bg-card motion-reduce:animate-none" />
                      </li>
                    ))}
                  </ul>
                ) : null}

                <details className="mt-8" open={running}>
                  <summary className="flex min-h-9 cursor-pointer items-center text-sm font-medium text-muted-foreground hover:text-foreground">Activity log ({log.length})</summary>
                  <ol aria-live="polite" className="mt-3 space-y-1.5 font-mono text-xs leading-5 text-muted-foreground">
                    {log.slice(-20).map((l) => (
                      <li key={l.id} className="whitespace-pre-wrap">
                        <span className="text-foreground">{l.stage}</span> {l.message}
                      </li>
                    ))}
                  </ol>
                </details>
              </>
            )}
          </section>
        </div>
      </div>

      <ReferencePicker
        open={refOpen}
        onClose={() => setRefOpen(false)}
        selectedIds={reference ? [reference.id] : []}
        onPick={(t) => {
          setReference(t);
          setRefOpen(false);
        }}
      />
      <PhotoPicker open={photosOpen} onClose={() => setPhotosOpen(false)} selected={photos} onChange={setPhotos} />
    </ScrollArea>
  );
}

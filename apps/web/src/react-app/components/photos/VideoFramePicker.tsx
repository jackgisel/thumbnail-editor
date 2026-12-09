import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, Film, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { api, errorMessage, type Photo } from "@/lib/api";
import { aiApi } from "@/lib/harness";
import { makePreview } from "@/lib/image";
import { cn } from "@/lib/utils";
import { PhotoImage } from "./PhotoCard";
import { clock, dHash, distinctSharpest, MIN_FACE_PX, rankFaceFrames, sampleTimes, sharpness, toGray, type Box, type RankedFrame } from "@/lib/video-frames";

/** How many of the sharpest distinct frames are sent to face detection. */
const DETECT_LIMIT = 20;
/** Frames ticked for you when the list appears. */
const PRESELECT = 6;

type Scanned = { time: number; sharpness: number; hash: string; faces: Box[]; full?: Blob };
type Offer = RankedFrame<Scanned> & { blob: Blob; url: string };

type Stage =
  | { step: "pick"; error?: string }
  | { step: "scanning"; label: string; done: number; total: number }
  | { step: "choose"; clip: string; offers: Offer[]; frameH: number }
  | { step: "adding"; clip: string; offers: Offer[]; done: number; total: number }
  | { step: "added"; count: number; failed: number };

type Props = {
  open: boolean;
  onClose: () => void;
  onImported: (photo: Photo) => void;
};

function once(el: HTMLVideoElement, ok: string, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = () => {
      el.removeEventListener(ok, done);
      el.removeEventListener("error", fail);
      resolve();
    };
    const fail = () => {
      el.removeEventListener(ok, done);
      reject(new Error("This video can't be read in the browser. Try an MP4 (H.264) or WebM file."));
    };
    signal.addEventListener("abort", () => reject(new DOMException("Cancelled", "AbortError")), { once: true });
    el.addEventListener(ok, done);
    el.addEventListener("error", fail);
  });
}

function canvasBlob(c: HTMLCanvasElement, quality = 0.92): Promise<Blob> {
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not encode frame"))), "image/jpeg", quality));
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error ?? new Error("read failed"));
    r.readAsDataURL(blob);
  });
}

/** Grab frames, keep the sharp distinct ones, find faces, crop around them. All in the browser except face detection. */
async function scanVideo(file: File, onStage: (s: Extract<Stage, { step: "scanning" }>) => void, signal: AbortSignal) {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = url;
  try {
    await once(video, "loadedmetadata", signal);
    const W = video.videoWidth;
    const H = video.videoHeight;
    if (!W || !H) throw new Error("This file has no video picture.");
    const seek = async (t: number) => {
      const p = once(video, "seeked", signal);
      video.currentTime = t;
      await p;
    };

    // 1. Sharpness and a look-alike hash for every sampled frame (small copies only).
    const times = sampleTimes(video.duration);
    const sw = 320;
    const sh = Math.max(1, Math.round((sw * H) / W));
    const small = document.createElement("canvas");
    small.width = sw;
    small.height = sh;
    const sctx = small.getContext("2d", { willReadFrequently: true })!;
    const tiny = document.createElement("canvas");
    tiny.width = 9;
    tiny.height = 8;
    const tctx = tiny.getContext("2d", { willReadFrequently: true })!;
    const scanned: Scanned[] = [];
    for (const [i, t] of times.entries()) {
      onStage({ step: "scanning", label: "Reading frames", done: i, total: times.length });
      await seek(t);
      sctx.drawImage(video, 0, 0, sw, sh);
      const s = sharpness(toGray(sctx.getImageData(0, 0, sw, sh).data, sw, sh), sw, sh);
      tctx.drawImage(video, 0, 0, 9, 8);
      scanned.push({ time: t, sharpness: s, hash: dHash(toGray(tctx.getImageData(0, 0, 9, 8).data, 9, 8)), faces: [] });
    }

    // 2. Faces in the sharpest frames that don't repeat one another.
    const picks = distinctSharpest(scanned, DETECT_LIMIT);
    const full = document.createElement("canvas");
    full.width = W;
    full.height = H;
    const fctx = full.getContext("2d")!;
    const det = document.createElement("canvas");
    const k = Math.min(1, 768 / Math.max(W, H));
    det.width = Math.round(W * k);
    det.height = Math.round(H * k);
    const dctx = det.getContext("2d")!;
    for (const [i, f] of picks.entries()) {
      onStage({ step: "scanning", label: "Finding faces", done: i, total: picks.length });
      await seek(f.time);
      fctx.drawImage(video, 0, 0);
      f.full = await canvasBlob(full);
      dctx.drawImage(video, 0, 0, det.width, det.height);
      const res = await aiApi.detect(await blobToDataUrl(await canvasBlob(det, 0.85)), "face", signal).catch(() => ({ boxes: [] }));
      f.faces = res.boxes;
    }

    // 3. One-face frames, cropped head-and-shoulders.
    const ranked = rankFaceFrames(picks, W, H);
    const offers: Offer[] = [];
    const out = document.createElement("canvas");
    const octx = out.getContext("2d")!;
    for (const r of ranked) {
      const bmp = await createImageBitmap(r.frame.full!);
      out.width = Math.round(r.crop.width * W);
      out.height = Math.round(r.crop.height * H);
      octx.drawImage(bmp, r.crop.x * W, r.crop.y * H, out.width, out.height, 0, 0, out.width, out.height);
      bmp.close();
      const blob = await canvasBlob(out);
      offers.push({ ...r, blob, url: URL.createObjectURL(blob) });
    }
    return { offers, frameH: H };
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

export function VideoFramePicker({ open, onClose, onImported }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const pickRef = useRef<HTMLButtonElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const scan = useRef<AbortController | null>(null);
  const [stage, setStage] = useState<Stage>({ step: "pick" });
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [hint, setHint] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const offers = stage.step === "choose" || stage.step === "adding" ? stage.offers : [];

  const reset = () => {
    scan.current?.abort();
    scan.current = null;
    offers.forEach((o) => URL.revokeObjectURL(o.url));
    setSelected(new Set());
    setHint(null);
    setStage({ step: "pick" });
    requestAnimationFrame(() => pickRef.current?.focus());
  };

  const close = () => {
    if (stage.step === "adding") return;
    scan.current?.abort();
    offers.forEach((o) => URL.revokeObjectURL(o.url));
    setSelected(new Set());
    setHint(null);
    setStage({ step: "pick" });
    onClose();
  };

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
      requestAnimationFrame(() => pickRef.current?.focus());
    }
    if (!open && el.open) el.close();
  }, [open]);

  const start = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("video/")) {
      setStage({ step: "pick", error: `“${file.name}” isn't a video file.` });
      return;
    }
    const ac = new AbortController();
    scan.current = ac;
    setStage({ step: "scanning", label: "Opening video", done: 0, total: 1 });
    try {
      const { offers: found, frameH } = await scanVideo(file, (s) => !ac.signal.aborted && setStage(s), ac.signal);
      if (ac.signal.aborted) return;
      const clip = file.name.replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ").trim() || "Video";
      setSelected(new Set(found.map((o, i) => (o.small ? -1 : i)).filter((i) => i >= 0).slice(0, PRESELECT)));
      setStage({ step: "choose", clip, offers: found, frameH });
      requestAnimationFrame(() => addRef.current?.focus());
    } catch (err) {
      if (ac.signal.aborted) return;
      setStage({ step: "pick", error: errorMessage(err) });
    }
  };

  const add = async () => {
    if (stage.step !== "choose") return;
    if (!selected.size) {
      setHint("Tick at least one frame to add.");
      return;
    }
    const chosen = stage.offers.filter((_, i) => selected.has(i));
    const total = chosen.length;
    let done = 0;
    let failed = 0;
    setHint(null);
    setStage({ step: "adding", clip: stage.clip, offers: stage.offers, done, total });
    const queue = [...chosen];
    const worker = async () => {
      for (let o = queue.shift(); o; o = queue.shift()) {
        const title = `${stage.clip} @ ${clock(o.frame.time)}`;
        try {
          const file = new File([o.blob], `${title.replace(/[^\w @.-]+/g, " ")}.jpg`, { type: "image/jpeg" });
          const { preview, width, height, colors } = await makePreview(file);
          const res = await api.photos.upload(file, { preview: preview ?? undefined, width: width || undefined, height: height || undefined, colors, title, tags: ["video-frame"] });
          onImported(res.photo);
        } catch {
          failed++;
        }
        done++;
        setStage((s) => (s.step === "adding" ? { ...s, done } : s));
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    stage.offers.forEach((o) => URL.revokeObjectURL(o.url));
    setSelected(new Set());
    setStage({ step: "added", count: total - failed, failed });
  };

  const toggle = (i: number) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });

  const allSmall = offers.length > 0 && offers.every((o) => o.small);
  const busy = stage.step === "scanning" || stage.step === "adding";

  return (
    <dialog
      ref={ref}
      aria-labelledby="video-frames-title"
      onClose={close}
      onCancel={(e) => {
        e.preventDefault();
        // Escape steps back to choosing a video; on the first step it closes.
        if (stage.step === "scanning" || stage.step === "choose") reset();
        else close();
      }}
      onClick={(e) => e.target === ref.current && !busy && close()}
      className="touch-targets m-auto h-[min(100dvh-2rem,56rem)] w-[min(100vw-2rem,72rem)] overflow-hidden rounded-xl border border-border bg-card p-0 text-foreground shadow-2xl backdrop:bg-background/70 backdrop:backdrop-blur-sm"
    >
      {open && (
        <div className="flex h-full flex-col">
          <header className="flex shrink-0 items-center gap-3 border-b border-border px-5 py-3">
            <h2 id="video-frames-title" className="flex-1 text-base font-semibold">
              Add frames from a video
            </h2>
            <Button variant="ghost" size="icon" className="size-11" onClick={close} disabled={stage.step === "adding"} aria-label="Close">
              <X className="size-4" aria-hidden />
            </Button>
          </header>

          <Input
            ref={fileRef}
            type="file"
            accept="video/*"
            hidden
            onChange={(e) => {
              void start(e.target.files?.[0]);
              e.target.value = "";
            }}
          />

          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 [scrollbar-color:var(--color-border)_transparent] [scrollbar-width:thin]">
            {stage.step === "pick" && (
              <div
                className={cn(
                  "flex h-full min-h-72 flex-col items-center justify-center gap-4 rounded-xl border-2 border-dashed px-6 text-center",
                  dragging ? "border-primary bg-primary/5" : "border-border",
                )}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  void start(e.dataTransfer.files?.[0]);
                }}
              >
                <Film className="size-8 text-muted-foreground" aria-hidden />
                <div>
                  <p className="font-medium">Pull face shots from your own footage</p>
                  <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">Only the frames you add are uploaded.</p>
                </div>
                <Button ref={pickRef} onClick={() => fileRef.current?.click()}>
                  Choose a video
                </Button>
                <p className="text-xs text-muted-foreground">or drop a video file here</p>
                {stage.error && (
                  <p role="alert" className="text-sm text-destructive">
                    {stage.error}
                  </p>
                )}
              </div>
            )}

            {stage.step === "scanning" && (
              <div className="flex h-full min-h-72 flex-col items-center justify-center gap-4" role="status" aria-live="polite">
                <Loader2 className="size-6 animate-spin text-muted-foreground" aria-hidden />
                <p className="text-sm">
                  {stage.label}… {stage.total > 1 ? `${stage.done} of ${stage.total}` : ""}
                </p>
                <div className="h-1.5 w-64 overflow-hidden rounded-full bg-border" aria-hidden>
                  <div className="h-full origin-left bg-primary transition-transform" style={{ transform: `scaleX(${stage.done / Math.max(1, stage.total)})` }} />
                </div>
                <Button variant="ghost" className="h-11 sm:h-9" onClick={reset}>
                  Cancel
                </Button>
              </div>
            )}

            {(stage.step === "choose" || stage.step === "adding") && (
              <>
                {offers.length === 0 ? (
                  <div className="flex min-h-72 flex-col items-center justify-center gap-3 text-center">
                    <p className="font-medium">No frame shows one clear face</p>
                    <p className="max-w-md text-sm text-muted-foreground">Try a clip where you face the camera alone and fill more of the picture.</p>
                  </div>
                ) : (
                  <>
                    <p className="mb-3 text-sm text-muted-foreground">
                      Tick the frames to add.
                    </p>
                    {allSmall && (
                      <div className="mb-4 flex gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm" role="note">
                        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
                        <p>Faces under {MIN_FACE_PX} px look soft in a thumbnail. Use footage where your face fills more of the frame.</p>
                      </div>
                    )}
                    <ul aria-label="Frames" className="grid grid-cols-2 gap-4 sm:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))]">
                      {offers.map((o, i) => {
                        const id = `frame-${i}`;
                        return (
                          <li key={o.url} className="min-w-0">
                            <label
                              htmlFor={id}
                              className={cn(
                                "flex cursor-pointer flex-col gap-2 rounded-lg p-1 ring-1 ring-border/60",
                                selected.has(i) && "ring-2 ring-primary",
                              )}
                            >
                              <span className="relative block aspect-[4/5] overflow-hidden rounded bg-background">
                                <PhotoImage src={o.url} alt={`Frame at ${clock(o.frame.time)}`} className="size-full object-cover" />
                                <Checkbox id={id} checked={selected.has(i)} onChange={() => toggle(i)} disabled={stage.step === "adding"} className="absolute left-2 top-2" />
                              </span>
                              <span className="flex items-center justify-between gap-2 px-1 pb-1 text-xs">
                                <span className="tabular-nums">{clock(o.frame.time)}</span>
                                {o.small ? <span className="text-warning">Small face · {o.facePx} px</span> : <span className="text-muted-foreground">Face {o.facePx} px</span>}
                              </span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  </>
                )}
              </>
            )}

            {stage.step === "added" && (
              <div className="flex h-full min-h-72 flex-col items-center justify-center gap-3 text-center" role="status">
                <Check className="size-7 text-success" aria-hidden />
                <p className="font-medium">
                  Added {stage.count} {stage.count === 1 ? "frame" : "frames"} to your photos
                </p>
                {stage.failed > 0 && (
                  <p role="alert" className="text-sm text-destructive">
                    {stage.failed} could not be uploaded.
                  </p>
                )}
              </div>
            )}
          </div>

          {(stage.step === "choose" || stage.step === "adding" || stage.step === "added") && (
            <footer className="relative z-10 flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border bg-card px-5 py-3">
              {hint && (
                <p role="alert" className="mr-auto text-sm text-destructive">
                  {hint}
                </p>
              )}
              {stage.step === "added" ? (
                <>
                  <Button variant="ghost" className="h-11 sm:h-9" onClick={reset}>
                    Use another video
                  </Button>
                  <Button className="h-11 sm:h-9" onClick={close}>Back to photos</Button>
                </>
              ) : (
                <>
                  <Button variant="ghost" className="h-11 sm:h-9" onClick={reset} disabled={stage.step === "adding"}>
                    Choose another video
                  </Button>
                  {offers.length > 0 && (
                    <Button ref={addRef} className="h-11 sm:h-9" onClick={() => void add()} aria-busy={stage.step === "adding"} disabled={stage.step === "adding"}>
                      {stage.step === "adding" && <Loader2 className="size-4 animate-spin" aria-hidden />}
                      {stage.step === "adding" ? `Adding ${stage.done} of ${stage.total}…` : `Add ${selected.size} ${selected.size === 1 ? "frame" : "frames"}`}
                    </Button>
                  )}
                </>
              )}
            </footer>
          )}
        </div>
      )}
    </dialog>
  );
}

import { useEffect, useRef, useState } from "react";
import { Loader2, Scissors, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CHECKERBOARD, PhotoImage, photoLabel } from "@/components/photos/PhotoCard";
import { api, errorMessage, type Photo } from "@/lib/api";
import { useDebouncedValue } from "@/lib/hooks";
import { Link } from "@/lib/router";

export type PhotoChoice = { photo: Photo; variant: "cutout" | "original" };

type Props = { open: boolean; onClose: () => void; onPick: (choice: PhotoChoice) => void };

/** Choose a photo-library image (original or background-removed cutout) to place in the editor. */
export function PhotoPicker({ open, onClose, onPick }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState("");
  const q = useDebouncedValue(text.trim(), 250);
  const [cutoutsOnly, setCutoutsOnly] = useState(false);
  const [items, setItems] = useState<Photo[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const ac = new AbortController();
    setError(null);
    api.photos
      .search({ q, hasCutout: cutoutsOnly, limit: 60 }, ac.signal)
      .then((res) => setItems(res.items))
      .catch((err) => !ac.signal.aborted && setError(errorMessage(err)));
    return () => ac.abort();
  }, [open, q, cutoutsOnly]);

  return (
    <dialog
      ref={ref}
      aria-labelledby="photo-picker-title"
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === ref.current && onClose()}
      className="touch-targets m-auto h-[min(100dvh-2rem,48rem)] w-[min(100vw-2rem,60rem)] overflow-hidden rounded-xl border border-border bg-card p-0 text-foreground shadow-2xl backdrop:bg-background/70 backdrop:backdrop-blur-sm"
    >
      {open && (
        <div className="flex h-full flex-col">
          <header className="flex shrink-0 items-center gap-3 border-b border-border px-5 py-3">
            <h2 id="photo-picker-title" className="flex-1 text-base font-semibold">
              Add a photo
            </h2>
            <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close">
              <X className="size-4" aria-hidden />
            </Button>
          </header>
          <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-border px-5 py-3">
            <div className="relative min-w-0 flex-1">
              <label htmlFor="photo-picker-search" className="sr-only">
                Search photos
              </label>
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                id="photo-picker-search"
                type="search"
                autoFocus
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Search people, expressions, objects…"
                className="px-10 shadow-none"
              />
            </div>
            <Button variant="outline" aria-pressed={cutoutsOnly} onClick={() => setCutoutsOnly((v) => !v)} className={cutoutsOnly ? "border-success/40 bg-success/10 text-success hover:bg-success/15" : undefined}>
              <Scissors className="size-4" aria-hidden />
              Has cutout
            </Button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 [scrollbar-color:var(--color-border)_transparent] [scrollbar-width:thin]">
            {error ? (
              <p className="text-sm text-destructive" role="alert">
                Couldn't load photos: {error}
              </p>
            ) : items === null ? (
              <div className="flex justify-center py-16 text-muted-foreground">
                <Loader2 className="size-5 animate-spin" aria-label="Loading photos" />
              </div>
            ) : items.length === 0 ? (
              <p className="py-16 text-center text-sm text-muted-foreground">
                No photos match.{" "}
                <Link to="/photos" className="text-primary underline-offset-4 hover:underline">
                  Open the photo library
                </Link>{" "}
                to add or find some.
              </p>
            ) : (
              <ul aria-label="Photos" className="grid grid-cols-2 gap-4 sm:grid-cols-[repeat(auto-fill,minmax(10rem,1fr))]">
                {items.map((p) => {
                  const label = photoLabel(p);
                  return (
                    <li key={p.id} className="flex min-w-0 flex-col">
                      <div className="aspect-[4/5] overflow-hidden rounded-lg bg-background ring-1 ring-border/60" style={p.cutoutUrl ? CHECKERBOARD : undefined}>
                        <PhotoImage src={p.cutoutUrl ?? p.previewUrl} alt={p.description || label} className={p.cutoutUrl ? "size-full object-contain" : "size-full object-cover"} />
                      </div>
                      <p className="mt-2 truncate text-sm font-medium" title={label}>
                        {label}
                      </p>
                      <div className="mt-1.5 flex gap-1">
                        {p.cutoutUrl && (
                          <Button size="sm" className="flex-1" onClick={() => onPick({ photo: p, variant: "cutout" })} aria-label={`Add cutout of ${label}`}>
                            Cutout
                          </Button>
                        )}
                        <Button size="sm" variant="secondary" className="flex-1" onClick={() => onPick({ photo: p, variant: "original" })} aria-label={`Add photo ${label}`}>
                          Photo
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </dialog>
  );
}

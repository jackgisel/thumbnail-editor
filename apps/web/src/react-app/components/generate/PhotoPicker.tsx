import { useEffect, useState } from "react";
import { Check, ImageOff, Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api, errorMessage } from "@/lib/api";
import type { Photo } from "../../../shared/api";
import { useDebouncedValue } from "@/lib/hooks";
import { cn } from "@/lib/utils";

type Props = {
  open: boolean;
  onClose: () => void;
  selected: Photo[];
  onChange: (photos: Photo[]) => void;
  max?: number;
};

function Tile({ photo, on, disabled, onToggle }: { photo: Photo; on: boolean; disabled: boolean; onToggle: () => void }) {
  const [broken, setBroken] = useState(false);
  return (
    <Button
      type="button"
      variant="ghost"
      aria-pressed={on}
      disabled={disabled}
      onClick={onToggle}
      className="group block h-auto w-full whitespace-normal rounded-lg p-0 text-left hover:bg-transparent disabled:cursor-not-allowed disabled:opacity-40"
    >
      <span
        className={cn(
          "relative block aspect-square overflow-hidden rounded-lg bg-card ring-1",
          on ? "ring-2 ring-ring" : "ring-border group-hover:ring-muted-foreground",
        )}
      >
        {broken ? (
          <span className="flex size-full items-center justify-center text-muted-foreground">
            <ImageOff className="size-5" aria-hidden />
          </span>
        ) : (
          <img src={photo.previewUrl} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} className="size-full object-cover" />
        )}
        {on && (
          <span className="absolute right-1.5 top-1.5 flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <Check className="size-4" aria-hidden />
          </span>
        )}
      </span>
      <span className="mt-1 block truncate text-xs font-normal text-foreground">{photo.title || photo.filename}</span>
    </Button>
  );
}

/** Multi-select over the photo library (people, objects, scenes). */
export function PhotoPicker({ open, onClose, selected, onChange, max = 6 }: Props) {
  const [q, setQ] = useState("");
  const debounced = useDebouncedValue(q, 250);
  const [items, setItems] = useState<Photo[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const ac = new AbortController();
    setError(null);
    api.photos
      .search({ q: debounced, limit: 36 }, ac.signal)
      .then((r) => setItems(r.items))
      .catch((err) => !ac.signal.aborted && setError(errorMessage(err)));
    return () => ac.abort();
  }, [debounced, open]);

  const ids = new Set(selected.map((p) => p.id));
  const toggle = (p: Photo) => {
    if (ids.has(p.id)) onChange(selected.filter((x) => x.id !== p.id));
    else if (selected.length < max) onChange([...selected, p]);
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Choose photos"
      description={`Pick up to ${max}. Each one appears in at least one thumbnail.`}
      className="w-[min(100vw-2rem,48rem)]"
      footer={
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm text-muted-foreground tabular-nums">
            {selected.length} of {max} picked
          </span>
          <Button onClick={onClose}>Done</Button>
        </div>
      }
    >
      <div className="relative">
        <label htmlFor="photo-search" className="sr-only">
          Search photos
        </label>
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          id="photo-search"
          type="search"
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search people, places, objects…"
          className="pl-9"
        />
      </div>
      <div className="mt-4 min-h-48">
        {error ? (
          <p className="text-sm text-destructive">Couldn't search your photos. {error}</p>
        ) : !items ? (
          <div className="flex h-48 items-center justify-center text-muted-foreground">
            <Loader2 className="size-5 animate-spin" aria-label="Loading" />
          </div>
        ) : items.length === 0 ? (
          <p className="py-12 text-center text-sm text-muted-foreground">
            {debounced ? `No photos match “${debounced}”.` : "Your photo library is empty. Generate can still find photos on the web."}
          </p>
        ) : (
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {items.map((p) => (
              <li key={p.id}>
                <Tile photo={p} on={ids.has(p.id)} disabled={!ids.has(p.id) && selected.length >= max} onToggle={() => toggle(p)} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}

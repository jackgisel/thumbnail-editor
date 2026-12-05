import { useEffect, useState } from "react";
import { Check, Loader2, Search } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { api, errorMessage, type Thumbnail } from "@/lib/api";
import { thumbnailLabel } from "@/lib/format";
import { useDebouncedValue } from "@/lib/hooks";
import { cn } from "@/lib/utils";

type Props = {
  open: boolean;
  onClose: () => void;
  selectedIds: string[];
  onPick: (t: Thumbnail) => void;
};

export function ReferencePicker({ open, onClose, selectedIds, onPick }: Props) {
  const [q, setQ] = useState("");
  const debounced = useDebouncedValue(q, 250);
  const [items, setItems] = useState<Thumbnail[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const ac = new AbortController();
    setError(null);
    api.thumbnails
      .list({ q: debounced, limit: 30 }, ac.signal)
      .then((r) => setItems(r.items))
      .catch((err) => !ac.signal.aborted && setError(errorMessage(err)));
    return () => ac.abort();
  }, [debounced, open]);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Add a reference"
      description="Pick a thumbnail from your library. It shows in the References panel so you can trace it."
      className="w-[min(100vw-2rem,48rem)]"
    >
      <div className="relative">
        <label htmlFor="ref-search" className="sr-only">
          Search library
        </label>
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden />
        <input
          id="ref-search"
          type="search"
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search text, descriptions, channels…"
          className="h-9 w-full rounded-md border border-slate-700 bg-slate-950 pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/50"
        />
      </div>
      <div className="mt-4 min-h-48">
        {error ? (
          <p className="text-sm text-rose-300">Couldn't search the library. {error}</p>
        ) : !items ? (
          <div className="flex h-48 items-center justify-center text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin" aria-label="Loading" />
          </div>
        ) : items.length === 0 ? (
          <p className="py-12 text-center text-sm text-slate-400">
            {debounced ? `Nothing matches “${debounced}”.` : "Your library is empty. Add screenshots on the Library page."}
          </p>
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {items.map((t) => {
              const added = selectedIds.includes(t.id);
              const label = thumbnailLabel(t);
              return (
                <li key={t.id}>
                  <button
                    type="button"
                    disabled={added}
                    onClick={() => onPick(t)}
                    className="group block w-full rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 disabled:cursor-default"
                  >
                    <span
                      className={cn(
                        "relative block aspect-video overflow-hidden rounded-lg bg-slate-900 ring-1 ring-slate-800",
                        !added && "group-hover:ring-sky-400/60",
                      )}
                    >
                      <img
                        src={t.previewUrl}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        className={cn("h-full w-full object-cover", added && "opacity-40")}
                      />
                      {added && (
                        <span className="absolute inset-0 flex items-center justify-center gap-1 text-xs font-medium text-slate-100">
                          <Check className="h-4 w-4" aria-hidden /> Added
                        </span>
                      )}
                    </span>
                    <span className="mt-1.5 block truncate text-xs text-slate-300">{label}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Dialog>
  );
}

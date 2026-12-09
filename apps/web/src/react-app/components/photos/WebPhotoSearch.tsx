import { useEffect, useRef, useState } from "react";
import { Check, Download, ExternalLink, Loader2, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, errorMessage, type Photo, type WebPhoto, type WebPhotoProvider } from "@/lib/api";
import { cn } from "@/lib/utils";
import { PhotoImage } from "./PhotoCard";

const PROVIDERS: { value: WebPhotoProvider; label: string; note: string }[] = [
  { value: "openverse", label: "Openverse", note: "Commercial use and edits allowed." },
  { value: "wikimedia", label: "Wikimedia Commons", note: "Best for public figures. Check each license." },
];

type ImportState = { status: "importing" } | { status: "done"; photo: Photo; duplicate: boolean } | { status: "error"; message: string };

type Props = {
  open: boolean;
  onClose: () => void;
  initialQuery?: string;
  onImported: (photo: Photo) => void;
  onOpenPhoto: (id: string) => void;
};

export function WebPhotoSearch({ open, onClose, initialQuery = "", onImported, onOpenPhoto }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(initialQuery);
  const [provider, setProvider] = useState<WebPhotoProvider>("wikimedia");
  const [search, setSearch] = useState<{ q: string; provider: WebPhotoProvider } | null>(null);
  const [items, setItems] = useState<WebPhoto[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imports, setImports] = useState<Record<string, ImportState>>({});

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
      requestAnimationFrame(() => inputRef.current?.focus());
    }
    if (!open && el.open) el.close();
  }, [open]);

  // Run a search whenever the query or provider is submitted.
  useEffect(() => {
    if (!search) return;
    const ac = new AbortController();
    setLoading(true);
    setError(null);
    api.webPhotos
      .search(search.q, search.provider, 1, ac.signal)
      .then((res) => {
        setItems(res.items);
        setPage(1);
        setHasMore(res.hasMore);
      })
      .catch((err) => !ac.signal.aborted && setError(errorMessage(err)))
      .finally(() => !ac.signal.aborted && setLoading(false));
    return () => ac.abort();
  }, [search]);

  const submit = (nextProvider = provider) => {
    const q = text.trim();
    if (!q) return;
    setSearch({ q, provider: nextProvider });
  };

  const loadMore = async () => {
    if (!search || loading) return;
    setLoading(true);
    try {
      const res = await api.webPhotos.search(search.q, search.provider, page + 1);
      setItems((prev) => [...prev, ...res.items.filter((i) => !prev.some((p) => p.url === i.url))]);
      setPage(page + 1);
      setHasMore(res.hasMore);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const importOne = async (w: WebPhoto) => {
    setImports((s) => ({ ...s, [w.url]: { status: "importing" } }));
    try {
      const res = await api.photos.import({
        url: w.url,
        previewUrl: w.thumbnailUrl !== w.url ? w.thumbnailUrl : undefined,
        title: w.title,
        sourcePage: w.sourcePage,
        license: w.license,
        attribution: w.attribution,
        tags: search ? [search.q.toLowerCase()] : [],
      });
      setImports((s) => ({ ...s, [w.url]: { status: "done", photo: res.photo, duplicate: res.duplicate } }));
      onImported(res.photo);
    } catch (err) {
      setImports((s) => ({ ...s, [w.url]: { status: "error", message: errorMessage(err) } }));
    }
  };

  const note = PROVIDERS.find((p) => p.value === provider)?.note;

  return (
    <dialog
      ref={ref}
      aria-labelledby="web-search-title"
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === ref.current && onClose()}
      className="touch-targets m-auto h-[min(100dvh-2rem,56rem)] w-[min(100vw-2rem,72rem)] overflow-hidden rounded-xl border border-border bg-card p-0 text-foreground shadow-2xl backdrop:bg-background/70 backdrop:backdrop-blur-sm"
    >
      {open && (
        <div className="flex h-full flex-col">
          <header className="flex shrink-0 items-center gap-3 border-b border-border px-5 py-3">
            <h2 id="web-search-title" className="flex-1 text-base font-semibold">
              Find photos on the web
            </h2>
            <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close">
              <X className="size-4" aria-hidden />
            </Button>
          </header>

          <form
            className="flex shrink-0 flex-col gap-3 border-b border-border px-5 py-4 sm:flex-row sm:items-center"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <div className="relative flex-1">
              <label htmlFor="web-search" className="sr-only">
                Search the web for photos
              </label>
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                ref={inputRef}
                id="web-search"
                type="search"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="A person, an object, a place…"
                className="px-10 shadow-none"
              />
            </div>
            <div role="group" aria-label="Source" className="flex rounded-md border border-border p-0.5">
              {PROVIDERS.map((p) => (
                <Button
                  key={p.value}
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-pressed={provider === p.value}
                  onClick={() => {
                    setProvider(p.value);
                    if (text.trim()) submit(p.value);
                  }}
                  className={cn(
                    "rounded px-3 text-sm",
                    provider === p.value ? "text-foreground ring-1 ring-inset ring-ring hover:bg-transparent" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {p.label}
                </Button>
              ))}
            </div>
            <Button type="submit" disabled={!text.trim()}>
              Search
            </Button>
          </form>

          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 [scrollbar-color:var(--color-border)_transparent] [scrollbar-width:thin]">
            <p className="mb-3 text-xs text-muted-foreground">{note}</p>
            {error && (
              <div className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive" role="alert">
                Search failed: {error}
              </div>
            )}
            {!search ? (
              <p className="py-16 text-center text-sm text-muted-foreground">Search for a person or thing.</p>
            ) : loading && items.length === 0 ? (
              <div className="flex justify-center py-16 text-muted-foreground">
                <Loader2 className="size-5 animate-spin" aria-label="Searching" />
              </div>
            ) : items.length === 0 && !error ? (
              <p className="py-16 text-center text-sm text-muted-foreground">
                No photos for “{search.q}” on {PROVIDERS.find((p) => p.value === search.provider)?.label}. Try fewer words or the other source.
              </p>
            ) : (
              <ul aria-label="Web results" className={cn("grid grid-cols-2 gap-4 sm:grid-cols-[repeat(auto-fill,minmax(12rem,1fr))]", loading && "opacity-60")}>
                {items.map((w) => {
                  const st = imports[w.url];
                  return (
                    <li key={w.url} className="flex min-w-0 flex-col gap-2">
                      <div className="aspect-[4/5] overflow-hidden rounded-lg bg-background ring-1 ring-border/60">
                        <PhotoImage src={w.thumbnailUrl} alt={w.title} className="size-full object-cover" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium" title={w.title}>
                          {w.title}
                        </p>
                        <p className="truncate text-xs text-muted-foreground" title={`${w.license} · ${w.attribution}`}>
                          {w.license} · {w.attribution}
                          {w.width && w.height ? ` · ${w.width}×${w.height}` : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        {st?.status === "done" ? (
                          <Button size="sm" variant="ghost" className="flex-1" onClick={() => onOpenPhoto(st.photo.id)}>
                            <Check className="size-3.5 text-success" aria-hidden />
                            {st.duplicate ? "Already in library" : "Imported"}
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            className="flex-1"
                            disabled={st?.status === "importing"}
                            aria-busy={st?.status === "importing"}
                            onClick={() => void importOne(w)}
                          >
                            {st?.status === "importing" ? (
                              <Loader2 className="size-3.5 animate-spin" aria-hidden />
                            ) : (
                              <Download className="size-3.5" aria-hidden />
                            )}
                            Import
                          </Button>
                        )}
                        <Button asChild size="sm" variant="ghost" className="w-8 px-0">
                          <a href={w.sourcePage} target="_blank" rel="noreferrer" aria-label={`Open source page for ${w.title}`}>
                            <ExternalLink className="size-3.5" aria-hidden />
                          </a>
                        </Button>
                      </div>
                      {st?.status === "error" && <p className="text-xs text-destructive">{st.message}</p>}
                    </li>
                  );
                })}
              </ul>
            )}
            {hasMore && items.length > 0 && (
              <div className="flex justify-center py-6">
                <Button variant="secondary" onClick={() => void loadMore()} disabled={loading}>
                  {loading && <Loader2 className="size-4 animate-spin" aria-hidden />}
                  More results
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
    </dialog>
  );
}

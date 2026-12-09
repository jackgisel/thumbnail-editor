import { useCallback, useEffect, useRef, useState } from "react";
import { Film, Globe, ImageDown, ImagePlus, Loader2, RefreshCw, Scissors, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PhotoCard } from "@/components/photos/PhotoCard";
import { PhotoDetail } from "@/components/photos/PhotoDetail";
import { VideoFramePicker } from "@/components/photos/VideoFramePicker";
import { WebPhotoSearch } from "@/components/photos/WebPhotoSearch";
import { usePhotoList, type PhotoFilters } from "@/components/photos/usePhotoList";
import { usePhotoUploads, type PhotoUpload } from "@/components/photos/usePhotoUploads";
import { api, type Photo, type TagCount } from "@/lib/api";
import { useDebouncedValue, useDocumentTitle } from "@/lib/hooks";
import { dragHasFiles, filesFromDataTransfer } from "@/lib/image";
import { navigate, useLocation, useSearchParams } from "@/lib/router";
import { cn } from "@/lib/utils";

const TAG_PREVIEW = 10;

/** Whole-window drop target and paste handler, active only on this page. */
function useDropAndPaste(addFiles: (files: File[]) => void) {
  const [over, setOver] = useState(false);
  const depth = useRef(0);
  useEffect(() => {
    const onEnter = (e: DragEvent) => {
      if (!dragHasFiles(e)) return;
      e.preventDefault();
      depth.current++;
      setOver(true);
    };
    const onOver = (e: DragEvent) => dragHasFiles(e) && e.preventDefault();
    const onLeave = (e: DragEvent) => {
      if (!dragHasFiles(e)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setOver(false);
    };
    const onDrop = (e: DragEvent) => {
      if (!dragHasFiles(e) || !e.dataTransfer) return;
      e.preventDefault();
      depth.current = 0;
      setOver(false);
      void filesFromDataTransfer(e.dataTransfer).then(addFiles);
    };
    const onPaste = (e: ClipboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest("input, textarea, [contenteditable=true]")) return;
      const files = Array.from(e.clipboardData?.files ?? []);
      if (!files.length) return;
      e.preventDefault();
      addFiles(files);
    };
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragover", onOver);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", onDrop);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", onDrop);
      window.removeEventListener("paste", onPaste);
    };
  }, [addFiles]);
  return over;
}

function UploadStrip({ items, skipped, onRetry, onClear }: { items: PhotoUpload[]; skipped: number; onRetry: (id: string) => void; onClear: () => void }) {
  if (!items.length && !skipped) return null;
  const busy = items.some((i) => i.status === "queued" || i.status === "uploading");
  const done = items.filter((i) => i.status === "done").length;
  const dup = items.filter((i) => i.status === "duplicate").length;
  return (
    <section aria-label="Uploads" className="mt-6 rounded-lg border border-border bg-card/60 p-3">
      <div className="flex items-center gap-3 text-sm">
        <p role="status" aria-live="polite" className="flex-1 text-muted-foreground">
          {busy ? `Uploading ${items.filter((i) => i.status !== "done" && i.status !== "duplicate" && i.status !== "failed").length}…` : `${done} added`}
          {dup ? `, ${dup} already in the library` : ""}
          {skipped ? `, ${skipped} skipped (not images)` : ""}
        </p>
        {!busy && (
          <Button size="sm" variant="ghost" onClick={onClear}>
            Dismiss
          </Button>
        )}
      </div>
      <ul className="mt-2 flex flex-wrap gap-2">
        {items.map((u) => (
          <li key={u.id} className="relative size-16 shrink-0 overflow-hidden rounded-md ring-1 ring-border">
            <img src={u.localUrl} alt={u.name} className={cn("size-full object-cover", u.status !== "done" && u.status !== "duplicate" && "opacity-50")} />
            {u.status === "uploading" && (
              <div className="absolute inset-x-0 bottom-0 h-1 bg-background">
                <div className="h-full origin-left bg-primary" style={{ transform: `scaleX(${u.progress})` }} />
              </div>
            )}
            {u.status === "failed" && (
              <Button size="icon" variant="ghost" className="absolute inset-0 size-full rounded-none bg-destructive/30" onClick={() => onRetry(u.id)} aria-label={`Retry ${u.name}: ${u.error}`} title={u.error}>
                <RefreshCw className="size-4" aria-hidden />
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function EmptyLibrary({ onPick, onWeb, onVideo }: { onPick: () => void; onWeb: () => void; onVideo: () => void }) {
  return (
    <div className="mt-6 rounded-2xl border border-dashed border-border bg-card/60 px-6 py-12 text-center">
      <h2 className="text-lg font-semibold">No photos yet</h2>
      <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">
        Add photos of the people and things your thumbnails need. Each one is tagged, its faces are found, and you can cut it out of its background.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Button onClick={onPick}>
          <ImagePlus className="size-4" aria-hidden />
          Add photos
        </Button>
        <Button variant="outline" onClick={onWeb}>
          <Globe className="size-4" aria-hidden />
          Find on the web
        </Button>
        <Button variant="outline" onClick={onVideo}>
          <Film className="size-4" aria-hidden />
          From a video
        </Button>
      </div>
      <p className="mt-4 text-xs text-muted-foreground">You can also drop files anywhere on this page or paste with ⌘V.</p>
    </div>
  );
}

export function PhotosPage({ detailId }: { detailId?: string }) {
  useDocumentTitle("Photos");
  const [params, setParams] = useSearchParams();
  const { search: searchParams } = useLocation();
  const filters: PhotoFilters = {
    q: params.get("q") ?? "",
    tag: params.get("tag") ?? "",
    favorite: params.get("favorite") === "1",
    cutout: params.get("cutout") === "1",
  };
  const hasFilters = !!(filters.q || filters.tag || filters.favorite || filters.cutout);

  const [text, setText] = useState(filters.q);
  const debounced = useDebouncedValue(text, 250);
  const lastPushed = useRef(filters.q);
  useEffect(() => {
    if (debounced.trim() === lastPushed.current) return;
    lastPushed.current = debounced.trim();
    setParams({ q: debounced.trim() || null });
  }, [debounced, setParams]);
  useEffect(() => {
    if (filters.q !== lastPushed.current) {
      lastPushed.current = filters.q;
      setText(filters.q);
    }
  }, [filters.q]);

  const list = usePhotoList(filters);
  const { upsert, remove } = list;
  const [tags, setTags] = useState<TagCount[]>([]);
  const [showAllTags, setShowAllTags] = useState(false);
  const refreshTags = useCallback(() => {
    api.photos.tags().then((t) => setTags(t.slice(0, 30))).catch(() => {});
  }, []);
  useEffect(refreshTags, [refreshTags, list.total]);

  const onNew = useCallback((p: Photo) => upsert(p, true), [upsert]);
  const uploads = usePhotoUploads(onNew);
  const dropping = useDropAndPaste(uploads.addFiles);
  const fileRef = useRef<HTMLInputElement>(null);
  const [webOpen, setWebOpen] = useState(false);
  const [videoOpen, setVideoOpen] = useState(false);

  const toggleFavorite = useCallback(
    (p: Photo) => {
      upsert({ ...p, favorite: !p.favorite });
      api.photos.patch(p.id, { favorite: !p.favorite }).then(upsert).catch(() => upsert(p));
    },
    [upsert],
  );

  // Infinite scroll.
  const scroller = useRef<HTMLDivElement>(null);
  const sentinel = useRef<HTMLDivElement>(null);
  const loadMoreRef = useRef(list.loadMore);
  loadMoreRef.current = list.loadMore;
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && void loadMoreRef.current(), {
      root: scroller.current,
      rootMargin: "800px 0px",
    });
    io.observe(el);
    return () => io.disconnect();
  }, [list.hasMore, list.items.length]);

  const qs = searchParams.toString();
  const suffix = qs ? `?${qs}` : "";
  const hrefFor = useCallback((id: string) => `/photos/${encodeURIComponent(id)}${suffix}`, [suffix]);
  const detailIndex = detailId ? list.items.findIndex((i) => i.id === detailId) : -1;
  const prevHref = detailIndex > 0 ? hrefFor(list.items[detailIndex - 1].id) : null;
  const nextHref = detailIndex >= 0 && detailIndex < list.items.length - 1 ? hrefFor(list.items[detailIndex + 1].id) : null;

  const clearFilters = () => {
    setText("");
    lastPushed.current = "";
    setParams({ q: null, tag: null, favorite: null, cutout: null });
  };
  const visibleTags = showAllTags ? tags : [...tags.slice(0, TAG_PREVIEW), ...tags.slice(TAG_PREVIEW).filter((t) => t.tag === filters.tag)];
  const libraryEmpty = !hasFilters && !list.loading && list.total === 0 && list.items.length === 0;

  return (
    <div ref={scroller} className="touch-targets h-full overflow-y-auto [scrollbar-color:var(--color-border)_transparent] [scrollbar-gutter:stable] [scrollbar-width:thin]">
      {dropping && (
        <div aria-hidden className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-background/70 p-6 backdrop-blur-sm">
          <div className="flex w-full max-w-lg flex-col items-center gap-3 rounded-2xl border-2 border-primary bg-card/90 px-8 py-12 text-center">
            <ImageDown className="size-10 text-primary" />
            <p className="text-lg font-semibold">Drop to add to photos</p>
          </div>
        </div>
      )}
      <Input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          uploads.addFiles(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />
      <div className="mx-auto max-w-[110rem] px-4 pb-24 pt-6 sm:px-6">
        <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
          <h1 className="min-w-0 flex-1 basis-full text-2xl font-semibold tracking-tight sm:basis-auto">Photos</h1>
          {!libraryEmpty && (
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => fileRef.current?.click()} title="You can also drop files anywhere or paste with ⌘V">
                <ImagePlus className="size-4" aria-hidden />
                Add photos
              </Button>
              <Button variant="outline" onClick={() => setWebOpen(true)}>
                <Globe className="size-4" aria-hidden />
                Find on the web
              </Button>
              <Button variant="outline" onClick={() => setVideoOpen(true)}>
                <Film className="size-4" aria-hidden />
                From a video
              </Button>
            </div>
          )}
        </div>

        <UploadStrip items={uploads.items} skipped={uploads.skipped} onRetry={uploads.retry} onClear={uploads.clearFinished} />

        {libraryEmpty ? (
          <EmptyLibrary onPick={() => fileRef.current?.click()} onWeb={() => setWebOpen(true)} onVideo={() => setVideoOpen(true)} />
        ) : (
          <>
            <div className="mt-6 flex flex-col gap-3 lg:flex-row lg:items-center">
              <div className="relative w-full lg:max-w-md">
                <label htmlFor="photo-search" className="sr-only">
                  Search photos
                </label>
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input
                  id="photo-search"
                  type="search"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape" && text) {
                      e.preventDefault();
                      setText("");
                    }
                  }}
                  placeholder="Search people, expressions, objects…"
                  className="px-10 shadow-none [&::-webkit-search-cancel-button]:appearance-none"
                />
                {text && (
                  <Button variant="ghost" size="icon" onClick={() => setText("")} aria-label="Clear search" className="absolute right-0.5 top-1/2 size-8 -translate-y-1/2">
                    <X className="size-4" aria-hidden />
                  </Button>
                )}
              </div>
              <Button
                variant="outline"
                aria-pressed={filters.cutout}
                onClick={() => setParams({ cutout: filters.cutout ? null : "1" })}
                className={cn("self-start lg:self-auto", filters.cutout && "border-success/40 bg-success/10 text-success hover:bg-success/15")}
              >
                <Scissors className="size-4" aria-hidden />
                Has cutout
              </Button>
            </div>

            {tags.length > 0 && (
              <ul aria-label="Filter by tag" id="photo-tag-list" className="mt-3 flex flex-wrap items-center gap-1.5">
                {visibleTags.map((t) => {
                  const active = filters.tag === t.tag;
                  return (
                    <li key={t.tag}>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-pressed={active}
                        onClick={() => setParams({ tag: active ? null : t.tag })}
                        className={cn(
                          "rounded-full px-3",
                          active ? "bg-primary text-primary-foreground hover:bg-primary" : "bg-panel-edge/80 text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {t.tag}
                        <span className={cn("tabular-nums", active ? "text-primary-foreground/70" : "text-muted-foreground/70")}>{t.count}</span>
                        {active && <X className="size-3" aria-hidden />}
                      </Button>
                    </li>
                  );
                })}
                {tags.length > TAG_PREVIEW && (
                  <li>
                    <Button size="sm" variant="ghost" aria-expanded={showAllTags} aria-controls="photo-tag-list" onClick={() => setShowAllTags((v) => !v)} className="rounded-full text-primary">
                      {showAllTags ? "Fewer tags" : `${tags.length - TAG_PREVIEW} more tags`}
                    </Button>
                  </li>
                )}
              </ul>
            )}

            <div className="mt-6 flex min-h-6 items-center gap-3 text-sm text-muted-foreground">
              <p role="status" aria-live="polite" className="tabular-nums">
                {list.total === null ? "" : `${list.total.toLocaleString()} ${hasFilters ? (list.total === 1 ? "match" : "matches") : list.total === 1 ? "photo" : "photos"}`}
              </p>
              {hasFilters && (
                <Button size="sm" variant="ghost" onClick={clearFilters} className="text-primary">
                  Clear filters
                </Button>
              )}
              {list.loading && list.items.length > 0 && <Loader2 className="size-4 animate-spin" aria-label="Updating results" />}
            </div>

            <div className="mt-3">
              {list.error && list.items.length === 0 ? (
                <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-6">
                  <p className="font-medium text-destructive">We couldn't load your photos.</p>
                  <p className="mt-1 text-sm text-destructive/80">{list.error}</p>
                  <Button className="mt-4" variant="secondary" onClick={list.reload}>
                    <RefreshCw className="size-4" aria-hidden />
                    Try again
                  </Button>
                </div>
              ) : list.loading && list.items.length === 0 ? (
                <div className="flex justify-center py-16 text-muted-foreground">
                  <Loader2 className="size-5 animate-spin" aria-label="Loading photos" />
                </div>
              ) : list.items.length === 0 ? (
                <div className="rounded-xl border border-border bg-card/60 px-6 py-12 text-center">
                  <p className="font-medium">Nothing matches these filters</p>
                  <p className="mt-1 text-sm text-muted-foreground">Try fewer words, another tag, or find new photos on the web.</p>
                  <div className="mt-4 flex justify-center gap-2">
                    <Button variant="secondary" onClick={clearFilters}>
                      Clear filters
                    </Button>
                    <Button variant="outline" onClick={() => setWebOpen(true)}>
                      <Globe className="size-4" aria-hidden />
                      Find on the web
                    </Button>
                  </div>
                </div>
              ) : (
                <ul
                  aria-label="Photos"
                  className={cn(
                    "grid grid-cols-2 gap-x-3 gap-y-5 transition-opacity sm:grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] sm:gap-x-4 sm:gap-y-6",
                    list.loading && "opacity-60",
                  )}
                >
                  {list.items.map((p) => (
                    <PhotoCard key={p.id} photo={p} href={hrefFor(p.id)} onToggleFavorite={toggleFavorite} />
                  ))}
                </ul>
              )}
              <div ref={sentinel} aria-hidden className="h-px" />
              {list.loadingMore && (
                <div className="flex justify-center py-6 text-muted-foreground">
                  <Loader2 className="size-5 animate-spin" aria-label="Loading more" />
                </div>
              )}
            </div>
          </>
        )}
      </div>

      <WebPhotoSearch
        open={webOpen}
        onClose={() => setWebOpen(false)}
        initialQuery={filters.q}
        onImported={onNew}
        onOpenPhoto={(id) => {
          setWebOpen(false);
          navigate(hrefFor(id));
        }}
      />

      <VideoFramePicker open={videoOpen} onClose={() => setVideoOpen(false)} onImported={onNew} />

      {detailId && (
        <PhotoDetail
          id={detailId}
          initial={list.items[detailIndex]}
          prevHref={prevHref}
          nextHref={nextHref}
          onClose={() => navigate(`/photos${suffix}`)}
          onNavigate={(href) => navigate(href || `/photos${suffix}`, { replace: true })}
          onChange={(p) => {
            upsert(p);
            refreshTags();
          }}
          onRemoved={remove}
        />
      )}
    </div>
  );
}

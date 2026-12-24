import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, FolderUp, Heart, ImagePlus, Loader2, RefreshCw, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLibrary } from "@/components/app/AppState";
import { IngestTargets } from "@/components/library/IngestTargets";
import { ThumbnailCard } from "@/components/library/ThumbnailCard";
import { ThumbnailDetail } from "@/components/library/ThumbnailDetail";
import { useUploads } from "@/components/library/UploadQueue";
import { useThumbnailList, type LibraryFilters } from "@/components/library/useThumbnailList";
import { api, type AnalysisStatus, type TagCount, type Thumbnail } from "@/lib/api";
import { useDebouncedValue, useDocumentTitle, useMediaQuery } from "@/lib/hooks";
import { navigate, useLocation, useSearchParams } from "@/lib/router";
import { cn } from "@/lib/utils";

const TAG_PREVIEW_DESKTOP = 8;
const TAG_PREVIEW_PHONE = 4;

const STATUS_OPTIONS: { value: AnalysisStatus | ""; label: string }[] = [
  { value: "", label: "Any status" },
  { value: "ready", label: "Analyzed" },
  { value: "analyzing", label: "Analyzing" },
  { value: "pending", label: "Queued" },
  { value: "failed", label: "Failed" },
];

function FilePickers() {
  const { addFiles } = useUploads();
  const filesRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  const onPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    addFiles(Array.from(e.target.files ?? []));
    e.target.value = "";
  };
  return (
    <>
      <input ref={filesRef} type="file" accept="image/*" multiple hidden onChange={onPick} />
      <input
        ref={folderRef}
        type="file"
        multiple
        hidden
        onChange={onPick}
        {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
      />
      <Button onClick={() => filesRef.current?.click()} title="You can also drop files anywhere or paste with ⌘V">
        <ImagePlus className="h-4 w-4" aria-hidden />
        Add screenshots
      </Button>
      <Button variant="ghost" className="max-sm:hidden" onClick={() => folderRef.current?.click()}>
        <FolderUp className="h-4 w-4" aria-hidden />
        Add folder
      </Button>
    </>
  );
}

function FirstUseEmpty() {
  return (
    <div className="flex min-h-[calc(100dvh-9rem)] items-center justify-center py-8">
    <div className="w-full max-w-2xl rounded-2xl border border-dashed border-slate-700 bg-[color:var(--color-panel)]/60 px-6 py-8 text-center sm:px-8">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-sky-500/15 text-sky-300">
        <ImagePlus className="h-6 w-6" aria-hidden />
      </div>
      <h2 className="mt-4 text-lg font-semibold text-slate-50">Your library is empty</h2>
      <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-400">
        Add thumbnails you like. Each gets an AI breakdown you can remix in the editor.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <FilePickers />
      </div>
      <dl className="mx-auto mt-8 max-w-md space-y-3 text-left text-sm">
        <div>
          <dt className="font-medium text-slate-100">Drag and drop</dt>
          <dd className="text-slate-400">Files or folders, anywhere on this page.</dd>
        </div>
        <div>
          <dt className="font-medium text-slate-100">Paste</dt>
          <dd className="text-slate-400">
            Press ⌘V with a screenshot copied.
          </dd>
        </div>
        <div>
          <dt className="font-medium text-slate-100">Import a folder from a terminal</dt>
          <dd>
            <code className="mt-1 block overflow-x-auto rounded-md bg-slate-950 px-3 py-2 font-mono text-sm text-sky-200 ring-1 ring-slate-800">
              pnpm ingest ~/path/to/screenshots
            </code>
          </dd>
        </div>
      </dl>
    </div>
    </div>
  );
}

function GridSkeleton({ count = 12 }: { count?: number }) {
  return (
    <ul aria-hidden className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] sm:gap-x-4 sm:gap-y-6">
      {Array.from({ length: count }, (_, i) => (
        <li key={i}>
          <div className="aspect-video animate-pulse rounded-lg bg-slate-900 motion-reduce:animate-none" />
          <div className="mt-2 h-4 w-3/4 animate-pulse rounded bg-slate-900 motion-reduce:animate-none" />
          <div className="mt-1.5 h-3 w-1/2 animate-pulse rounded bg-slate-900 motion-reduce:animate-none" />
        </li>
      ))}
    </ul>
  );
}

export function LibraryPage({ detailId }: { detailId?: string }) {
  useDocumentTitle("Library");
  const [params, setParams] = useSearchParams();
  const { search: searchParams } = useLocation();
  const { stats, refreshStats } = useLibrary();

  const filters: LibraryFilters = {
    q: params.get("q") ?? "",
    tag: params.get("tag") ?? "",
    status: (params.get("status") as AnalysisStatus | null) ?? "",
    favorite: params.get("favorite") === "1",
  };
  const hasFilters = !!(filters.q || filters.tag || filters.status || filters.favorite);

  // Search box: local text, debounced into the URL.
  const [text, setText] = useState(filters.q);
  const debounced = useDebouncedValue(text, 250);
  const lastPushed = useRef(filters.q);
  useEffect(() => {
    if (debounced.trim() === lastPushed.current) return;
    lastPushed.current = debounced.trim();
    setParams({ q: debounced.trim() || null });
  }, [debounced, setParams]);
  useEffect(() => {
    // URL changed elsewhere (clear filters, back button).
    if (filters.q !== lastPushed.current) {
      lastPushed.current = filters.q;
      setText(filters.q);
    }
  }, [filters.q]);

  const list = useThumbnailList(filters);
  const [tags, setTags] = useState<TagCount[]>([]);
  const [showAllTags, setShowAllTags] = useState(false);
  const phone = useMediaQuery("(max-width: 639px)");
  const TAG_PREVIEW = phone ? TAG_PREVIEW_PHONE : TAG_PREVIEW_DESKTOP;
  // Keep the active tag visible even when it's outside the preview.
  const visibleTags = showAllTags
    ? tags
    : [
        ...tags.slice(0, TAG_PREVIEW),
        ...tags.slice(TAG_PREVIEW).filter((t) => t.tag === filters.tag),
      ];
  useEffect(() => {
    api.tags().then((t) => setTags(t.slice(0, 20))).catch(() => {});
  }, [stats?.total]);

  const { upsert } = list;
  const toggleFavorite = useCallback(
    (t: Thumbnail) => {
      const optimistic = { ...t, favorite: !t.favorite };
      upsert(optimistic);
      api.thumbnails
        .patch(t.id, { favorite: optimistic.favorite })
        .then((next) => {
          upsert(next);
          refreshStats();
        })
        .catch(() => upsert(t));
    },
    [upsert, refreshStats],
  );

  // Infinite scroll (observed against the page's own scroll container).
  const scroller = useRef<HTMLDivElement>(null);
  const sentinel = useRef<HTMLDivElement>(null);
  const loadMoreRef = useRef(list.loadMore);
  loadMoreRef.current = list.loadMore;
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) void loadMoreRef.current();
      },
      { root: scroller.current, rootMargin: "800px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [list.hasMore, list.items.length]);

  // "/" focuses search.
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey) return;
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, [contenteditable=true], dialog")) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const qs = searchParams.toString();
  const suffix = qs ? `?${qs}` : "";
  const hrefFor = useCallback((id: string) => `/library/${encodeURIComponent(id)}${suffix}`, [suffix]);

  const detailIndex = detailId ? list.items.findIndex((i) => i.id === detailId) : -1;
  const prevHref = detailIndex > 0 ? hrefFor(list.items[detailIndex - 1].id) : null;
  const nextHref =
    detailIndex >= 0 && detailIndex < list.items.length - 1 ? hrefFor(list.items[detailIndex + 1].id) : null;
  // Pull in the next page when the detail view reaches the end of what's loaded.
  const listError = list.error;
  useEffect(() => {
    if (listError) return;
    if (detailIndex >= 0 && detailIndex >= list.items.length - 3 && list.hasMore) void loadMoreRef.current();
  }, [detailIndex, list.items.length, list.hasMore, listError]);

  const [retryingFailed, setRetryingFailed] = useState(false);
  const failedCount = stats?.byStatus?.failed ?? 0;
  const libraryEmpty = stats?.total === 0 && !hasFilters && !list.loading && list.items.length === 0;

  const activeFilterLabel = useMemo(() => {
    const parts: string[] = [];
    if (filters.q) parts.push(`“${filters.q}”`);
    if (filters.tag) parts.push(`tag “${filters.tag}”`);
    if (filters.status) parts.push(STATUS_OPTIONS.find((s) => s.value === filters.status)?.label.toLowerCase() ?? "");
    if (filters.favorite) parts.push("favorites");
    return parts.join(", ");
  }, [filters.q, filters.tag, filters.status, filters.favorite]);

  const countText =
    list.total === null
      ? ""
      : hasFilters
        ? `${list.total.toLocaleString()} match${list.total === 1 ? "" : "es"}`
        : `${list.total.toLocaleString()} thumbnail${list.total === 1 ? "" : "s"}`;

  return (
    <div ref={scroller} className="touch-targets h-full overflow-y-auto [scrollbar-gutter:stable]">
      <IngestTargets />
      <div className="mx-auto max-w-[110rem] px-4 pb-24 pt-6 sm:px-6">
        <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
          <div className="min-w-0 flex-1 basis-full sm:basis-auto">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-50">Library</h1>
          </div>
          {!libraryEmpty && (
            <div className="flex flex-wrap gap-2">
              <FilePickers />
            </div>
          )}
        </div>

        {libraryEmpty ? (
          <FirstUseEmpty />
        ) : (
          <>
            <div className="mt-6 flex flex-col gap-3 lg:flex-row lg:items-center">
              <div className="relative w-full lg:max-w-md">
                <label htmlFor="library-search" className="sr-only">
                  Search library
                </label>
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
                  aria-hidden
                />
                <Input
                  ref={searchRef}
                  id="library-search"
                  type="search"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape" && text) {
                      e.preventDefault();
                      setText("");
                    }
                  }}
                  placeholder="Search text, descriptions, channels…"
                  className="px-10 shadow-none [&::-webkit-search-cancel-button]:appearance-none"
                />
                {text && (
                  <button
                    type="button"
                    onClick={() => {
                      setText("");
                      searchRef.current?.focus();
                    }}
                    aria-label="Clear search"
                    className="absolute right-1 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded text-slate-400 hover:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60"
                  >
                    <X className="h-4 w-4" aria-hidden />
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  aria-pressed={filters.favorite}
                  onClick={() => setParams({ favorite: filters.favorite ? null : "1" })}
                  className={cn(filters.favorite && "border-rose-400/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/20")}
                >
                  <Heart className={cn("h-4 w-4", filters.favorite && "fill-current")} aria-hidden />
                  Favorites
                </Button>
                <label htmlFor="status-filter" className="sr-only">
                  Analysis status
                </label>
                <select
                  id="status-filter"
                  value={filters.status}
                  onChange={(e) => setParams({ status: e.target.value || null })}
                  className="h-9 rounded-md border border-slate-700 bg-slate-950 px-3 text-sm text-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/50"
                >
                  {STATUS_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
              {failedCount > 0 && (
                <div className="flex items-center gap-2 text-sm text-amber-200 lg:ml-auto">
                  <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
                  <span className="tabular-nums">{failedCount} couldn’t be analyzed</span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={retryingFailed}
                    onClick={async () => {
                      setRetryingFailed(true);
                      try {
                        await api.thumbnails.analyzePending();
                        refreshStats();
                        list.reload();
                      } finally {
                        setRetryingFailed(false);
                      }
                    }}
                  >
                    <RefreshCw className={cn("h-3.5 w-3.5", retryingFailed && "animate-spin")} aria-hidden />
                    Retry all
                  </Button>
                </div>
              )}
            </div>

            {tags.length > 0 && (
              <ul aria-label="Filter by tag" id="tag-list" className="mt-3 flex flex-wrap items-center gap-1.5">
                  {visibleTags.map((t) => {
                    const active = filters.tag === t.tag;
                    return (
                      <li key={t.tag}>
                        <button
                          type="button"
                          aria-pressed={active}
                          onClick={() => setParams({ tag: active ? null : t.tag })}
                          className={cn(
                            "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60",
                            active
                              ? "bg-sky-500 text-slate-950"
                              : "bg-slate-800/80 text-slate-300 hover:bg-slate-700 hover:text-slate-100",
                          )}
                        >
                          {t.tag}
                          <span className={cn("tabular-nums", active ? "text-slate-900/70" : "text-slate-500")}>
                            {t.count}
                          </span>
                          {active && <X className="h-3 w-3" aria-hidden />}
                        </button>
                      </li>
                    );
                  })}
                {tags.length > TAG_PREVIEW && (
                  <li>
                  <button
                    type="button"
                    aria-expanded={showAllTags}
                    aria-controls="tag-list"
                    onClick={() => setShowAllTags((v) => !v)}
                    className="inline-flex h-8 items-center rounded-full px-3 text-xs font-medium text-sky-300 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60"
                  >
                    {showAllTags ? "Fewer tags" : `${tags.length - TAG_PREVIEW} more tags`}
                  </button>
                  </li>
                )}
              </ul>
            )}

            <div className="mt-6 flex min-h-6 items-center gap-3 text-sm text-slate-400">
              <p role="status" aria-live="polite" className="tabular-nums">
                {countText}
              </p>
              {hasFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setText("");
                    lastPushed.current = "";
                    setParams({ q: null, tag: null, status: null, favorite: null });
                  }}
                  className="rounded text-sky-300 underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60"
                >
                  Clear filters
                </button>
              )}
              {list.loading && list.items.length > 0 && (
                <Loader2 className="h-4 w-4 animate-spin text-slate-500" aria-label="Updating results" />
              )}
            </div>

            <div className="mt-3">
              {list.error && list.items.length === 0 ? (
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-6">
                  <p className="font-medium text-rose-100">We couldn't load the library.</p>
                  <p className="mt-1 text-sm text-rose-200/80">{list.error}</p>
                  <Button className="mt-4" variant="secondary" onClick={list.reload}>
                    <RefreshCw className="h-4 w-4" aria-hidden />
                    Try again
                  </Button>
                </div>
              ) : list.loading && list.items.length === 0 ? (
                <GridSkeleton />
              ) : list.items.length === 0 ? (
                <div className="rounded-xl border border-slate-800 bg-[color:var(--color-panel)]/60 px-6 py-12 text-center">
                  <p className="font-medium text-slate-100">
                    {hasFilters ? `Nothing matches ${activeFilterLabel}` : "No thumbnails yet"}
                  </p>
                  <p className="mt-1 text-sm text-slate-400">
                    {hasFilters
                      ? "Try fewer words or another tag."
                      : "Add screenshots to start your library."}
                  </p>
                  {hasFilters && (
                    <Button
                      className="mt-4"
                      variant="secondary"
                      onClick={() => {
                        setText("");
                        lastPushed.current = "";
                        setParams({ q: null, tag: null, status: null, favorite: null });
                      }}
                    >
                      Clear filters
                    </Button>
                  )}
                </div>
              ) : (
                <ul
                  aria-label="Thumbnails"
                  className={cn(
                    "grid grid-cols-2 gap-x-3 gap-y-5 transition-opacity sm:grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] sm:gap-x-4 sm:gap-y-6",
                    list.loading && "opacity-60",
                  )}
                >
                  {list.items.map((t) => (
                    <ThumbnailCard
                      key={t.id}
                      thumbnail={t}
                      href={hrefFor(t.id)}
                      onToggleFavorite={toggleFavorite}
                    />
                  ))}
                </ul>
              )}
              <div ref={sentinel} aria-hidden className="h-px" />
              {list.loadingMore && (
                <div className="flex justify-center py-6 text-slate-500">
                  <Loader2 className="h-5 w-5 animate-spin" aria-label="Loading more" />
                </div>
              )}
              {list.error && list.items.length > 0 && (
                <div className="flex items-center justify-center gap-3 py-6 text-sm text-rose-200">
                  Couldn't load more. {list.error}
                  <Button size="sm" variant="secondary" onClick={() => void list.loadMore()}>
                    Try again
                  </Button>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {detailId && (
        <ThumbnailDetail
          key="detail"
          id={detailId}
          initial={list.items[detailIndex]}
          prevHref={prevHref}
          nextHref={nextHref}
          onClose={() => navigate(`/library${suffix}`)}
          onNavigate={(href) => navigate(href || `/library${suffix}`, { replace: true })}
        />
      )}
    </div>
  );
}

import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorMessage, type AnalysisStatus, type Thumbnail } from "@/lib/api";
import { useLibraryEvents } from "@/components/app/AppState";

export type LibraryFilters = {
  q: string;
  tag: string;
  status: AnalysisStatus | "";
  favorite: boolean;
};

const PAGE = 48;
const POLL_MS = 4000;

export function isProcessing(t: Thumbnail) {
  return t.status === "pending" || t.status === "analyzing";
}

function matchesFilters(t: Thumbnail, f: LibraryFilters) {
  if (f.favorite && !t.favorite) return false;
  if (f.status && t.status !== f.status) return false;
  if (f.tag && !t.tags.includes(f.tag)) return false;
  if (f.q) {
    const hay = `${t.filename} ${t.videoTitle ?? ""} ${t.channel ?? ""} ${t.description} ${t.ocrText} ${t.tags.join(" ")} ${t.notes}`.toLowerCase();
    if (!f.q.toLowerCase().split(/\s+/).every((w) => hay.includes(w))) return false;
  }
  return true;
}

export function useThumbnailList(filters: LibraryFilters) {
  const [items, setItems] = useState<Thumbnail[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const filtersRef = useRef(filters);
  filtersRef.current = filters;
  const key = JSON.stringify(filters);

  // First page whenever filters change. Prior results stay on screen until the
  // new page arrives.
  useEffect(() => {
    const ac = new AbortController();
    setLoading(true);
    setError(null);
    api.thumbnails
      .list({ ...filters, limit: PAGE }, ac.signal)
      .then((res) => {
        setItems(res.items);
        setTotal(res.total);
        setCursor(res.nextCursor);
      })
      .catch((err) => {
        if (ac.signal.aborted) return;
        setError(errorMessage(err));
      })
      .finally(() => {
        if (!ac.signal.aborted) setLoading(false);
      });
    return () => ac.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, reloadKey]);

  const loadMore = useCallback(async () => {
    if (!cursor || loadingMore || loading) return;
    setLoadingMore(true);
    try {
      const res = await api.thumbnails.list({ ...filtersRef.current, cursor, limit: PAGE });
      setItems((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        return [...prev, ...res.items.filter((i) => !seen.has(i.id))];
      });
      setCursor(res.nextCursor);
      setTotal(res.total);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoadingMore(false);
    }
  }, [cursor, loadingMore, loading]);

  const itemsRef = useRef(items);
  itemsRef.current = items;

  const upsert = useCallback((t: Thumbnail, prependIfNew = false) => {
    const exists = itemsRef.current.some((p) => p.id === t.id);
    if (exists) {
      setItems((prev) => prev.map((p) => (p.id === t.id ? t : p)));
    } else if (prependIfNew && matchesFilters(t, filtersRef.current)) {
      itemsRef.current = [t, ...itemsRef.current];
      setItems((prev) => (prev.some((p) => p.id === t.id) ? prev : [t, ...prev]));
      setTotal((n) => (n === null ? n : n + 1));
    }
  }, []);

  const remove = useCallback((id: string) => {
    if (!itemsRef.current.some((p) => p.id === id)) return;
    itemsRef.current = itemsRef.current.filter((p) => p.id !== id);
    setItems((prev) => prev.filter((p) => p.id !== id));
    setTotal((n) => (n === null ? n : Math.max(0, n - 1)));
  }, []);

  useLibraryEvents((e) => {
    if (e.type === "upserted") upsert(e.thumbnail, true);
    else remove(e.id);
  });

  // Poll items still being analyzed. Visible-first: earliest in list order.
  useEffect(() => {
    const tick = async () => {
      if (document.hidden) return;
      const pending = itemsRef.current.filter(isProcessing).slice(0, 24);
      if (!pending.length) return;
      const results = await Promise.allSettled(pending.map((p) => api.thumbnails.get(p.id)));
      results.forEach((r) => {
        if (r.status === "fulfilled") upsert(r.value);
      });
    };
    const id = window.setInterval(() => void tick(), POLL_MS);
    return () => window.clearInterval(id);
  }, [upsert]);

  return {
    items,
    total,
    loading,
    loadingMore,
    error,
    hasMore: !!cursor,
    loadMore,
    upsert,
    remove,
    reload: () => setReloadKey((k) => k + 1),
  };
}

import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorMessage, type Photo } from "@/lib/api";

export type PhotoFilters = { q: string; tag: string; favorite: boolean; cutout: boolean };

const PAGE = 48;
const POLL_MS = 4000;

export function isPhotoProcessing(p: Photo) {
  return p.status === "pending" || p.status === "analyzing";
}

/** Paged photo search with optimistic upserts and polling while analysis runs. */
export function usePhotoList(filters: PhotoFilters) {
  const [items, setItems] = useState<Photo[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const filtersRef = useRef(filters);
  filtersRef.current = filters;
  const key = JSON.stringify(filters);
  const query = (f: PhotoFilters, c?: string | null) => ({ q: f.q, tag: f.tag, favorite: f.favorite, hasCutout: f.cutout, cursor: c, limit: PAGE });

  useEffect(() => {
    const ac = new AbortController();
    setLoading(true);
    setError(null);
    api.photos
      .search(query(filtersRef.current), ac.signal)
      .then((res) => {
        setItems(res.items);
        setTotal(res.total);
        setCursor(res.nextCursor);
      })
      .catch((err) => !ac.signal.aborted && setError(errorMessage(err)))
      .finally(() => !ac.signal.aborted && setLoading(false));
    return () => ac.abort();
  }, [key, reloadKey]);

  const loadMore = useCallback(async () => {
    if (!cursor || loadingMore || loading) return;
    setLoadingMore(true);
    try {
      const res = await api.photos.search(query(filtersRef.current, cursor));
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

  /** Replace an item in place, or prepend a new one when no filter is active. */
  const upsert = useCallback((p: Photo, prependIfNew = false) => {
    if (itemsRef.current.some((x) => x.id === p.id)) {
      setItems((prev) => prev.map((x) => (x.id === p.id ? p : x)));
      return;
    }
    const f = filtersRef.current;
    if (prependIfNew && !f.q && !f.tag && !f.favorite && !f.cutout) {
      itemsRef.current = [p, ...itemsRef.current];
      setItems((prev) => (prev.some((x) => x.id === p.id) ? prev : [p, ...prev]));
      setTotal((n) => (n === null ? n : n + 1));
    }
  }, []);

  const remove = useCallback((id: string) => {
    if (!itemsRef.current.some((p) => p.id === id)) return;
    setItems((prev) => prev.filter((p) => p.id !== id));
    setTotal((n) => (n === null ? n : Math.max(0, n - 1)));
  }, []);

  useEffect(() => {
    const id = window.setInterval(async () => {
      if (document.hidden) return;
      const pending = itemsRef.current.filter(isPhotoProcessing).slice(0, 24);
      if (!pending.length) return;
      const results = await Promise.allSettled(pending.map((p) => api.photos.get(p.id)));
      results.forEach((r) => r.status === "fulfilled" && upsert(r.value));
    }, POLL_MS);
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

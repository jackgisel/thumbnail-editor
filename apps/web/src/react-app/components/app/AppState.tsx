import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { api, onUnauthorized, type LibraryStats, type Thumbnail } from "@/lib/api";

/* ------------------------------------------------------------------------ */
/* Auth                                                                      */
/* ------------------------------------------------------------------------ */

export type AuthStatus = "checking" | "authenticated" | "unauthenticated";

type AuthValue = {
  status: AuthStatus;
  login: (token: string) => Promise<void>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("checking");

  useEffect(() => {
    let cancelled = false;
    api.auth
      .me()
      .then((r) => !cancelled && setStatus(r.authenticated ? "authenticated" : "unauthenticated"))
      .catch(() => !cancelled && setStatus("unauthenticated"));
    const off = onUnauthorized(() => setStatus("unauthenticated"));
    return () => {
      cancelled = true;
      off();
    };
  }, []);

  const login = useCallback(async (token: string) => {
    await api.auth.login(token);
    setStatus("authenticated");
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.auth.logout();
    } finally {
      setStatus("unauthenticated");
    }
  }, []);

  const value = useMemo(() => ({ status, login, logout }), [status, login, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth outside AuthProvider");
  return ctx;
}

/* ------------------------------------------------------------------------ */
/* Library events + stats                                                    */
/* ------------------------------------------------------------------------ */

export type LibraryEvent =
  | { type: "upserted"; thumbnail: Thumbnail }
  | { type: "removed"; id: string };

type LibraryValue = {
  stats: LibraryStats | null;
  refreshStats: () => void;
  /** Broadcast a change so the grid / detail stay in sync. */
  publish: (event: LibraryEvent) => void;
  subscribe: (fn: (event: LibraryEvent) => void) => () => void;
};

const LibraryContext = createContext<LibraryValue | null>(null);

export function LibraryProvider({ children }: { children: ReactNode }) {
  const [stats, setStats] = useState<LibraryStats | null>(null);
  const subs = useRef(new Set<(e: LibraryEvent) => void>());
  const statsTimer = useRef<number | undefined>(undefined);

  const refreshStats = useCallback(() => {
    // Coalesce bursts (bulk uploads) into one request.
    window.clearTimeout(statsTimer.current);
    statsTimer.current = window.setTimeout(() => {
      api.stats().then(setStats).catch(() => {});
    }, 300);
  }, []);

  useEffect(() => {
    api.stats().then(setStats).catch(() => {});
    const onFocus = () => refreshStats();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refreshStats]);

  const publish = useCallback(
    (event: LibraryEvent) => {
      subs.current.forEach((fn) => fn(event));
      refreshStats();
    },
    [refreshStats],
  );

  const subscribe = useCallback((fn: (e: LibraryEvent) => void) => {
    subs.current.add(fn);
    return () => {
      subs.current.delete(fn);
    };
  }, []);

  const value = useMemo(
    () => ({ stats, refreshStats, publish, subscribe }),
    [stats, refreshStats, publish, subscribe],
  );
  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>;
}

export function useLibrary() {
  const ctx = useContext(LibraryContext);
  if (!ctx) throw new Error("useLibrary outside LibraryProvider");
  return ctx;
}

export function useLibraryEvents(fn: (event: LibraryEvent) => void) {
  const { subscribe } = useLibrary();
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => subscribe((e) => ref.current(e)), [subscribe]);
}

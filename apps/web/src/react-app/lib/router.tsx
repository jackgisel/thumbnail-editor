import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type AnchorHTMLAttributes,
  type MouseEvent,
  type ReactNode,
} from "react";

/**
 * Tiny history router: pushState + popstate, a <Link>, and pattern matching.
 * Navigation blockers let a page flush work (e.g. autosave) before leaving.
 */

type Listener = () => void;
const listeners = new Set<Listener>();

function emit() {
  listeners.forEach((l) => l());
}

function subscribe(listener: Listener) {
  listeners.add(listener);
  window.addEventListener("popstate", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("popstate", listener);
  };
}

function getSnapshot() {
  return window.location.pathname + window.location.search;
}

type BeforeNavigate = () => void;
const beforeNavigateHooks = new Set<BeforeNavigate>();

/** Run a callback before every in-app navigation (used to flush autosave). */
export function useBeforeNavigate(fn: BeforeNavigate) {
  useEffect(() => {
    beforeNavigateHooks.add(fn);
    return () => {
      beforeNavigateHooks.delete(fn);
    };
  }, [fn]);
}

export function navigate(to: string, opts: { replace?: boolean } = {}) {
  const current = getSnapshot();
  if (to === current) return;
  beforeNavigateHooks.forEach((fn) => fn());
  if (opts.replace) window.history.replaceState(null, "", to);
  else window.history.pushState(null, "", to);
  emit();
}

export type Location = { pathname: string; search: URLSearchParams; href: string };

export function useLocation(): Location {
  const href = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return useMemo(() => {
    const url = new URL(href, window.location.origin);
    return { pathname: url.pathname, search: url.searchParams, href };
  }, [href]);
}

/** Update query params in place (replace), keeping the path. */
export function useSearchParams(): [URLSearchParams, (next: Record<string, string | null>) => void] {
  const { search, pathname } = useLocation();
  const set = useCallback(
    (next: Record<string, string | null>) => {
      const sp = new URLSearchParams(window.location.search);
      for (const [k, v] of Object.entries(next)) {
        if (v === null || v === "") sp.delete(k);
        else sp.set(k, v);
      }
      const s = sp.toString();
      navigate(`${window.location.pathname}${s ? `?${s}` : ""}`, { replace: true });
    },
    [],
  );
  void pathname;
  return [search, set];
}

/** Match "/library/:id" against a pathname. Returns params or null. */
export function matchPath(pattern: string, pathname: string): Record<string, string> | null {
  const p = pattern.split("/").filter(Boolean);
  const s = pathname.split("/").filter(Boolean);
  if (p.length !== s.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < p.length; i++) {
    if (p[i].startsWith(":")) params[p[i].slice(1)] = decodeURIComponent(s[i]);
    else if (p[i] !== s[i]) return null;
  }
  return params;
}

type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  to: string;
  replace?: boolean;
  children?: ReactNode;
};

export function Link({ to, replace, onClick, children, ...rest }: LinkProps) {
  const handle = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (
      e.defaultPrevented ||
      e.button !== 0 ||
      e.metaKey ||
      e.ctrlKey ||
      e.shiftKey ||
      e.altKey ||
      rest.target === "_blank"
    )
      return;
    e.preventDefault();
    navigate(to, { replace });
  };
  return (
    <a href={to} onClick={handle} {...rest}>
      {children}
    </a>
  );
}

const ParamsContext = createContext<Record<string, string>>({});
export const ParamsProvider = ParamsContext.Provider;
export function useParams() {
  return useContext(ParamsContext);
}

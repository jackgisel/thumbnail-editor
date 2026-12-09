import type { ReactNode } from "react";
import { Camera, FolderKanban, Images, LogOut, Sparkles } from "lucide-react";
import { Link, useLocation } from "@/lib/router";
import { cn } from "@/lib/utils";
import { useAuth, useLibrary } from "./AppState";

type NavItem = { to: string; label: string; icon: typeof Images; count?: number };

function NavLink({ item, active, compact }: { item: NavItem; active: boolean; compact?: boolean }) {
  const Icon = item.icon;
  return (
    <Link
      to={item.to}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group grid items-center rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60",
        compact
          ? "h-10 min-w-11 justify-center px-3 sm:grid-cols-[1.25rem_auto_auto] sm:gap-2"
          : "h-9 grid-cols-[1.25rem_1fr_2.5rem] gap-2 px-2",
        active
          ? "bg-slate-800 text-slate-50"
          : "text-slate-400 hover:bg-slate-800/60 hover:text-slate-100",
      )}
    >
      <Icon className={cn("h-4 w-4 justify-self-center", active && "text-sky-300")} aria-hidden />
      <span className={compact ? "sr-only sm:not-sr-only" : undefined}>{item.label}</span>
      {item.count !== undefined ? (
        <span className="justify-self-end font-mono text-[11px] tabular-nums text-slate-500">
          {item.count.toLocaleString()}
        </span>
      ) : (
        <span />
      )}
    </Link>
  );
}

function Logo({ className }: { className?: string }) {
  return (
    <Link
      to="/library"
      className={cn("inline-flex items-center gap-2 rounded-md", className, "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60")}
    >
      <span
        aria-hidden
        className="flex h-6 w-6 items-center justify-center rounded-md bg-gradient-to-br from-sky-400 to-orange-400 font-mono text-[11px] font-bold text-slate-950"
      >
        T
      </span>
      <span className="text-sm font-semibold tracking-tight text-slate-50 max-sm:sr-only">Thumbnails</span>
    </Link>
  );
}

/**
 * App shell: a slim left sidebar on desktop, a top bar on narrow screens.
 * `fullBleed` pages (the editor) get the whole remaining area with no padding.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const { stats } = useLibrary();
  const { logout } = useAuth();

  const items: NavItem[] = [
    { to: "/library", label: "Library", icon: Images, count: stats?.total },
    { to: "/photos", label: "Photos", icon: Camera },
    { to: "/projects", label: "Projects", icon: FolderKanban, count: stats?.projects },
    { to: "/generate", label: "Generate", icon: Sparkles },
  ];
  const isActive = (to: string) => pathname === to || pathname.startsWith(`${to}/`);

  return (
    <div className="flex h-full flex-col md:flex-row">
      <a
        href="#main"
        className="pointer-events-none fixed left-3 top-3 z-50 rounded-md bg-sky-500 px-3 py-2 text-sm font-medium text-slate-950 opacity-0 focus:pointer-events-auto focus:opacity-100"
      >
        Skip to content
      </a>

      {/* Desktop sidebar */}
      <aside className="touch-targets hidden w-56 shrink-0 flex-col border-r border-slate-800/80 bg-[color:var(--color-panel)]/80 px-3 py-4 md:flex">
        <Logo className="h-9 w-full px-2" />
        <nav aria-label="Main" className="mt-6 flex flex-col gap-1">
          {items.map((item) => (
            <NavLink key={item.to} item={item} active={isActive(item.to)} />
          ))}
        </nav>
        <div className="mt-auto">
          <button
            type="button"
            onClick={() => void logout()}
            className="grid h-9 w-full grid-cols-[1.25rem_1fr] items-center gap-2 rounded-md px-2 text-left text-sm font-medium text-slate-400 hover:bg-slate-800/60 hover:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60"
          >
            <LogOut className="h-4 w-4 justify-self-center" aria-hidden />
            Sign out
          </button>
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="touch-targets flex h-14 shrink-0 items-center gap-2 border-b border-slate-800/80 bg-[color:var(--color-panel)]/90 px-4 md:hidden">
        <Logo className="min-w-11 justify-center" />
        <nav aria-label="Main" className="ml-auto flex items-center gap-1">
          {items.map((item) => (
            <NavLink key={item.to} item={{ ...item, count: undefined }} active={isActive(item.to)} compact />
          ))}
          <button
            type="button"
            onClick={() => void logout()}
            aria-label="Sign out"
            className="inline-flex h-10 w-10 items-center justify-center rounded-md text-slate-400 hover:bg-slate-800/60 hover:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60"
          >
            <LogOut className="h-4 w-4" aria-hidden />
          </button>
        </nav>
      </header>

      <main id="main" className="relative min-h-0 min-w-0 flex-1">
        {children}
      </main>
    </div>
  );
}

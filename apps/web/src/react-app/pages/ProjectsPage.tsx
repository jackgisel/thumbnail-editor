import { useCallback, useEffect, useState } from "react";
import { Images, Plus, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/dialog";
import { useLibrary } from "@/components/app/AppState";
import { ProjectCard } from "@/components/projects/ProjectCard";
import { api, errorMessage, type ProjectSummary } from "@/lib/api";
import { useDocumentTitle } from "@/lib/hooks";
import { Link } from "@/lib/router";

export function ProjectsPage() {
  useDocumentTitle("Projects");
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string>("");
  const confirm = useConfirm();
  const { refreshStats } = useLibrary();

  const load = useCallback(() => {
    setError(null);
    api.projects
      .list()
      .then((list) =>
        setProjects([...list].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))),
      )
      .catch((err) => setError(errorMessage(err)));
  }, []);

  useEffect(() => {
    load();
    // Projects can be written by Claude Code via MCP; refresh when the tab regains focus.
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [load]);

  const onDelete = useCallback(
    async (p: ProjectSummary) => {
      const ok = await confirm({
        title: `Delete “${p.name || "Untitled project"}”?`,
        description: "The project and its exported preview are deleted. Library thumbnails it references are kept.",
        confirmLabel: "Delete project",
        destructive: true,
      });
      if (!ok) return;
      const prev = projects;
      setProjects((list) => list?.filter((x) => x.id !== p.id) ?? null);
      try {
        await api.projects.remove(p.id);
        setNotice(`Deleted ${p.name || "Untitled project"}`);
        refreshStats();
      } catch (err) {
        setProjects(prev);
        setNotice(`Couldn't delete: ${errorMessage(err)}`);
      }
    },
    [confirm, projects, refreshStats],
  );

  return (
    <div className="touch-targets h-full overflow-y-auto [scrollbar-gutter:stable]">
      <div className="mx-auto max-w-[110rem] px-4 pb-24 pt-6 sm:px-6">
        <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-50">Projects</h1>
            <p className="mt-1 text-sm text-slate-400 tabular-nums">
              {projects ? `${projects.length} project${projects.length === 1 ? "" : "s"}` : " "}
            </p>
          </div>
          <Button asChild>
            <Link to="/projects/new">
              <Plus className="h-4 w-4" aria-hidden />
              New blank project
            </Link>
          </Button>
        </div>

        <p role="status" aria-live="polite" className="sr-only">
          {notice}
        </p>

        <div className="mt-8">
          {error && !projects ? (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-6">
              <p className="font-medium text-rose-100">We couldn't load your projects.</p>
              <p className="mt-1 text-sm text-rose-200/80">{error}</p>
              <Button className="mt-4" variant="secondary" onClick={load}>
                <RefreshCw className="h-4 w-4" aria-hidden />
                Try again
              </Button>
            </div>
          ) : !projects ? (
            <ul aria-hidden className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] sm:gap-x-4 sm:gap-y-6">
              {Array.from({ length: 8 }, (_, i) => (
                <li key={i}>
                  <div className="aspect-video animate-pulse rounded-lg bg-slate-900 motion-reduce:animate-none" />
                  <div className="mt-2 h-4 w-2/3 animate-pulse rounded bg-slate-900 motion-reduce:animate-none" />
                </li>
              ))}
            </ul>
          ) : projects.length === 0 ? (
            <div className="mx-auto mt-8 max-w-xl rounded-2xl border border-dashed border-slate-700 bg-[color:var(--color-panel)]/60 px-6 py-10 text-center">
              <h2 className="text-lg font-semibold text-slate-50">No projects yet</h2>
              <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-slate-400">
                Open a thumbnail in the library and choose <span className="text-slate-200">Remix in editor</span> to
                recreate it over a see-through reference. Or start from a blank canvas.
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-2">
                <Button asChild>
                  <Link to="/library">
                    <Images className="h-4 w-4" aria-hidden />
                    Browse library
                  </Link>
                </Button>
                <Button asChild variant="ghost">
                  <Link to="/projects/new">
                    <Plus className="h-4 w-4" aria-hidden />
                    New blank project
                  </Link>
                </Button>
              </div>
            </div>
          ) : (
            <ul
              aria-label="Projects"
              className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] sm:gap-x-4 sm:gap-y-6"
            >
              {projects.map((p) => (
                <ProjectCard key={p.id} project={p} onDelete={(x) => void onDelete(x)} />
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

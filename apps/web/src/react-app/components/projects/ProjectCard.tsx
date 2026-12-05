import { memo } from "react";
import { LayoutTemplate, Trash2 } from "lucide-react";
import { api, type ProjectSummary } from "@/lib/api";
import { relativeTime } from "@/lib/format";
import { Link } from "@/lib/router";

type Props = {
  project: ProjectSummary;
  onDelete: (p: ProjectSummary) => void;
};

export const ProjectCard = memo(function ProjectCard({ project: p, onDelete }: Props) {
  const refs = p.referenceIds.slice(0, 3);
  const name = p.name || "Untitled project";
  return (
    <li className="group relative">
      <Link
        to={`/projects/${encodeURIComponent(p.id)}`}
        className="block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950"
      >
        <div className="relative aspect-video overflow-hidden rounded-lg bg-slate-900 ring-1 ring-slate-800 transition group-hover:ring-slate-600">
          {p.previewUrl ? (
            <img
              src={`${p.previewUrl}${p.previewUrl.includes("?") ? "&" : "?"}v=${encodeURIComponent(p.updatedAt)}`}
              alt={`Preview of ${name}`}
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover"
            />
          ) : refs.length ? (
            <div className="relative h-full w-full">
              <img
                src={api.thumbnails.previewUrl(refs[0])}
                alt=""
                loading="lazy"
                decoding="async"
                className="h-full w-full object-cover opacity-40 grayscale-[30%]"
              />
              <span className="absolute bottom-2 left-2 rounded bg-slate-950/80 px-1.5 py-0.5 text-[11px] text-slate-300">
                Not exported yet
              </span>
            </div>
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-slate-600">
              <LayoutTemplate className="h-7 w-7" aria-hidden />
              <span className="text-xs">No preview yet</span>
            </div>
          )}
        </div>
        <div className="mt-2 flex items-center gap-3 pr-10">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-slate-100">{name}</p>
            <p className="text-xs text-slate-500">Edited {relativeTime(p.updatedAt)}</p>
          </div>
          {refs.length > 0 && (
            <div className="flex shrink-0 -space-x-2" aria-label={`${p.referenceIds.length} reference${p.referenceIds.length === 1 ? "" : "s"}`}>
              {refs.map((id) => (
                <img
                  key={id}
                  src={api.thumbnails.previewUrl(id)}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="h-6 w-10 rounded object-cover ring-2 ring-slate-950"
                />
              ))}
            </div>
          )}
        </div>
      </Link>
      <button
        type="button"
        onClick={() => onDelete(p)}
        aria-label={`Delete ${name}`}
        className="absolute bottom-0 right-0 inline-flex h-9 w-9 items-center justify-center rounded-md text-slate-500 opacity-0 transition hover:bg-rose-500/10 hover:text-rose-300 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
      >
        <Trash2 className="h-4 w-4" aria-hidden />
      </button>
    </li>
  );
});

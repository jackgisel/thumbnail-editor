import { memo } from "react";
import { AlertTriangle, Heart, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { Thumbnail } from "@/lib/api";
import { relativeTime, thumbnailLabel } from "@/lib/format";
import { Link } from "@/lib/router";
import { cn } from "@/lib/utils";

export function StatusBadge({ status }: { status: Thumbnail["status"] }) {
  if (status === "ready") return null;
  if (status === "failed")
    return (
      <Badge variant="danger" className="bg-rose-950/90">
        <AlertTriangle className="h-3 w-3" aria-hidden />
        Analysis failed
      </Badge>
    );
  return (
    <Badge variant="solid">
      <Loader2 className="h-3 w-3 animate-spin text-sky-300 motion-reduce:animate-none" aria-hidden />
      {status === "pending" ? "Queued" : "Analyzing"}
    </Badge>
  );
}

type Props = {
  thumbnail: Thumbnail;
  href: string;
  onToggleFavorite: (t: Thumbnail) => void;
};

export const ThumbnailCard = memo(function ThumbnailCard({ thumbnail: t, href, onToggleFavorite }: Props) {
  const label = thumbnailLabel(t);
  return (
    <li className="group relative">
      <Link
        to={href}
        className="block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950"
      >
        <div className="relative aspect-video overflow-hidden rounded-lg bg-slate-900 ring-1 ring-slate-800 transition group-hover:ring-slate-600">
          <img
            src={t.previewUrl}
            alt={t.description || t.ocrText || t.filename}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover"
          />
          <div className="absolute left-2 top-2">
            <StatusBadge status={t.status} />
          </div>
          {t.ocrText && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/95 via-slate-950/80 to-transparent px-3 pb-2 pt-8 opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100">
              <p className="line-clamp-2 font-mono text-[11px] uppercase leading-4 tracking-wide text-slate-100">
                {t.ocrText}
              </p>
            </div>
          )}
        </div>
        <div className="mt-2 min-w-0 pr-1">
          <p className="truncate text-sm font-medium text-slate-100">{label}</p>
          <p className="truncate text-xs text-slate-500">
            {t.channel || t.layout || t.tags.slice(0, 3).join(" · ") || `Added ${relativeTime(t.createdAt)}`}
          </p>
        </div>
      </Link>
      <button
        type="button"
        onClick={() => onToggleFavorite(t)}
        aria-pressed={t.favorite}
        aria-label={t.favorite ? `Unfavorite ${label}` : `Favorite ${label}`}
        className={cn(
          "absolute right-1.5 top-1.5 inline-flex h-9 w-9 items-center justify-center rounded-full bg-slate-950/70 backdrop-blur transition focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400",
          t.favorite
            ? "text-rose-400 opacity-100"
            : "text-slate-200 opacity-0 group-hover:opacity-100 hover:text-rose-300 [@media(hover:none)]:opacity-100",
        )}
      >
        <Heart className={cn("h-4 w-4", t.favorite && "fill-current")} aria-hidden />
      </button>
    </li>
  );
});

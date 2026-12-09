import { memo, useState } from "react";
import { AlertTriangle, Heart, ImageOff, Loader2, Scissors } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { Photo } from "@/lib/api";
import { Link } from "@/lib/router";
import { cn } from "@/lib/utils";

/** Transparent-pixel checkerboard for cutouts, in the app's card and border colours. */
export const CHECKERBOARD: React.CSSProperties = {
  backgroundColor: "var(--color-card)",
  backgroundImage: "conic-gradient(var(--color-border) 25%, var(--color-card) 0 50%, var(--color-border) 0 75%, var(--color-card) 0)",
  backgroundSize: "16px 16px",
};

export function photoLabel(p: Photo): string {
  return p.title || p.description.split(/[.\n]/)[0] || p.filename;
}

export function PhotoStatusBadge({ photo }: { photo: Photo }) {
  if (photo.status === "failed")
    return (
      <Badge variant="danger">
        <AlertTriangle className="size-3" aria-hidden />
        Analysis failed
      </Badge>
    );
  if (photo.status === "pending" || photo.status === "analyzing")
    return (
      <Badge variant="solid">
        <Loader2 className="size-3 animate-spin text-primary motion-reduce:animate-none" aria-hidden />
        {photo.status === "pending" ? "Queued" : "Analyzing"}
      </Badge>
    );
  return null;
}

/** An <img> that shows a quiet placeholder if the file is gone. */
export function PhotoImage({ src, alt, className, style }: { src: string; alt: string; className?: string; style?: React.CSSProperties }) {
  const [failed, setFailed] = useState(false);
  if (failed)
    return (
      <div className={cn("flex items-center justify-center text-muted-foreground", className)} role="img" aria-label={alt}>
        <ImageOff className="size-5" aria-hidden />
      </div>
    );
  return <img src={src} alt={alt} loading="lazy" decoding="async" className={className} style={style} onError={() => setFailed(true)} />;
}

type Props = { photo: Photo; href: string; onToggleFavorite: (p: Photo) => void };

export const PhotoCard = memo(function PhotoCard({ photo: p, href, onToggleFavorite }: Props) {
  const label = photoLabel(p);
  const meta = [p.expression, p.license].filter(Boolean).join(" · ");
  return (
    <li className="group relative">
      <Link
        to={href}
        className="block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        <div
          className="relative aspect-[4/5] overflow-hidden rounded-lg bg-card ring-1 ring-border/60 transition group-hover:ring-border"
          style={p.cutoutUrl ? CHECKERBOARD : undefined}
        >
          <PhotoImage
            src={p.cutoutUrl ?? p.previewUrl}
            alt={p.description || label}
            className={cn("h-full w-full", p.cutoutUrl ? "object-contain" : "object-cover")}
          />
          <div className="absolute left-2 top-2 flex flex-col items-start gap-1">
            <PhotoStatusBadge photo={p} />
            {p.cutoutUrl && (
              <Badge variant="solid">
                <Scissors className="size-3 text-success" aria-hidden />
                Cutout
              </Badge>
            )}
          </div>
        </div>
        <div className="mt-2 min-w-0 pr-1">
          <p className="truncate text-sm font-medium text-foreground">{label}</p>
          <p className="truncate text-xs text-muted-foreground">{meta || (p.source === "web" ? "From the web" : "Uploaded")}</p>
        </div>
      </Link>
      <Button
        variant="ghost"
        size="icon"
        onClick={() => onToggleFavorite(p)}
        aria-pressed={p.favorite}
        aria-label={p.favorite ? `Unfavorite ${label}` : `Favorite ${label}`}
        className={cn(
          "absolute right-1.5 top-1.5 rounded-full bg-background/70 backdrop-blur transition focus-visible:opacity-100",
          p.favorite ? "text-destructive opacity-100" : "text-foreground opacity-0 group-hover:opacity-100 [@media(hover:none)]:opacity-100",
        )}
      >
        <Heart className={cn("size-4", p.favorite && "fill-current")} aria-hidden />
      </Button>
    </li>
  );
});

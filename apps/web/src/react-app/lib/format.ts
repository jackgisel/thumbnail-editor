const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

export function relativeTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const diff = (then - Date.now()) / 1000;
  const abs = Math.abs(diff);
  if (abs < 45) return "just now";
  if (abs < 3600) return rtf.format(Math.round(diff / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), "hour");
  if (abs < 86400 * 7) return rtf.format(Math.round(diff / 86400), "day");
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function thumbnailLabel(t: {
  videoTitle: string | null;
  filename: string;
  description: string;
}): string {
  return t.videoTitle || t.description?.split(/[.\n]/)[0] || t.filename;
}

/** Short name for a project remixed from a thumbnail. */
export function remixName(t: {
  videoTitle: string | null;
  ocrText: string;
  layout: string;
  filename: string;
}): string {
  const base =
    t.videoTitle ||
    t.ocrText.replace(/\s+/g, " ").trim().slice(0, 48) ||
    t.layout ||
    t.filename.replace(/\.[a-z0-9]+$/i, "");
  return `Remix: ${base}`.slice(0, 80);
}

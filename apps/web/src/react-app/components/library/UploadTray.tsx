import { useEffect, useState } from "react";
import { AlertCircle, Check, ChevronDown, ChevronUp, Copy, Loader2, RotateCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLocation } from "@/lib/router";
import { cn } from "@/lib/utils";
import { useUploads, type UploadItem } from "./UploadQueue";

function StatusLine({ item }: { item: UploadItem }) {
  switch (item.status) {
    case "queued":
      return <span className="text-slate-500">Waiting</span>;
    case "preparing":
      return <span className="text-slate-400">Making preview</span>;
    case "uploading":
      return <span className="text-slate-400 tabular-nums">Uploading {Math.round(item.progress * 100)}%</span>;
    case "uploaded":
      return <span className="text-emerald-300">Added</span>;
    case "duplicate":
      return <span className="text-slate-400">Already in library</span>;
    case "failed":
      return (
        <span className="text-rose-300" title={item.error}>
          Upload failed{item.error ? `: ${item.error}` : ""}
        </span>
      );
  }
}

function StatusIcon({ item }: { item: UploadItem }) {
  const cls = "h-4 w-4 shrink-0";
  if (item.status === "uploaded") return <Check className={cn(cls, "text-emerald-400")} aria-hidden />;
  if (item.status === "duplicate") return <Copy className={cn(cls, "text-slate-500")} aria-hidden />;
  if (item.status === "failed") return <AlertCircle className={cn(cls, "text-rose-400")} aria-hidden />;
  return <Loader2 className={cn(cls, "animate-spin text-sky-400 motion-reduce:animate-none")} aria-hidden />;
}

export function UploadTray() {
  const { items, skipped, retry, retryFailed, clearFinished, announcement } = useUploads();
  const [collapsed, setCollapsed] = useState(false);
  const { pathname } = useLocation();

  const total = items.length;
  const added = items.filter((i) => i.status === "uploaded").length;
  const dup = items.filter((i) => i.status === "duplicate").length;
  const failed = items.filter((i) => i.status === "failed").length;
  const inFlight = items.filter((i) => ["queued", "preparing", "uploading"].includes(i.status)).length;
  const done = total - inFlight;
  const busy = inFlight > 0;

  // Re-open when a new batch starts.
  // Open while a batch runs; fold to the summary when it finishes cleanly.
  useEffect(() => {
    if (busy) setCollapsed(false);
    else if (failed === 0) setCollapsed(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy]);

  const live = (
    <div role="status" aria-live="polite" className="sr-only">
      {announcement}
    </div>
  );

  // Outside the library, only show the tray while it still needs attention.
  const onLibrary = pathname.startsWith("/library");
  if (total === 0 || (!onLibrary && !busy && failed === 0)) return live;

  const summary = busy
    ? `Uploading ${done} of ${total}`
    : failed
      ? `${failed} failed of ${total}`
      : `${total} upload${total === 1 ? "" : "s"} done`;

  const overall = total ? done / total : 0;

  // Show failures first, then in-flight, then finished (newest first).
  const order: Record<UploadItem["status"], number> = {
    failed: 0,
    uploading: 1,
    preparing: 2,
    queued: 3,
    uploaded: 4,
    duplicate: 5,
  };
  const sorted = [...items].sort((a, b) => order[a.status] - order[b.status]);
  const visible = sorted.slice(0, 200);

  return (
    <>
      {live}
      <section
        aria-label="Uploads"
        className="fixed bottom-4 right-4 z-40 w-[min(calc(100vw-2rem),24rem)] overflow-hidden rounded-xl border border-slate-800 bg-[color:var(--color-panel)]/95 shadow-2xl shadow-black/50 backdrop-blur"
      >
        <div className="flex items-center gap-2 px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-slate-50 tabular-nums">{summary}</p>
            <p className="text-xs text-slate-400 tabular-nums">
              {added} added
              {dup ? ` · ${dup} already in library` : ""}
              {failed ? ` · ${failed} failed` : ""}
              {skipped ? ` · ${skipped} skipped (not images)` : ""}
            </p>
          </div>
          {!busy && failed > 0 && (
            <Button size="sm" variant="secondary" onClick={retryFailed}>
              <RotateCw className="h-3.5 w-3.5" aria-hidden />
              Retry {failed}
            </Button>
          )}
          <Button
            size="icon"
            variant="ghost"
            onClick={() => setCollapsed((c) => !c)}
            aria-expanded={!collapsed}
            aria-controls="upload-list"
            aria-label={collapsed ? "Show uploads" : "Hide uploads"}
          >
            {collapsed ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </Button>
          {!busy && (
            <Button size="icon" variant="ghost" onClick={clearFinished} aria-label="Clear finished uploads">
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
        <div
          role="progressbar"
          aria-label="Overall upload progress"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={done}
          className="h-1 bg-slate-800"
        >
          <div
            className={cn(
              "h-full origin-left transition-transform duration-200 ease-linear motion-reduce:transition-none",
              failed && !busy ? "bg-rose-400" : "bg-sky-400",
            )}
            style={{ transform: `scaleX(${overall})` }}
          />
        </div>
        {!collapsed && (
          <ul id="upload-list" className="max-h-72 overflow-y-auto py-1">
            {visible.map((item) => (
              <li key={item.id} className="flex items-center gap-3 px-4 py-2">
                <StatusIcon item={item} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-slate-200" title={item.name}>
                    {item.name}
                  </p>
                  <p className="truncate text-xs">
                    <StatusLine item={item} />
                  </p>
                  {item.status === "uploading" && (
                    <div
                      role="progressbar"
                      aria-label={`Uploading ${item.name}`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(item.progress * 100)}
                      className="mt-1 h-1 overflow-hidden rounded-full bg-slate-800"
                    >
                      <div
                        className="h-full origin-left bg-sky-400 transition-transform duration-200 ease-linear motion-reduce:transition-none"
                        style={{ transform: `scaleX(${item.progress})` }}
                      />
                    </div>
                  )}
                </div>
                {item.status === "failed" && (
                  <Button size="sm" variant="outline" onClick={() => retry(item.id)}>
                    Try again
                  </Button>
                )}
              </li>
            ))}
            {sorted.length > visible.length && (
              <li className="px-4 py-2 text-xs text-slate-500">
                and {sorted.length - visible.length} more
              </li>
            )}
          </ul>
        )}
      </section>
    </>
  );
}

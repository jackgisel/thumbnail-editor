import { Layers2, Wallpaper } from "lucide-react";

export type ReferenceItem = { id: string; url: string; label: string };

type Props = {
  references: ReferenceItem[];
  onAddOverlay: (ref: ReferenceItem) => void;
  onUseAsBackground: (ref: ReferenceItem) => void;
};

const actionClass =
  "inline-flex h-7 items-center gap-1 rounded px-1.5 text-[11px] text-slate-300 hover:bg-slate-800 hover:text-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60";

/** Inspiration thumbnails: trace over one, or use it as the background. */
export function ReferencePanel({ references, onAddOverlay, onUseAsBackground }: Props) {
  return (
    <section
      aria-labelledby="references-heading"
      className="flex max-h-[45%] min-h-0 shrink-0 flex-col border-t border-slate-800"
    >
      <div className="flex items-baseline justify-between px-4 pb-2 pt-3">
        <h2
          id="references-heading"
          className="text-xs font-medium uppercase tracking-[0.12em] text-slate-400"
        >
          References
        </h2>
        <span className="font-mono text-[11px] text-slate-500">{references.length}</span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        <ul className="space-y-1">
          {references.map((ref) => (
            <li key={ref.id} className="flex items-center gap-2.5 rounded-md p-1.5 hover:bg-slate-800/40">
              <button
                type="button"
                onClick={() => onAddOverlay(ref)}
                title={`Trace over ${ref.label}`}
                aria-label={`Add ${ref.label} as a reference overlay`}
                className="aspect-video w-20 shrink-0 overflow-hidden rounded bg-slate-950 ring-1 ring-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60"
              >
                <img src={ref.url} alt="" loading="lazy" className="h-full w-full object-cover" />
              </button>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs text-slate-200" title={ref.label}>
                  {ref.label}
                </p>
                <div className="-ml-1.5 flex">
                  <button
                    type="button"
                    onClick={() => onAddOverlay(ref)}
                    aria-label={`Overlay ${ref.label}`}
                    title="Add at 50% opacity to trace over (not exported)"
                    className={actionClass}
                  >
                    <Layers2 className="h-3 w-3" aria-hidden="true" />
                    Overlay
                  </button>
                  <button
                    type="button"
                    onClick={() => onUseAsBackground(ref)}
                    aria-label={`Use ${ref.label} as background`}
                    title="Add as the bottom layer (exported)"
                    className={actionClass}
                  >
                    <Wallpaper className="h-3 w-3" aria-hidden="true" />
                    Background
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

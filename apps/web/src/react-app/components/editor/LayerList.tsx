import {
  ArrowDown,
  ArrowUp,
  Circle,
  Copy,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Lock,
  Square,
  Trash2,
  Triangle,
  Type,
  Unlock,
} from "lucide-react";
import type { Layer } from "@thumbnail-editor/editor-core";
import { Button } from "@/components/ui/button";
import { MOD_KEY } from "@/hooks/use-editor-shortcuts";
import { cn } from "@/lib/utils";

type Props = {
  layers: Layer[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onToggleVisible: (id: string) => void;
  onToggleLocked: (id: string) => void;
  onMove: (direction: "up" | "down") => void;
  onDuplicate: () => void;
  onDelete: () => void;
};

const TYPE_ICON = {
  text: Type,
  rect: Square,
  ellipse: Circle,
  image: ImageIcon,
  polygon: Triangle,
} as const;

export function LayerList({
  layers,
  selectedId,
  onSelect,
  onToggleVisible,
  onToggleLocked,
  onMove,
  onDuplicate,
  onDelete,
}: Props) {
  // Top of the stack first, like every design tool.
  const ordered = [...layers].reverse();
  const index = layers.findIndex((l) => l.id === selectedId);
  const hasSelection = index >= 0;

  return (
    <section aria-labelledby="layers-heading" className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between gap-2 py-2 pl-4 pr-2">
        <h2
          id="layers-heading"
          className="text-xs font-medium uppercase tracking-[0.12em] text-slate-400"
        >
          Layers
        </h2>
        <div className="flex gap-0.5">
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={() => onMove("up")}
            disabled={!hasSelection || index === layers.length - 1}
            title="Bring forward"
            aria-label="Bring forward"
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={() => onMove("down")}
            disabled={!hasSelection || index === 0}
            title="Send backward"
            aria-label="Send backward"
          >
            <ArrowDown className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={onDuplicate}
            disabled={!hasSelection}
            title={`Duplicate (${MOD_KEY}D)`}
            aria-label="Duplicate layer"
          >
            <Copy className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 hover:text-rose-300"
            onClick={onDelete}
            disabled={!hasSelection}
            title="Delete (Del)"
            aria-label="Delete layer"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {ordered.length === 0 ? (
          <p className="px-2 py-3 text-sm text-slate-500">
            No layers yet. Add one from the toolbar.
          </p>
        ) : (
          <ul className="space-y-0.5">
            {ordered.map((layer) => {
              const active = layer.id === selectedId;
              const Icon = TYPE_ICON[layer.type];
              const isReference = layer.type === "image" && layer.role === "reference";
              return (
                <li
                  key={layer.id}
                  className={cn(
                    "group flex items-center rounded-md pr-1 transition-colors",
                    active
                      ? "bg-sky-500/20 text-sky-50 ring-1 ring-sky-500/50"
                      : "text-slate-300 hover:bg-slate-800/60",
                    !layer.visible && "text-slate-500",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => onSelect(layer.id)}
                    aria-current={active ? "true" : undefined}
                    className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60"
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">{layer.name}</span>
                    {isReference && (
                      <span
                        className="shrink-0 rounded bg-amber-400/15 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wide text-amber-300 ring-1 ring-amber-400/30"
                        title="Reference overlay: visible here, left out of the export"
                      >
                        Ref
                      </span>
                    )}
                  </button>
                  <IconToggle
                    pressed={!layer.visible}
                    label={layer.visible ? `Hide ${layer.name}` : `Show ${layer.name}`}
                    onClick={() => onToggleVisible(layer.id)}
                    persistent={!layer.visible}
                  >
                    {layer.visible ? (
                      <Eye className="h-3.5 w-3.5" />
                    ) : (
                      <EyeOff className="h-3.5 w-3.5" />
                    )}
                  </IconToggle>
                  <IconToggle
                    pressed={layer.locked}
                    label={layer.locked ? `Unlock ${layer.name}` : `Lock ${layer.name}`}
                    onClick={() => onToggleLocked(layer.id)}
                    persistent={layer.locked}
                  >
                    {layer.locked ? (
                      <Lock className="h-3.5 w-3.5 text-amber-300" />
                    ) : (
                      <Unlock className="h-3.5 w-3.5" />
                    )}
                  </IconToggle>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

function IconToggle({
  pressed,
  label,
  onClick,
  persistent,
  children,
}: {
  pressed: boolean;
  label: string;
  onClick: () => void;
  /** Keep visible when not hovered (e.g. hidden or locked state). */
  persistent: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      onClick={onClick}
      className={cn(
        "grid h-7 w-7 shrink-0 place-items-center rounded text-slate-400 transition-opacity hover:bg-slate-700/70 hover:text-slate-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60",
        persistent ? "opacity-100" : "opacity-60 group-hover:opacity-100",
      )}
    >
      {children}
    </button>
  );
}

import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  Lock,
  Unlock,
} from "lucide-react";
import type { Layer } from "@thumbnail-editor/editor-core";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";

type Props = {
  layers: Layer[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onToggleVisible: (id: string, visible: boolean) => void;
  onToggleLocked: (id: string, locked: boolean) => void;
  onMove: (direction: "up" | "down") => void;
};

export function LayerList({
  layers,
  selectedId,
  onSelect,
  onToggleVisible,
  onToggleLocked,
  onMove,
}: Props) {
  const ordered = [...layers].reverse();

  return (
    <aside className="flex w-64 flex-col border-r border-slate-800 bg-[color:var(--color-panel)]/80">
      <div className="flex items-center justify-between px-4 py-3">
        <h2 className="text-xs font-medium uppercase tracking-[0.12em] text-slate-400">
          Layers
        </h2>
        <div className="flex gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={() => onMove("up")}
            title="Bring forward"
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={() => onMove("down")}
            title="Send backward"
          >
            <ArrowDown className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
      <ScrollArea className="flex-1 px-2 pb-3">
        <ul className="space-y-1">
          {ordered.map((layer) => {
            const active = layer.id === selectedId;
            return (
              <li key={layer.id}>
                <button
                  type="button"
                  onClick={() => onSelect(layer.id)}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm transition-colors",
                    active
                      ? "bg-sky-500/15 text-sky-100 ring-1 ring-sky-500/40"
                      : "text-slate-300 hover:bg-slate-800/70",
                  )}
                >
                  <span className="min-w-0 flex-1 truncate">{layer.name}</span>
                  <span className="font-mono text-[10px] uppercase text-slate-500">
                    {layer.type}
                  </span>
                  <span
                    role="button"
                    tabIndex={0}
                    className="rounded p-1 hover:bg-slate-700"
                    onClick={(event) => {
                      event.stopPropagation();
                      onToggleVisible(layer.id, !layer.visible);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        event.stopPropagation();
                        onToggleVisible(layer.id, !layer.visible);
                      }
                    }}
                  >
                    {layer.visible ? (
                      <Eye className="h-3.5 w-3.5" />
                    ) : (
                      <EyeOff className="h-3.5 w-3.5 text-slate-500" />
                    )}
                  </span>
                  <span
                    role="button"
                    tabIndex={0}
                    className="rounded p-1 hover:bg-slate-700"
                    onClick={(event) => {
                      event.stopPropagation();
                      onToggleLocked(layer.id, !layer.locked);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        event.stopPropagation();
                        onToggleLocked(layer.id, !layer.locked);
                      }
                    }}
                  >
                    {layer.locked ? (
                      <Lock className="h-3.5 w-3.5 text-amber-300" />
                    ) : (
                      <Unlock className="h-3.5 w-3.5" />
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </ScrollArea>
    </aside>
  );
}

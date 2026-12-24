import { useRef, type ReactNode } from "react";
import {
  Circle,
  Download,
  ImagePlus,
  Loader2,
  Redo2,
  Square,
  Type,
  Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { MOD_KEY } from "@/hooks/use-editor-shortcuts";

type Props = {
  title?: ReactNode;
  actions?: ReactNode;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onAddText: () => void;
  onAddRect: () => void;
  onAddEllipse: () => void;
  onAddImage: (file: File) => void;
  onExport: () => void;
  busy?: "export" | "upload" | null;
  status?: { tone: "info" | "error"; text: string } | null;
};

export function Toolbar({
  title,
  actions,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onAddText,
  onAddRect,
  onAddEllipse,
  onAddImage,
  onExport,
  busy = null,
  status = null,
}: Props) {
  const fileRef = useRef<HTMLInputElement>(null);

  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-slate-800 bg-[color:var(--color-panel)]/90 px-4 backdrop-blur">
      <div className="mr-1 flex min-w-0 items-center gap-2">
        {title ?? (
          <span className="text-base font-semibold tracking-tight text-slate-50">
            Thumbnail Editor
          </span>
        )}
      </div>

      <Separator orientation="vertical" className="h-6" />

      <div className="flex items-center gap-1">
        <Button
          variant="ghost"
          size="icon"
          onClick={onUndo}
          disabled={!canUndo}
          title={`Undo (${MOD_KEY}Z)`}
          aria-label="Undo"
          aria-keyshortcuts="Meta+Z Control+Z"
        >
          <Undo2 className="h-4 w-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          onClick={onRedo}
          disabled={!canRedo}
          title={`Redo (${MOD_KEY}⇧Z)`}
          aria-label="Redo"
          aria-keyshortcuts="Meta+Shift+Z Control+Y"
        >
          <Redo2 className="h-4 w-4" />
        </Button>
      </div>

      <Separator orientation="vertical" className="h-6" />

      <div className="flex items-center gap-1">
        <Button variant="secondary" size="sm" onClick={onAddText}>
          <Type className="h-4 w-4" />
          Text
        </Button>
        <Button variant="secondary" size="sm" onClick={onAddRect}>
          <Square className="h-4 w-4" />
          Rectangle
        </Button>
        <Button variant="secondary" size="sm" onClick={onAddEllipse}>
          <Circle className="h-4 w-4" />
          Ellipse
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => fileRef.current?.click()}
          disabled={busy === "upload"}
          title="Add an image (or drop one on the canvas)"
        >
          {busy === "upload" ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <ImagePlus className="h-4 w-4" />
          )}
          Image
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) onAddImage(file);
            event.target.value = "";
          }}
        />
      </div>

      <div className="ml-auto flex min-w-0 items-center gap-2">
        <p
          role="status"
          aria-live="polite"
          className={
            status?.tone === "error"
              ? "truncate text-xs text-rose-300"
              : "truncate text-xs text-slate-400"
          }
        >
          {status?.text}
        </p>
        {actions}
        <Button onClick={onExport} disabled={busy === "export"}>
          {busy === "export" ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Download className="h-4 w-4" />
          )}
          Export PNG
        </Button>
      </div>
    </header>
  );
}

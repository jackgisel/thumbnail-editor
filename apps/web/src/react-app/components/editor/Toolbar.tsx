import { useRef } from "react";
import {
  Circle,
  Download,
  ImagePlus,
  Redo2,
  Square,
  Type,
  Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";

type Props = {
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onAddText: () => void;
  onAddRect: () => void;
  onAddEllipse: () => void;
  onAddImage: (file: File) => void;
  onExport: () => void;
};

export function Toolbar({
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onAddText,
  onAddRect,
  onAddEllipse,
  onAddImage,
  onExport,
}: Props) {
  const fileRef = useRef<HTMLInputElement>(null);

  return (
    <header className="flex h-14 items-center gap-3 border-b border-slate-800 bg-[color:var(--color-panel)]/90 px-4 backdrop-blur">
      <div className="mr-2 flex items-baseline gap-2">
        <span className="text-base font-semibold tracking-tight text-slate-50">
          Thumbnail Editor
        </span>
        <span className="font-mono text-[11px] text-slate-500">
          ai · assets
        </span>
      </div>

      <Separator orientation="vertical" className="h-6" />

      <div className="flex items-center gap-1">
        <Button variant="ghost" size="icon" onClick={onUndo} disabled={!canUndo} title="Undo">
          <Undo2 className="h-4 w-4" />
        </Button>
        <Button variant="ghost" size="icon" onClick={onRedo} disabled={!canRedo} title="Redo">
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
          Rect
        </Button>
        <Button variant="secondary" size="sm" onClick={onAddEllipse}>
          <Circle className="h-4 w-4" />
          Ellipse
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => fileRef.current?.click()}
        >
          <ImagePlus className="h-4 w-4" />
          Image
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) onAddImage(file);
            event.target.value = "";
          }}
        />
      </div>

      <div className="ml-auto">
        <Button onClick={onExport}>
          <Download className="h-4 w-4" />
          Export PNG
        </Button>
      </div>
    </header>
  );
}

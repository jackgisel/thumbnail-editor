import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import {
  POLYGON_PRESET_LABELS,
  POLYGON_PRESETS,
  type PolygonPreset,
} from "@thumbnail-editor/editor-core";
import {
  ChevronDown,
  Circle,
  Shapes,
  Download,
  ImagePlus,
  UserRound,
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
  onAddPolygon: (preset: PolygonPreset) => void;
  onAddImage: (file: File) => void;
  /** Opens the photo-library picker. */
  onAddPhoto?: () => void;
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
  onAddPolygon,
  onAddImage,
  onAddPhoto,
  onExport,
  busy = null,
  status = null,
}: Props) {
  const fileRef = useRef<HTMLInputElement>(null);

  return (
    <header className="relative z-20 flex h-14 shrink-0 items-center gap-3 border-b border-slate-800 bg-[color:var(--color-panel)]/90 px-4 backdrop-blur">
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
        <ShapeMenu onAddRect={onAddRect} onAddEllipse={onAddEllipse} onAddPolygon={onAddPolygon} />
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
        {onAddPhoto && (
          <Button variant="secondary" size="sm" onClick={onAddPhoto} title="Add a photo or cutout from the photo library">
            <UserRound className="h-4 w-4" />
            Photo
          </Button>
        )}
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

type ShapeItem = { key: string; label: string; icon?: typeof Square; run: () => void };

/** "Shape" button with a menu of basic shapes and polygon presets. */
function ShapeMenu({
  onAddRect,
  onAddEllipse,
  onAddPolygon,
}: {
  onAddRect: () => void;
  onAddEllipse: () => void;
  onAddPolygon: (preset: PolygonPreset) => void;
}) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const basic: ShapeItem[] = [
    { key: "rect", label: "Rectangle", icon: Square, run: onAddRect },
    { key: "ellipse", label: "Ellipse", icon: Circle, run: onAddEllipse },
  ];
  const polygons: ShapeItem[] = (Object.keys(POLYGON_PRESET_LABELS) as PolygonPreset[]).map((preset) => ({
    key: preset,
    label: POLYGON_PRESET_LABELS[preset],
    run: () => onAddPolygon(preset),
  }));
  const items = [...basic, ...polygons];

  useEffect(() => {
    if (!open) return;
    itemRefs.current[0]?.focus();
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", onPointer);
    return () => window.removeEventListener("pointerdown", onPointer);
  }, [open]);

  const close = (focusButton = true) => {
    setOpen(false);
    if (focusButton) buttonRef.current?.focus();
  };

  const onMenuKey = (event: KeyboardEvent) => {
    const index = itemRefs.current.findIndex((el) => el === document.activeElement);
    const focusAt = (i: number) => itemRefs.current[(i + items.length) % items.length]?.focus();
    if (event.key === "ArrowDown") {
      event.preventDefault();
      focusAt(index + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      focusAt(index - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      focusAt(0);
    } else if (event.key === "End") {
      event.preventDefault();
      focusAt(items.length - 1);
    } else if (event.key === "Escape") {
      event.preventDefault();
      close();
    } else if (event.key === "Tab") {
      close(false);
    }
  };

  const renderItem = (item: ShapeItem, i: number) => (
    <button
      key={item.key}
      ref={(el) => {
        itemRefs.current[i] = el;
      }}
      type="button"
      role="menuitem"
      tabIndex={-1}
      onClick={() => {
        item.run();
        close(false);
      }}
      className="flex h-8 w-full items-center gap-2.5 rounded px-2 text-left text-sm text-slate-200 hover:bg-slate-800 focus-visible:bg-slate-800 focus-visible:outline-none"
    >
      <span className="grid h-4 w-4 shrink-0 place-items-center text-slate-400" aria-hidden="true">
        {item.icon ? <item.icon className="h-4 w-4" /> : <PresetGlyph preset={item.key as PolygonPreset} />}
      </span>
      {item.label}
    </button>
  );

  return (
    <div ref={rootRef} className="relative">
      <Button
        ref={buttonRef}
        variant="secondary"
        size="sm"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && !open) {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <Shapes className="h-4 w-4" />
        Shape
        <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
      </Button>
      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label="Add shape"
          onKeyDown={onMenuKey}
          className="absolute left-0 top-full z-30 mt-1.5 w-52 rounded-lg border border-slate-700 bg-slate-900 p-1 shadow-xl shadow-black/40"
        >
          {basic.map((item, i) => renderItem(item, i))}
          <div role="separator" className="my-1 h-px bg-slate-800" />
          {polygons.map((item, i) => renderItem(item, i + basic.length))}
        </div>
      )}
    </div>
  );
}

/** Tiny outline preview of a polygon preset, drawn from its points. */
function PresetGlyph({ preset }: { preset: PolygonPreset }) {
  const points = POLYGON_PRESETS[preset];
  if (!points) return null;
  return (
    <svg viewBox="-1 -1 18 18" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round">
      <polygon points={points.map(([x, y]) => `${x * 16},${y * 16}`).join(" ")} />
    </svg>
  );
}

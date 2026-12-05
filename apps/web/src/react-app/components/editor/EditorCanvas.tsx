import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import {
  applyResize,
  computeSnap,
  drawGuides,
  drawHoverOutline,
  drawSelection,
  findTopLayerAt,
  getSnapTargets,
  hitResizeHandle,
  layerBounds,
  layersEqual,
  loadDocumentFonts,
  onImageLoaded,
  renderDocument,
  type Document,
  type Layer,
  type ResizeHandle,
  type SnapGuides,
  type SnapTargets,
} from "@thumbnail-editor/editor-core";

type Props = {
  document: Document;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onCommit: (next: Document) => void;
  /** Image files dropped onto the canvas. */
  onDropFiles?: (files: File[]) => void;
  /** Double-click on a text layer. */
  onEditText?: (id: string) => void;
};

type Drag = {
  kind: "move" | "resize";
  handle: ResizeHandle | null;
  pointerId: number;
  startX: number;
  startY: number;
  startClientX: number;
  startClientY: number;
  origin: Layer;
  /** Becomes true once the pointer moved past the dead zone. */
  active: boolean;
  targets: SnapTargets;
};

/** Screen pixels the pointer must travel before a press becomes a drag. */
const DRAG_THRESHOLD = 3;
/** Handle sizes in screen pixels. */
const HANDLE_HIT = 16;
const HANDLE_VISUAL = 9;
/** Snap distance in screen pixels. */
const SNAP_DISTANCE = 6;

const NO_GUIDES: SnapGuides = { vertical: [], horizontal: [] };

const HANDLE_ANGLE: Record<ResizeHandle, number> = {
  e: 0,
  se: 45,
  s: 90,
  sw: 135,
  w: 180,
  nw: 225,
  n: 270,
  ne: 315,
};
const CURSORS = ["ew-resize", "nwse-resize", "ns-resize", "nesw-resize"];

function resizeCursor(handle: ResizeHandle, rotation: number): string {
  const angle = (((HANDLE_ANGLE[handle] + rotation) % 180) + 180) % 180;
  return CURSORS[Math.round(angle / 45) % 4];
}

export function EditorCanvas({
  document: doc,
  selectedId,
  onSelect,
  onCommit,
  onDropFiles,
  onEditText,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<Drag | null>(null);
  const liveDocRef = useRef(doc);
  const selectedIdRef = useRef(selectedId);
  const hoverIdRef = useRef<string | null>(null);
  const guidesRef = useRef<SnapGuides>(NO_GUIDES);
  const frameRef = useRef<number | null>(null);

  /** Canvas pixels per CSS pixel (the canvas is scaled to fit). */
  const pixelRatio = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return 1;
    const rect = canvas.getBoundingClientRect();
    return rect.width > 0 ? canvas.width / rect.width : 1;
  }, []);

  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const live = liveDocRef.current;
    const k = pixelRatio();
    renderDocument(ctx, live, { includeReferences: true });

    const drag = dragRef.current;
    const activeId = drag?.origin.id ?? selectedIdRef.current;
    const hoverId = hoverIdRef.current;
    if (hoverId && hoverId !== activeId) {
      const hovered = live.layers.find((l) => l.id === hoverId);
      if (hovered?.visible) drawHoverOutline(ctx, hovered, { pixelRatio: k });
    }
    const guides = guidesRef.current;
    if (guides.vertical.length || guides.horizontal.length) {
      drawGuides(ctx, live, guides, { pixelRatio: k });
    }
    const selected = live.layers.find((l) => l.id === activeId);
    if (selected) {
      drawSelection(ctx, selected, {
        pixelRatio: k,
        handleSize: HANDLE_HIT * k,
        visualSize: HANDLE_VISUAL * k,
      });
    }
  }, [pixelRatio]);

  const schedulePaint = useCallback(() => {
    if (frameRef.current !== null) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = null;
      paint();
    });
  }, [paint]);

  // Sync props → live state and paint synchronously (no flicker).
  useLayoutEffect(() => {
    selectedIdRef.current = selectedId;
    if (!dragRef.current) liveDocRef.current = doc;
    paint();
  }, [doc, selectedId, paint]);

  // Repaint when images finish loading, when fonts arrive, and on resize
  // (handle sizes depend on the on-screen scale).
  useEffect(() => {
    const unsubscribe = onImageLoaded(() => schedulePaint());
    const fonts = typeof document !== "undefined" ? document.fonts : undefined;
    const onFonts = () => schedulePaint();
    fonts?.ready.then(onFonts).catch(() => undefined);
    fonts?.addEventListener("loadingdone", onFonts);
    const canvas = canvasRef.current;
    const observer =
      canvas && typeof ResizeObserver !== "undefined" ? new ResizeObserver(onFonts) : null;
    if (canvas) observer?.observe(canvas);
    return () => {
      unsubscribe();
      fonts?.removeEventListener("loadingdone", onFonts);
      observer?.disconnect();
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    };
  }, [schedulePaint]);

  useEffect(() => {
    let cancelled = false;
    void loadDocumentFonts(doc).then(() => {
      if (!cancelled) schedulePaint();
    });
    return () => {
      cancelled = true;
    };
  }, [doc, schedulePaint]);

  const toCanvasPoint = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) * canvas.width) / rect.width,
      y: ((clientY - rect.top) * canvas.height) / rect.height,
    };
  };

  const setCursor = (cursor: string) => {
    const canvas = canvasRef.current;
    if (canvas && canvas.style.cursor !== cursor) canvas.style.cursor = cursor;
  };

  const updateHover = (x: number, y: number) => {
    const live = liveDocRef.current;
    const k = pixelRatio();
    const selected = live.layers.find((l) => l.id === selectedIdRef.current);
    if (selected && !selected.locked && selected.visible) {
      const handle = hitResizeHandle(selected, x, y, HANDLE_HIT * k);
      if (handle) {
        setCursor(resizeCursor(handle, selected.rotation));
        if (hoverIdRef.current !== null) {
          hoverIdRef.current = null;
          schedulePaint();
        }
        return;
      }
    }
    const hit = findTopLayerAt(live.layers, x, y, { selectedId: selectedIdRef.current });
    setCursor(hit ? "move" : "default");
    const id = hit?.id ?? null;
    if (id !== hoverIdRef.current) {
      hoverIdRef.current = id;
      schedulePaint();
    }
  };

  const onPointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0 || dragRef.current) return;
    const { x, y } = toCanvasPoint(event.clientX, event.clientY);
    const live = liveDocRef.current;
    const k = pixelRatio();
    const selected = live.layers.find((l) => l.id === selectedIdRef.current) ?? null;

    let kind: Drag["kind"] | null = null;
    let handle: ResizeHandle | null = null;
    let target: Layer | null = null;

    if (selected && !selected.locked && selected.visible) {
      handle = hitResizeHandle(selected, x, y, HANDLE_HIT * k);
      if (handle) {
        kind = "resize";
        target = selected;
      }
    }
    if (!kind) {
      target = findTopLayerAt(live.layers, x, y, { selectedId: selectedIdRef.current });
      onSelect(target?.id ?? null);
      selectedIdRef.current = target?.id ?? null;
      if (target) kind = "move";
    }
    if (!kind || !target) {
      schedulePaint();
      return;
    }

    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      kind,
      handle,
      pointerId: event.pointerId,
      startX: x,
      startY: y,
      startClientX: event.clientX,
      startClientY: event.clientY,
      origin: { ...target },
      active: false,
      targets: getSnapTargets(live, target.id),
    };
    hoverIdRef.current = null;
    schedulePaint();
  };

  const onPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const { x, y } = toCanvasPoint(event.clientX, event.clientY);
    const drag = dragRef.current;
    if (!drag) {
      updateHover(x, y);
      return;
    }
    if (event.pointerId !== drag.pointerId) return;
    if (!drag.active) {
      const moved = Math.hypot(event.clientX - drag.startClientX, event.clientY - drag.startClientY);
      if (moved < DRAG_THRESHOLD) return;
      drag.active = true;
    }

    const k = pixelRatio();
    let dx = x - drag.startX;
    let dy = y - drag.startY;
    let patch: Partial<Layer>;
    let guides = NO_GUIDES;

    if (drag.kind === "move") {
      // Shift constrains to the dominant axis.
      if (event.shiftKey) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0;
        else dx = 0;
      }
      let nx = drag.origin.x + dx;
      let ny = drag.origin.y + dy;
      // Cmd/Ctrl temporarily disables snapping.
      if (!(event.metaKey || event.ctrlKey)) {
        const bounds = layerBounds({ ...drag.origin, x: nx, y: ny });
        const snap = computeSnap(bounds, drag.targets, SNAP_DISTANCE * k);
        if (!(event.shiftKey && dx === 0)) nx += snap.dx;
        if (!(event.shiftKey && dy === 0)) ny += snap.dy;
        guides = {
          vertical: event.shiftKey && dx === 0 ? [] : snap.guides.vertical,
          horizontal: event.shiftKey && dy === 0 ? [] : snap.guides.horizontal,
        };
      }
      patch = { x: nx, y: ny };
    } else {
      const corner = drag.handle!.length === 2;
      patch = applyResize(drag.origin, drag.handle!, dx, dy, {
        keepAspect: event.shiftKey && corner,
        minSize: 4,
      });
    }

    const base = liveDocRef.current;
    liveDocRef.current = {
      ...base,
      layers: base.layers.map((layer) =>
        layer.id === drag.origin.id ? ({ ...layer, ...patch } as Layer) : layer,
      ),
    };
    guidesRef.current = guides;
    schedulePaint();
  };

  const endDrag = (commit: boolean) => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    guidesRef.current = NO_GUIDES;
    const live = liveDocRef.current;
    const moved = live.layers.find((l) => l.id === drag.origin.id);
    // Only commit when the drag really changed something (a plain click
    // must not add an undo step).
    if (commit && drag.active && moved && !layersEqual(moved, drag.origin)) {
      onCommit(live);
    } else {
      liveDocRef.current = doc;
    }
    schedulePaint();
  };

  const onPointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragRef.current && event.pointerId !== dragRef.current.pointerId) return;
    endDrag(true);
  };

  const onPointerCancel = () => endDrag(false);

  const onPointerLeave = () => {
    if (!dragRef.current && hoverIdRef.current !== null) {
      hoverIdRef.current = null;
      schedulePaint();
    }
  };

  // Escape cancels an in-progress drag (listener attached once).
  const endDragRef = useRef(endDrag);
  useLayoutEffect(() => {
    endDragRef.current = endDrag;
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && dragRef.current) {
        event.preventDefault();
        event.stopImmediatePropagation();
        endDragRef.current(false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const onDoubleClick = (event: React.MouseEvent<HTMLCanvasElement>) => {
    if (!onEditText) return;
    const { x, y } = toCanvasPoint(event.clientX, event.clientY);
    const hit = findTopLayerAt(liveDocRef.current.layers, x, y);
    if (hit?.type === "text") onEditText(hit.id);
  };

  const onDragOver = (event: React.DragEvent) => {
    if (!onDropFiles) return;
    if ([...event.dataTransfer.types].includes("Files")) {
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
    }
  };

  const onDrop = (event: React.DragEvent) => {
    if (!onDropFiles) return;
    const files = [...event.dataTransfer.files].filter((f) => f.type.startsWith("image/"));
    if (files.length === 0) return;
    event.preventDefault();
    onDropFiles(files);
  };

  return (
    <div
      className="flex h-full w-full items-center justify-center overflow-auto p-6"
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      <div className="relative shadow-[0_30px_80px_rgba(2,6,23,0.65)] ring-1 ring-slate-700/80">
        <canvas
          ref={canvasRef}
          width={doc.width}
          height={doc.height}
          aria-label="Thumbnail canvas"
          role="img"
          className="block max-h-[min(70vh,720px)] max-w-full touch-none select-none bg-slate-950"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
          onPointerLeave={onPointerLeave}
          onLostPointerCapture={onPointerCancel}
          onDoubleClick={onDoubleClick}
        />
        <div className="pointer-events-none absolute -bottom-7 left-0 font-mono text-[11px] tracking-wide text-slate-500">
          {doc.width}×{doc.height}
        </div>
      </div>
    </div>
  );
}

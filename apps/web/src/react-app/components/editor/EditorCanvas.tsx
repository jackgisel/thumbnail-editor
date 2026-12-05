import { useEffect, useRef } from "react";
import {
  applyResize,
  drawSelection,
  findTopLayerAt,
  hitResizeHandle,
  renderDocument,
  type Document,
  type Layer,
  type ResizeHandle,
} from "@thumbnail-editor/editor-core";

type Props = {
  document: Document;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onCommit: (next: Document) => void;
};

type DragMode =
  | { kind: "move"; startX: number; startY: number; origin: Layer }
  | {
      kind: "resize";
      handle: ResizeHandle;
      startX: number;
      startY: number;
      origin: Layer;
    }
  | null;

export function EditorCanvas({
  document: doc,
  selectedId,
  onSelect,
  onCommit,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<DragMode>(null);
  const liveDocRef = useRef(doc);

  useEffect(() => {
    liveDocRef.current = doc;
  }, [doc]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    renderDocument(ctx, doc);
    const selected = doc.layers.find((layer) => layer.id === selectedId);
    if (selected) drawSelection(ctx, selected);
  }, [doc, selectedId]);

  const toCanvasPoint = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (event.clientX - rect.left) * scaleX,
      y: (event.clientY - rect.top) * scaleY,
    };
  };

  const paintLive = (next: Document, selected: Layer | null) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    renderDocument(ctx, next);
    if (selected) drawSelection(ctx, selected);
  };

  const onPointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const { x, y } = toCanvasPoint(event);
    const selected = doc.layers.find((layer) => layer.id === selectedId) ?? null;

    if (selected && !selected.locked) {
      const handle = hitResizeHandle(selected, x, y);
      if (handle) {
        dragRef.current = {
          kind: "resize",
          handle,
          startX: x,
          startY: y,
          origin: { ...selected },
        };
        event.currentTarget.setPointerCapture(event.pointerId);
        return;
      }
    }

    const hit = findTopLayerAt(doc.layers, x, y);
    onSelect(hit?.id ?? null);
    if (hit && !hit.locked) {
      dragRef.current = {
        kind: "move",
        startX: x,
        startY: y,
        origin: { ...hit },
      };
      event.currentTarget.setPointerCapture(event.pointerId);
    }
  };

  const onPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const { x, y } = toCanvasPoint(event);
    const dx = x - drag.startX;
    const dy = y - drag.startY;

    let patch: Partial<Layer>;
    if (drag.kind === "move") {
      patch = { x: drag.origin.x + dx, y: drag.origin.y + dy };
    } else {
      patch = applyResize(drag.origin, drag.handle, dx, dy);
    }

    const nextLayers = liveDocRef.current.layers.map((layer) =>
      layer.id === drag.origin.id ? ({ ...layer, ...patch } as Layer) : layer,
    );
    const nextDoc = { ...liveDocRef.current, layers: nextLayers };
    liveDocRef.current = nextDoc;
    const selected =
      nextDoc.layers.find((layer) => layer.id === drag.origin.id) ?? null;
    paintLive(nextDoc, selected);
  };

  const onPointerUp = () => {
    if (!dragRef.current) return;
    dragRef.current = null;
    onCommit(liveDocRef.current);
  };

  return (
    <div className="flex h-full w-full items-center justify-center overflow-auto p-6">
      <div className="relative shadow-[0_30px_80px_rgba(2,6,23,0.65)] ring-1 ring-slate-700/80">
        <canvas
          ref={canvasRef}
          width={doc.width}
          height={doc.height}
          className="max-h-[min(70vh,720px)] max-w-full cursor-crosshair bg-slate-950"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        />
        <div className="pointer-events-none absolute -bottom-7 left-0 font-mono text-[11px] tracking-wide text-slate-500">
          {doc.width}×{doc.height}
        </div>
      </div>
    </div>
  );
}

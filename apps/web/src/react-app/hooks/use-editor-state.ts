import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  HistoryStack,
  addLayer,
  createEllipseLayer,
  createPolygonPreset,
  createEmptyDocument,
  createImageLayer,
  createRectLayer,
  createTextLayer,
  duplicateLayer,
  fitRect,
  getImageSize,
  normalizeDocument,
  removeLayer,
  reorderLayer,
  updateLayer,
  type Document,
  type ImageLayer,
  type Layer,
  type PolygonPreset,
} from "@thumbnail-editor/editor-core";

export type CommitOptions = {
  /** Same key within ~1s merges into one undo step (typing, color drags, nudges). */
  coalesceKey?: string;
  /** Change the selection along with the document. */
  select?: string | null;
};

/** How an inserted image is placed. */
export type ImagePlacement =
  /** Whole image visible, centered, aspect kept (default for uploads). */
  | "fit"
  /** Full-canvas background at the bottom of the stack. */
  | "background"
  /** Full-canvas tracing overlay at 50% opacity, never exported. */
  | "reference";

export type UseEditorStateOptions = {
  initialDocument?: Document;
  onDocumentChange?: (doc: Document) => void;
};

type Snapshot = {
  document: Document;
  selectedId: string | null;
  canUndo: boolean;
  canRedo: boolean;
};


function loadDocument(input: Document | undefined): Document {
  return input ? normalizeDocument(input) : createEmptyDocument();
}

export function useEditorState(options: UseEditorStateOptions = {}) {
  const { initialDocument, onDocumentChange } = options;

  const historyRef = useRef<HistoryStack<Document> | null>(null);
  if (historyRef.current === null) {
    historyRef.current = new HistoryStack<Document>(loadDocument(initialDocument));
  }
  const history = historyRef.current;

  const [snapshot, setSnapshot] = useState<Snapshot>(() => ({
    document: history.current,
    selectedId: null,
    canUndo: false,
    canRedo: false,
  }));
  // Callbacks read the latest snapshot synchronously so rapid events (key
  // repeat, quick typing) never act on a stale document.
  const snapRef = useRef(snapshot);

  const onChangeRef = useRef(onDocumentChange);
  useEffect(() => {
    onChangeRef.current = onDocumentChange;
  }, [onDocumentChange]);

  const loadedInputRef = useRef(initialDocument);
  const lastEmittedRef = useRef<Document | null>(null);

  const publish = useCallback(
    (selectedId: string | null, emit: boolean) => {
      const doc = history.current;
      const exists = selectedId !== null && doc.layers.some((l) => l.id === selectedId);
      const next: Snapshot = {
        document: doc,
        selectedId: exists ? selectedId : null,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
      };
      snapRef.current = next;
      setSnapshot(next);
      if (emit) {
        lastEmittedRef.current = doc;
        onChangeRef.current?.(doc);
      }
    },
    [history],
  );

  // Load a new document when the caller passes a different object, unless
  // it is just the document we emitted coming back (autosave round-trip).
  useEffect(() => {
    if (initialDocument === loadedInputRef.current) return;
    loadedInputRef.current = initialDocument;
    if (!initialDocument || initialDocument === lastEmittedRef.current) return;
    history.reset(loadDocument(initialDocument));
    publish(null, false);
  }, [initialDocument, history, publish]);

  const commit = useCallback(
    (next: Document, opts: CommitOptions = {}) => {
      const current = snapRef.current;
      const selection = opts.select === undefined ? current.selectedId : opts.select;
      if (next === current.document) {
        if (selection !== current.selectedId) publish(selection, false);
        return;
      }
      history.push(next, { coalesceKey: opts.coalesceKey });
      publish(selection, true);
    },
    [history, publish],
  );

  const select = useCallback(
    (id: string | null) => {
      if (id === snapRef.current.selectedId) return;
      history.breakCoalescing();
      publish(id, false);
    },
    [history, publish],
  );

  const updateLayerById = useCallback(
    (id: string, patch: Partial<Layer>, opts: CommitOptions = {}) => {
      commit(updateLayer(snapRef.current.document, id, patch), opts);
    },
    [commit],
  );

  const patchSelected = useCallback(
    (patch: Partial<Layer>, opts: { coalesceKey?: string } = {}) => {
      const id = snapRef.current.selectedId;
      if (!id) return;
      commit(updateLayer(snapRef.current.document, id, patch), {
        coalesceKey: opts.coalesceKey ? `${id}:${opts.coalesceKey}` : undefined,
      });
    },
    [commit],
  );

  const setBackground = useCallback(
    (background: string) => {
      commit({ ...snapRef.current.document, background }, { coalesceKey: "doc:background" });
    },
    [commit],
  );

  const undo = useCallback(() => {
    if (!history.canUndo) return;
    history.undo();
    publish(snapRef.current.selectedId, true);
  }, [history, publish]);

  const redo = useCallback(() => {
    if (!history.canRedo) return;
    history.redo();
    publish(snapRef.current.selectedId, true);
  }, [history, publish]);

  const insert = useCallback(
    (layer: Layer, atBottom = false) => {
      commit(addLayer(snapRef.current.document, layer, atBottom), { select: layer.id });
    },
    [commit],
  );

  const addText = useCallback(() => {
    insert(
      createTextLayer({
        text: "New text",
        x: 120,
        y: 120,
        width: 640,
        height: 120,
        fontSize: 72,
        fontWeight: 700,
        stroke: "#000000",
        strokeWidth: 0,
      }),
    );
  }, [insert]);

  const addRect = useCallback(() => insert(createRectLayer()), [insert]);
  const addEllipse = useCallback(() => insert(createEllipseLayer()), [insert]);
  const addPolygon = useCallback(
    (preset: PolygonPreset) => insert(createPolygonPreset(preset)),
    [insert],
  );

  /** Add an image by URL, keeping its aspect ratio. Resolves with the new layer id. */
  const addImage = useCallback(
    async (
      src: string,
      opts: {
        name?: string;
        placement?: ImagePlacement;
        /** Photo library id, kept on the layer for provenance. */
        photoId?: string;
        /** Fractions of the source to show (e.g. a cutout's opaque box). */
        crop?: { x: number; y: number; width: number; height: number };
      } = {},
    ): Promise<string> => {
      const placement = opts.placement ?? "fit";
      const natural = await getImageSize(src);
      const size =
        natural && opts.crop
          ? { width: natural.width * opts.crop.width, height: natural.height * opts.crop.height }
          : natural;
      const extra = {
        ...(opts.photoId ? { photoId: opts.photoId } : {}),
        ...(opts.crop ? { crop: opts.crop } : {}),
      };
      const doc = snapRef.current.document;
      const CANVAS_BOUNDS = { x: 0, y: 0, width: doc.width, height: doc.height };
      let layer: ImageLayer;
      if (placement === "fit") {
        const box = size
          ? fitRect(size.width, size.height, CANVAS_BOUNDS, "contain")
          : CANVAS_BOUNDS;
        layer = createImageLayer(src, {
          name: opts.name ?? "Image",
          ...roundRect(box),
          fit: "cover",
          ...extra,
        });
      } else if (placement === "background") {
        layer = createImageLayer(src, {
          name: opts.name ? `${opts.name} (background)` : "Background",
          ...CANVAS_BOUNDS,
          fit: "cover",
          ...extra,
        });
      } else {
        layer = createImageLayer(src, {
          name: opts.name ? `Ref: ${opts.name}` : "Reference",
          ...CANVAS_BOUNDS,
          fit: "contain",
          opacity: 0.5,
          role: "reference",
        });
      }
      insert(layer, placement === "background");
      return layer.id;
    },
    [insert],
  );

  const addImageFromFile = useCallback(
    async (
      file: File,
      uploadImage?: (file: File) => Promise<string>,
      placement: ImagePlacement = "fit",
    ) => {
      const src = uploadImage ? await uploadImage(file) : await readFileAsDataUrl(file);
      const name = file.name ? file.name.replace(/\.[a-z0-9]+$/i, "") : "Image";
      return addImage(src, { name, placement });
    },
    [addImage],
  );

  const deleteSelected = useCallback(() => {
    const id = snapRef.current.selectedId;
    if (!id) return;
    commit(removeLayer(snapRef.current.document, id), { select: null });
  }, [commit]);

  const duplicateSelected = useCallback(() => {
    const id = snapRef.current.selectedId;
    if (!id) return;
    const result = duplicateLayer(snapRef.current.document, id);
    if (result.id) commit(result.document, { select: result.id });
  }, [commit]);

  const moveLayer = useCallback(
    (direction: "up" | "down", id = snapRef.current.selectedId) => {
      if (!id) return;
      commit(reorderLayer(snapRef.current.document, id, direction));
    },
    [commit],
  );

  const nudgeSelected = useCallback(
    (dx: number, dy: number) => {
      const { selectedId, document } = snapRef.current;
      const layer = document.layers.find((l) => l.id === selectedId);
      if (!layer || layer.locked) return;
      commit(updateLayer(document, layer.id, { x: layer.x + dx, y: layer.y + dy }), {
        coalesceKey: `${layer.id}:nudge`,
      });
    },
    [commit],
  );

  const toggleVisible = useCallback(
    (id: string) => {
      const layer = snapRef.current.document.layers.find((l) => l.id === id);
      if (layer) updateLayerById(id, { visible: !layer.visible });
    },
    [updateLayerById],
  );

  const toggleLocked = useCallback(
    (id: string) => {
      const layer = snapRef.current.document.layers.find((l) => l.id === id);
      if (layer) updateLayerById(id, { locked: !layer.locked });
    },
    [updateLayerById],
  );

  const selectedLayer = useMemo(
    () => snapshot.document.layers.find((l) => l.id === snapshot.selectedId) ?? null,
    [snapshot],
  );

  return {
    document: snapshot.document,
    selectedId: snapshot.selectedId,
    selectedLayer,
    canUndo: snapshot.canUndo,
    canRedo: snapshot.canRedo,
    select,
    commit,
    updateLayerById,
    patchSelected,
    setBackground,
    undo,
    redo,
    addText,
    addRect,
    addEllipse,
    addPolygon,
    addImage,
    addImageFromFile,
    deleteSelected,
    duplicateSelected,
    moveLayer,
    nudgeSelected,
    toggleVisible,
    toggleLocked,
  };
}

export type EditorState = ReturnType<typeof useEditorState>;

function roundRect(r: { x: number; y: number; width: number; height: number }) {
  return {
    x: Math.round(r.x),
    y: Math.round(r.y),
    width: Math.round(r.width),
    height: Math.round(r.height),
  };
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("Could not read file"));
    reader.readAsDataURL(file);
  });
}

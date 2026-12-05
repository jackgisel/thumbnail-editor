import { useCallback, useMemo, useReducer, useRef } from "react";
import {
  HistoryStack,
  addLayer,
  cloneDocument,
  createEllipseLayer,
  createEmptyDocument,
  createImageLayer,
  createRectLayer,
  createTextLayer,
  removeLayer,
  reorderLayer,
  updateLayer,
  type Document,
  type Layer,
} from "@thumbnail-editor/editor-core";

type EditorState = {
  document: Document;
  selectedId: string | null;
  canUndo: boolean;
  canRedo: boolean;
};

type Action =
  | {
      type: "set-doc";
      document: Document;
      selectId?: string | null;
      canUndo: boolean;
      canRedo: boolean;
    }
  | { type: "select"; id: string | null }
  | {
      type: "replace";
      document: Document;
      selectedId: string | null;
      canUndo: boolean;
      canRedo: boolean;
    };

function reducer(state: EditorState, action: Action): EditorState {
  switch (action.type) {
    case "set-doc":
      return {
        document: action.document,
        selectedId:
          action.selectId === undefined ? state.selectedId : action.selectId,
        canUndo: action.canUndo,
        canRedo: action.canRedo,
      };
    case "select":
      return { ...state, selectedId: action.id };
    case "replace":
      return {
        document: action.document,
        selectedId: action.selectedId,
        canUndo: action.canUndo,
        canRedo: action.canRedo,
      };
    default:
      return state;
  }
}

const initialDoc = createEmptyDocument();

export function useEditorState() {
  const historyRef = useRef(
    new HistoryStack<Document>(cloneDocument(initialDoc)),
  );
  const [state, dispatch] = useReducer(reducer, {
    document: cloneDocument(initialDoc),
    selectedId: initialDoc.layers.at(-1)?.id ?? null,
    canUndo: false,
    canRedo: false,
  });

  const commit = useCallback((next: Document, selectId?: string | null) => {
    historyRef.current.push(cloneDocument(next));
    dispatch({
      type: "set-doc",
      document: next,
      selectId,
      canUndo: historyRef.current.canUndo,
      canRedo: historyRef.current.canRedo,
    });
  }, []);

  const patchSelected = useCallback(
    (patch: Partial<Layer>) => {
      if (!state.selectedId) return;
      commit(updateLayer(state.document, state.selectedId, patch));
    },
    [commit, state.document, state.selectedId],
  );

  const selectedLayer = useMemo(
    () =>
      state.document.layers.find((layer) => layer.id === state.selectedId) ??
      null,
    [state.document.layers, state.selectedId],
  );

  return {
    document: state.document,
    selectedId: state.selectedId,
    selectedLayer,
    canUndo: state.canUndo,
    canRedo: state.canRedo,
    select: (id: string | null) => dispatch({ type: "select", id }),
    commit,
    patchSelected,
    undo: () => {
      const doc = historyRef.current.undo();
      dispatch({
        type: "replace",
        document: cloneDocument(doc),
        selectedId: state.selectedId,
        canUndo: historyRef.current.canUndo,
        canRedo: historyRef.current.canRedo,
      });
    },
    redo: () => {
      const doc = historyRef.current.redo();
      dispatch({
        type: "replace",
        document: cloneDocument(doc),
        selectedId: state.selectedId,
        canUndo: historyRef.current.canUndo,
        canRedo: historyRef.current.canRedo,
      });
    },
    addText: () => {
      const layer = createTextLayer({ text: "New text" });
      commit(addLayer(state.document, layer), layer.id);
    },
    addRect: () => {
      const layer = createRectLayer();
      commit(addLayer(state.document, layer), layer.id);
    },
    addEllipse: () => {
      const layer = createEllipseLayer();
      commit(addLayer(state.document, layer), layer.id);
    },
    addImageFromFile: async (file: File) => {
      const src = await readFileAsDataUrl(file);
      const layer = createImageLayer(src, { name: file.name || "Image" });
      commit(addLayer(state.document, layer, true), layer.id);
    },
    deleteSelected: () => {
      if (!state.selectedId) return;
      commit(removeLayer(state.document, state.selectedId), null);
    },
    moveLayer: (direction: "up" | "down") => {
      if (!state.selectedId) return;
      commit(reorderLayer(state.document, state.selectedId, direction));
    },
  };
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

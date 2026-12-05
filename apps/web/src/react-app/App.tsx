import { useCallback, useEffect } from "react";
import {
  exportDocumentPng,
  updateLayer,
  type Document,
} from "@thumbnail-editor/editor-core";
import { AiAssistPanel } from "@/components/editor/AiAssistPanel";
import { AssetLibraryPanel } from "@/components/editor/AssetLibraryPanel";
import { EditorCanvas } from "@/components/editor/EditorCanvas";
import { LayerList } from "@/components/editor/LayerList";
import { PropertiesPanel } from "@/components/editor/PropertiesPanel";
import { Toolbar } from "@/components/editor/Toolbar";
import { useEditorState } from "@/hooks/use-editor-state";

export default function App() {
  const editor = useEditorState();

  const handleExport = useCallback(async () => {
    const blob = await exportDocumentPng(editor.document);
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "thumbnail.png";
    anchor.click();
    URL.revokeObjectURL(url);
  }, [editor.document]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const meta = event.metaKey || event.ctrlKey;
      if (meta && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) editor.redo();
        else editor.undo();
      }
      if (
        (event.key === "Delete" || event.key === "Backspace") &&
        !(event.target instanceof HTMLInputElement) &&
        !(event.target instanceof HTMLTextAreaElement)
      ) {
        event.preventDefault();
        editor.deleteSelected();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editor]);

  const commitDoc = (next: Document) => editor.commit(next);

  return (
    <div className="flex h-full flex-col">
      <Toolbar
        canUndo={editor.canUndo}
        canRedo={editor.canRedo}
        onUndo={editor.undo}
        onRedo={editor.redo}
        onAddText={editor.addText}
        onAddRect={editor.addRect}
        onAddEllipse={editor.addEllipse}
        onAddImage={(file) => void editor.addImageFromFile(file)}
        onExport={() => void handleExport()}
      />
      <div className="flex min-h-0 flex-1">
        <LayerList
          layers={editor.document.layers}
          selectedId={editor.selectedId}
          onSelect={editor.select}
          onToggleVisible={(id, visible) =>
            editor.commit(updateLayer(editor.document, id, { visible }))
          }
          onToggleLocked={(id, locked) =>
            editor.commit(updateLayer(editor.document, id, { locked }))
          }
          onMove={editor.moveLayer}
        />
        <main className="min-w-0 flex-1">
          <EditorCanvas
            document={editor.document}
            selectedId={editor.selectedId}
            onSelect={editor.select}
            onCommit={commitDoc}
          />
        </main>
        <aside className="flex w-80 flex-col overflow-y-auto border-l border-slate-800 bg-[color:var(--color-panel)]/80">
          <PropertiesPanel
            layer={editor.selectedLayer}
            background={editor.document.background}
            onChangeBackground={(background) =>
              editor.commit({ ...editor.document, background })
            }
            onChange={editor.patchSelected}
          />
          <AssetLibraryPanel
            onPlaceAsset={(asset) =>
              editor.addImageFromSrc(asset.contentUrl, asset.title)
            }
          />
          <AiAssistPanel
            document={editor.document}
            selectedLayer={editor.selectedLayer}
            onCommit={editor.commit}
            onPatchSelected={editor.patchSelected}
          />
        </aside>
      </div>
    </div>
  );
}

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { exportDocumentPng, type Document } from "@thumbnail-editor/editor-core";
import { useEditorShortcuts } from "@/hooks/use-editor-shortcuts";
import { useEditorState, type ImagePlacement } from "@/hooks/use-editor-state";
import { EditorCanvas } from "./EditorCanvas";
import { LayerList } from "./LayerList";
import { PhotoPicker, type PhotoChoice } from "./PhotoPicker";
import { PropertiesPanel } from "./PropertiesPanel";
import { ReferencePanel } from "./ReferencePanel";
import { Toolbar } from "./Toolbar";

export type EditorReference = { id: string; url: string; label: string };

export type EditorWorkspaceProps = {
  /** When this object identity changes, it is loaded as a fresh history. */
  initialDocument?: Document;
  /** Called after every committed change (for autosave). */
  onDocumentChange?: (doc: Document) => void;
  /** Returns a same-origin URL; when absent images are embedded as data URLs. */
  uploadImage?: (file: File) => Promise<string>;
  /** Inspiration images shown in the "References" section of the left panel. */
  references?: EditorReference[];
  /** Rendered at the left of the toolbar. */
  title?: ReactNode;
  /** Rendered at the right of the toolbar, before Export. */
  toolbarActions?: ReactNode;
  /** Called with the exported PNG (references excluded) in addition to downloading it. */
  onExport?: (blob: Blob) => void;
};

type Status = { tone: "info" | "error"; text: string } | null;

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function EditorWorkspace({
  initialDocument,
  onDocumentChange,
  uploadImage,
  references,
  title,
  toolbarActions,
  onExport,
}: EditorWorkspaceProps) {
  const editor = useEditorState({ initialDocument, onDocumentChange });
  const [busy, setBusy] = useState<"export" | "upload" | null>(null);
  const [status, setStatus] = useState<Status>(null);
  const textInputRef = useRef<HTMLTextAreaElement>(null);
  const statusTimer = useRef<number | undefined>(undefined);

  const flash = useCallback((next: Status) => {
    setStatus(next);
    window.clearTimeout(statusTimer.current);
    if (next) statusTimer.current = window.setTimeout(() => setStatus(null), 5000);
  }, []);
  useEffect(() => () => window.clearTimeout(statusTimer.current), []);

  useEditorShortcuts({
    undo: editor.undo,
    redo: editor.redo,
    deleteSelected: editor.deleteSelected,
    duplicateSelected: editor.duplicateSelected,
    deselect: () => editor.select(null),
    nudge: editor.nudgeSelected,
    hasSelection: () => editor.selectedId !== null,
  });

  const addFiles = useCallback(
    async (files: File[], placement: ImagePlacement = "fit") => {
      setBusy("upload");
      try {
        for (const file of files) {
          await editor.addImageFromFile(file, uploadImage, placement);
        }
      } catch (error) {
        flash({ tone: "error", text: `Could not add image: ${errorText(error)}` });
      } finally {
        setBusy(null);
      }
    },
    [editor, uploadImage, flash],
  );

  const addReference = useCallback(
    async (ref: EditorReference, placement: "reference" | "background") => {
      try {
        await editor.addImage(ref.url, { name: ref.label, placement });
      } catch (error) {
        flash({ tone: "error", text: `Could not add reference: ${errorText(error)}` });
      }
    },
    [editor, flash],
  );

  const [photoPickerOpen, setPhotoPickerOpen] = useState(false);
  const addPhoto = useCallback(
    async ({ photo, variant }: PhotoChoice) => {
      setPhotoPickerOpen(false);
      const cutout = variant === "cutout" && photo.cutoutUrl;
      try {
        await editor.addImage(cutout ? photo.cutoutUrl! : photo.url, {
          name: `${photo.title || "Photo"}${cutout ? " (cutout)" : ""}`,
          photoId: photo.id,
          // Crop a cutout to its subject so the layer box hugs the person.
          crop: cutout && photo.cutoutBox ? { x: photo.cutoutBox.x, y: photo.cutoutBox.y, width: photo.cutoutBox.width, height: photo.cutoutBox.height } : undefined,
        });
      } catch (error) {
        flash({ tone: "error", text: `Could not add photo: ${errorText(error)}` });
      }
    },
    [editor, flash],
  );

  const handleExport = useCallback(async () => {
    setBusy("export");
    try {
      const blob = await exportDocumentPng(editor.document, { includeReferences: false });
      const url = URL.createObjectURL(blob);
      const anchor = window.document.createElement("a");
      anchor.href = url;
      anchor.download = "thumbnail.png";
      anchor.click();
      // Revoking immediately can cancel the download in some browsers.
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      onExport?.(blob);
      const refs = editor.document.layers.filter(
        (l) => l.type === "image" && l.role === "reference" && l.visible,
      ).length;
      flash({
        tone: "info",
        text: refs > 0 ? `Exported. ${refs === 1 ? "1 reference" : `${refs} references`} left out.` : "Exported.",
      });
    } catch (error) {
      flash({ tone: "error", text: `Export failed: ${errorText(error)}` });
    } finally {
      setBusy(null);
    }
  }, [editor.document, onExport, flash]);

  const editText = useCallback(
    (id: string) => {
      editor.select(id);
      // Wait for the properties panel to render the text field.
      requestAnimationFrame(() => {
        textInputRef.current?.focus();
        textInputRef.current?.select();
      });
    },
    [editor],
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <Toolbar
        title={title}
        actions={toolbarActions}
        canUndo={editor.canUndo}
        canRedo={editor.canRedo}
        onUndo={editor.undo}
        onRedo={editor.redo}
        onAddText={editor.addText}
        onAddRect={editor.addRect}
        onAddEllipse={editor.addEllipse}
        onAddPolygon={editor.addPolygon}
        onAddImage={(file) => void addFiles([file])}
        onAddPhoto={() => setPhotoPickerOpen(true)}
        onExport={() => void handleExport()}
        busy={busy}
        status={status}
      />
      <div className="flex min-h-0 flex-1">
        <aside
          aria-label="Layers and references"
          className="flex w-64 shrink-0 flex-col border-r border-slate-800 bg-[color:var(--color-panel)]/80"
        >
          <LayerList
            layers={editor.document.layers}
            selectedId={editor.selectedId}
            onSelect={editor.select}
            onToggleVisible={editor.toggleVisible}
            onToggleLocked={editor.toggleLocked}
            onMove={(direction) => editor.moveLayer(direction)}
            onDuplicate={editor.duplicateSelected}
            onDelete={editor.deleteSelected}
          />
          {references && references.length > 0 && (
            <ReferencePanel
              references={references}
              onAddOverlay={(ref) => void addReference(ref, "reference")}
              onUseAsBackground={(ref) => void addReference(ref, "background")}
            />
          )}
        </aside>
        <main className="min-w-0 flex-1">
          <EditorCanvas
            document={editor.document}
            selectedId={editor.selectedId}
            onSelect={editor.select}
            onCommit={(next) => editor.commit(next)}
            onDropFiles={(files) => void addFiles(files)}
            onEditText={editText}
          />
        </main>
        <PropertiesPanel
          layer={editor.selectedLayer}
          background={editor.document.background}
          onChangeBackground={editor.setBackground}
          onChange={editor.patchSelected}
          textInputRef={textInputRef}
        />
      </div>
      <PhotoPicker open={photoPickerOpen} onClose={() => setPhotoPickerOpen(false)} onPick={(c) => void addPhoto(c)} />
    </div>
  );
}

import { useEffect, useRef } from "react";

export type EditorShortcutHandlers = {
  undo: () => void;
  redo: () => void;
  deleteSelected: () => void;
  duplicateSelected: () => void;
  deselect: () => void;
  nudge: (dx: number, dy: number) => void;
  hasSelection: () => boolean;
};

/** True when keys typed here belong to a form control, not the canvas. */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

function isButtonLike(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === "BUTTON" ||
    target.tagName === "A" ||
    target.getAttribute("role") === "button"
  );
}

export const IS_MAC =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);
export const MOD_KEY = IS_MAC ? "⌘" : "Ctrl+";

/**
 * Global editor shortcuts. The listener is attached once; handlers are read
 * through a ref so passing new functions each render is fine.
 */
export function useEditorShortcuts(handlers: EditorShortcutHandlers, enabled = true): void {
  const ref = useRef(handlers);
  useEffect(() => {
    ref.current = handlers;
  });

  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      const h = ref.current;
      const editable = isEditableTarget(event.target);
      const mod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();

      if (mod && !event.altKey) {
        // Inside a field, let the browser's own undo/redo/etc. work.
        if (editable) return;
        if (key === "z") {
          event.preventDefault();
          if (event.shiftKey) h.redo();
          else h.undo();
        } else if (key === "y") {
          event.preventDefault();
          h.redo();
        } else if (key === "d") {
          event.preventDefault();
          h.duplicateSelected();
        }
        return;
      }

      if (editable) return;

      if (event.key === "Escape") {
        if (h.hasSelection()) {
          event.preventDefault();
          h.deselect();
        }
        return;
      }

      if (event.key === "Delete" || event.key === "Backspace") {
        if (isButtonLike(event.target) || !h.hasSelection()) return;
        event.preventDefault();
        h.deleteSelected();
        return;
      }

      const step = event.shiftKey ? 10 : 1;
      const arrows: Record<string, [number, number]> = {
        ArrowLeft: [-step, 0],
        ArrowRight: [step, 0],
        ArrowUp: [0, -step],
        ArrowDown: [0, step],
      };
      const delta = arrows[event.key];
      if (delta && h.hasSelection() && !event.altKey) {
        event.preventDefault();
        h.nudge(delta[0], delta[1]);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled]);
}

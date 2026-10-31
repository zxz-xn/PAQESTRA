/** Ctrl+Z / Ctrl+Shift+Z shortcuts for the route editor surfaces. */

import { useEffect, useRef } from 'react';

export function useUndoRedoShortcuts(onUndo: () => void, onRedo: () => void): void {
  const handlers = useRef({ onUndo, onRedo });

  useEffect(() => {
    handlers.current = { onUndo, onRedo };
  }, [onUndo, onRedo]);

  useEffect(() => {
    const handler = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      if (event.key.toLowerCase() !== 'z') return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable === true)
      ) {
        return;
      }
      event.preventDefault();
      if (event.shiftKey) {
        handlers.current.onRedo();
      } else {
        handlers.current.onUndo();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);
}

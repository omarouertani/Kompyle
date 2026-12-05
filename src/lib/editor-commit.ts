/**
 * The inline text editor that has the caret, as seen from outside the canvas.
 *
 * Typing is committed to the CV after a short pause or on blur. An explicit
 * save (Ctrl+S / Cmd+S, Save button, desktop window closing, leaving the page)
 * must not wait for either: it calls `commitActiveEditor()` first, which writes
 * the pending text synchronously, caret and focus untouched.
 *
 * `hasPendingTyping()` tells whether keystrokes are waiting for that commit, so
 * the desktop window counts them as unsaved work before it closes.
 */

type Commit = () => void;

let active: Commit | null = null;
let pending = false;
const listeners = new Set<() => void>();

function setPending(value: boolean) {
  if (pending === value) return;
  pending = value;
  for (const l of listeners) l();
}

/** Registers the focused editor's commit; returns its unregister function. */
export function registerActiveEditorCommit(commit: Commit): () => void {
  active = commit;
  return () => {
    if (active === commit) {
      active = null;
      setPending(false);
    }
  };
}

/** The focused editor has keystrokes not committed yet (or none any more). */
export function setPendingTyping(value: boolean): void {
  setPending(value);
}

export const hasPendingTyping = (): boolean => pending;

export function subscribePendingTyping(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Writes the focused editor's pending text now (no-op without one). */
export function commitActiveEditor(): void {
  try {
    active?.();
  } catch (err) {
    console.error("[editor] commit before save failed", err);
  } finally {
    setPending(false);
  }
}

import type { CVData } from "@/types/cv";

/**
 * In-session undo / redo history of each open document.
 *
 * A document is identified by a stable key (see `use-profile-manager`):
 * `row:<id>` for a saved row (one row = one profile or job version in one CV
 * language), `draft:<uuid>` for a document without a row yet (sample, unsaved
 * adaptation). When a draft is saved for the first time its key is aliased to
 * the new row key, so its history follows it.
 *
 * The store lives outside React: the canvas can unmount (PDF preview) and
 * remount without losing the history of the document, and switching documents
 * swaps histories instead of applying one document's snapshots to another.
 */

export interface DocHistory {
  undo: CVData[];
  redo: CVData[];
  /** Document as it was when the editor last left it (to detect outside changes). */
  leftAt?: CVData;
}

/** Documents kept in memory (least recently used ones are forgotten). */
const MAX_DOCUMENTS = 24;

const store = new Map<string, DocHistory>();
const aliases = new Map<string, string>();

export function resolveDocKey(key: string): string {
  let k = key;
  for (let i = 0; i < 16 && aliases.has(k); i++) k = aliases.get(k)!;
  return k;
}

export const sameDocument = (a: string, b: string): boolean => resolveDocKey(a) === resolveDocKey(b);

/** History of a document (created empty). Marks it as recently used. */
export function historyFor(key: string): DocHistory {
  const k = resolveDocKey(key);
  let h = store.get(k);
  if (h) {
    store.delete(k);
  } else {
    h = { undo: [], redo: [] };
  }
  store.set(k, h);
  while (store.size > MAX_DOCUMENTS) store.delete(store.keys().next().value as string);
  return h;
}

/** The draft `from` became the saved row `to`: its history follows it. */
export function aliasDocKey(from: string, to: string): void {
  if (!from || !to || from === to) return;
  const h = store.get(resolveDocKey(from));
  aliases.set(from, to);
  if (h && !store.has(to)) store.set(to, h);
  store.delete(from);
}

/** Forgets a document's history (document deleted). */
export function dropDocHistory(key: string): void {
  store.delete(resolveDocKey(key));
}

/** Test helper. */
export function resetDocHistories(): void {
  store.clear();
  aliases.clear();
}

/** JSON with sorted object keys: a document read back from the database
 *  (JSONB reorders keys) compares equal to the one the editor left. */
function stableJson(value: unknown): string {
  return JSON.stringify(value, (_k, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, (v as Record<string, unknown>)[k]]))
      : v,
  );
}

const sameContent = (a: CVData, b: CVData): boolean => a === b || stableJson(a) === stableJson(b);

export interface UndoOptions {
  limit: number;
  coalesceMs: number;
  /** Coalesce key of derived layout changes (never a history step). */
  derivedKey: string;
}

/**
 * Undo / redo of the document shown in the editor, bound to its key. Plain
 * class (no React) so it can be tested; `useUndoRedo` wraps it.
 *
 * Rules:
 * - each document key has its own stacks (`historyFor`);
 * - a change bound to another document (late callback of a document left) is
 *   refused, so it can never reach the open document or its autosave;
 * - coming back to a document restores its stacks, unless it changed outside
 *   the editor meanwhile (then the history starts over, never mixing states).
 */
export class DocumentUndo {
  key: string;
  present: CVData;
  private lastTs = 0;
  private lastKey: string | undefined;

  constructor(key: string, present: CVData, private readonly opts: UndoOptions) {
    this.key = key;
    this.present = present;
    const h = historyFor(key);
    if (h.leftAt && !sameContent(h.leftAt, present)) {
      h.undo = [];
      h.redo = [];
    }
    h.leftAt = undefined;
  }

  private get h(): DocHistory {
    return historyFor(this.key);
  }

  /** The editor now shows `data` of document `key`. Returns true on a switch. */
  switchTo(key: string, data: CVData): boolean {
    if (sameDocument(key, this.key)) {
      this.key = key;
      return false;
    }
    this.h.leftAt = this.present;
    this.key = key;
    this.present = data;
    this.lastTs = 0;
    this.lastKey = undefined;
    const h = historyFor(key);
    if (h.leftAt && !sameContent(h.leftAt, data)) {
      h.undo = [];
      h.redo = [];
    }
    h.leftAt = undefined;
    return true;
  }

  /** New data from outside the editor (load, AI…). `undoable`: one history
   *  step, whose undo restores `previous` (default: the present state). */
  external(data: CVData, undoable: boolean, previous?: CVData | null): void {
    if (data === this.present) return;
    if (undoable) {
      this.push(previous ?? this.present);
      this.h.redo = [];
      this.lastTs = 0;
      this.lastKey = undefined;
    }
    this.present = data;
  }

  private push(state: CVData) {
    const h = this.h;
    h.undo.push(state);
    if (h.undo.length > this.opts.limit) h.undo.shift();
  }

  /** Records an editor change. Returns false when it belongs to another document. */
  record(next: CVData, coalesceKey: string | undefined, boundKey: string, now = Date.now()): boolean {
    if (!sameDocument(boundKey, this.key)) return false;
    if (coalesceKey === this.opts.derivedKey) {
      this.present = next;
      return true;
    }
    const keyChanged = coalesceKey !== this.lastKey;
    const tooOld = now - this.lastTs > this.opts.coalesceMs;
    if (tooOld || keyChanged) {
      this.push(this.present);
      this.h.redo = [];
    }
    this.lastTs = now;
    this.lastKey = coalesceKey;
    this.present = next;
    return true;
  }

  /** Previous state of THIS document, or null. */
  undo(): CVData | null {
    const h = this.h;
    const prev = h.undo.pop();
    if (!prev) return null;
    h.redo.push(this.present);
    this.lastTs = 0;
    this.lastKey = undefined;
    this.present = prev;
    return prev;
  }

  redo(): CVData | null {
    const h = this.h;
    const next = h.redo.pop();
    if (!next) return null;
    this.push(this.present);
    this.lastTs = 0;
    this.lastKey = undefined;
    this.present = next;
    return next;
  }

  sizes(): { undo: number; redo: number } {
    const h = this.h;
    return { undo: h.undo.length, redo: h.redo.length };
  }

  /** The editor unmounts: remember the state to detect outside changes. */
  detach(): void {
    this.h.leftAt = this.present;
  }
}

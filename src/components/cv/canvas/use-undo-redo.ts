"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CVData } from "@/types/cv";
import { HISTORY_LIMIT, HISTORY_COALESCE_MS, AUTO_REFLOW_KEY } from "./constants";
import { isUndoableChange, undoablePrevious } from "@/lib/undoable-change";
import { DocumentUndo } from "@/lib/document-history";

/** Undo / Redo du document affiché, par pile de snapshots CVData.
 *
 *  L'historique appartient à un DOCUMENT (`docKey` : profil ou version, dans une
 *  langue du CV), pas au composant : changer de profil ou de version échange les
 *  piles, et revenir à un document (ou quitter puis rouvrir l'aperçu PDF)
 *  retrouve la sienne. Un changement émis pour un autre document (rappel tardif
 *  d'un éditeur quitté) est ignoré et n'atteint jamais l'auto-save.
 *
 *  Coalescence, pour qu'un « Ctrl+Z » corresponde à UNE action perçue :
 *   - Les mutations rapprochées de MÊME nature (même `coalesceKey`, ou toutes
 *     deux sans clé comme une frappe au clavier) fusionnent en un seul pas.
 *   - Un CHANGEMENT de nature d'action force TOUJOURS un nouveau pas.
 *
 *  Retourne `onChange` (à brancher partout à la place du onChange parent),
 *  ainsi que `undo` / `redo`. `onChangeProp` reçoit la clé du document visé. */
export function useUndoRedo(
  data: CVData,
  onChangeProp: (newData: CVData, docKey?: string) => void,
  docKey = "default",
) {
  // Created once (state initializer); the ref gives callbacks the same instance.
  const [ctrlInstance] = useState(() => new DocumentUndo(docKey, data, { limit: HISTORY_LIMIT, coalesceMs: HISTORY_COALESCE_MS, derivedKey: AUTO_REFLOW_KEY }));
  const ctrlRef = useRef<DocumentUndo | null>(ctrlInstance);
  const [sizes, setSizes] = useState(() => ctrlInstance.sizes());
  const syncSizes = useCallback(() => {
    const next = ctrlRef.current!.sizes();
    setSizes((s) => (s.undo === next.undo && s.redo === next.redo ? s : next));
  }, []);

  // Document switch first (before any change of the new document is recorded).
  useLayoutEffect(() => {
    const ctrl = ctrlRef.current!;
    if (ctrl.switchTo(docKey, data)) {
      syncSizes();
      return;
    }
    // Changement EXTERNE marqué annulable (import d'un CV) : l'état précédent
    // devient UN pas d'annulation. Les autres changements externes (adaptation
    // IA, rechargement) remplacent simplement le présent.
    ctrl.external(data, data !== ctrl.present && isUndoableChange(data), undoablePrevious(data));
    syncSizes();
  }, [data, docKey, syncSizes]);

  // L'éditeur se démonte (aperçu PDF) : l'historique reste dans le magasin.
  useEffect(() => {
    const ctrl = ctrlRef.current!;
    return () => ctrl.detach();
  }, []);

  const onChange = useCallback(
    (next: CVData, coalesceKey?: string) => {
      const ctrl = ctrlRef.current!;
      if (!ctrl.record(next, coalesceKey, docKey)) {
        if (process.env.NODE_ENV !== "production") console.warn("[undo] change for a document that is no longer open ignored");
        return;
      }
      if (coalesceKey !== AUTO_REFLOW_KEY) syncSizes();
      onChangeProp(next, ctrl.key);
    },
    [docKey, onChangeProp, syncSizes],
  );

  const undo = useCallback(() => {
    const ctrl = ctrlRef.current!;
    if (!ctrl.key || !ctrl.sizes().undo) return;
    const prev = ctrl.undo();
    syncSizes();
    if (prev) onChangeProp(prev, ctrl.key);
  }, [onChangeProp, syncSizes]);

  const redo = useCallback(() => {
    const ctrl = ctrlRef.current!;
    const next = ctrl.redo();
    syncSizes();
    if (next) onChangeProp(next, ctrl.key);
  }, [onChangeProp, syncSizes]);

  return { onChange, undo, redo, canUndo: sizes.undo > 0, canRedo: sizes.redo > 0 };
}

import type { CVData } from "@/types/cv";

/**
 * Changements EXTERNES au canvas qui doivent rester annulables par Ctrl+Z.
 *
 * Le canvas n'enregistre dans sa pile d'annulation que ses propres mutations ;
 * un CV remplacé de l'extérieur (changement de profil, adaptation IA) n'y entre
 * pas — à raison pour un changement de profil. Un appelant qui remplace le CV
 * et veut que Ctrl+Z le défasse (import d'un CV, changement de modèle) marque
 * la nouvelle valeur ici : le canvas empile alors l'état précédent comme UN pas
 * d'annulation. `previous` remplace cet état précédent (ex. : le CV d'avant le
 * changement de modèle, marqué avec l'ancien modèle pour que « Annuler » le
 * rétablisse aussi).
 */
const undoable = new WeakMap<CVData, CVData | null>();

export function markUndoableChange(next: CVData, previous?: CVData): CVData {
  undoable.set(next, previous ?? null);
  return next;
}

export function isUndoableChange(next: CVData): boolean {
  return undoable.has(next);
}

/** State to push as the undo step of `next` (null: the editor's present). */
export function undoablePrevious(next: CVData): CVData | null {
  return undoable.get(next) ?? null;
}

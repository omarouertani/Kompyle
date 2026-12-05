import type { CVLayout, ElementPosition, FreeElement, FreeElementKind } from "@/types/cv";
import { DEFAULT_CV_ICON } from "./cv-icons";

/** Préfixe des ids d'éléments libres (clé dans `absolutePositions`). */
export const FREE_PREFIX = "free_";

export const isFreeElementId = (id: string): boolean => id.startsWith(FREE_PREFIX);

/** Taille et style de départ de chaque type d'élément (en pt). */
const DEFAULTS: Record<FreeElementKind, Omit<FreeElement, "id" | "kind" | "page" | "x" | "y">> = {
  text: { w: 180, h: 20, html: "" },
  line: { w: 200, h: 6, strokeWidth: 1.5 },
  rect: { w: 140, h: 70, fill: "#f4f4f5", strokeWidth: 1, radius: 4 },
  ellipse: { w: 100, h: 70, fill: "#f4f4f5", strokeWidth: 1 },
  image: { w: 160, h: 120 },
  icon: { w: 24, h: 24, strokeWidth: 2, iconName: DEFAULT_CV_ICON },
};

/** Seules sources d'image acceptées (canvas et PDF) : data URL PNG/JPEG.
 *  Une URL distante ferait télécharger le serveur de rendu PDF. */
const SAFE_IMAGE_SRC = /^data:image\/(png|jpe?g);base64,[a-z0-9+/=]+$/i;
export const isSafeImageSrc = (src?: string): src is string => !!src && SAFE_IMAGE_SRC.test(src);

/** Taille max d'une image libre en data URL (caractères ≈ octets). Le corps
 *  de /api/render-pdf est limité à 4 Mo, photo et autres images comprises. */
export const MAX_FREE_IMAGE_CHARS = 900_000;
/** Total des images libres d'un CV (data URL), sous la limite du corps. */
export const MAX_FREE_IMAGES_TOTAL_CHARS = 2_500_000;

/** Poids total (caractères) des images libres d'un layout. */
export function freeImagesSize(layout: CVLayout): number {
  return (layout.freeElements ?? []).reduce((n, el) => n + (el.kind === "image" ? (el.src?.length ?? 0) : 0), 0);
}

/** Nouvel élément centré horizontalement sur la page, en haut de la zone
 *  visible (`y`). `accent` colore le trait / le texte. */
export function createFreeElement(
  kind: FreeElementKind,
  page: number,
  pageWidthPt: number,
  y: number,
  accent: string,
): FreeElement {
  const base = DEFAULTS[kind];
  const id = `${FREE_PREFIX}${globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)}`;
  return {
    id,
    kind,
    page,
    x: Math.round((pageWidthPt - base.w) / 2),
    y: Math.round(y),
    ...base,
    color: kind === "text" || kind === "image" ? undefined : accent,
  };
}

/** Copie d'un élément libre (nouvel id), décalée de `offset` pt, sans verrou ni
 *  masquage ni groupe. `pos` est sa position courante. */
export function cloneFreeElement(el: FreeElement, pos: ElementPosition, offset = 12): { el: FreeElement; pos: ElementPosition } {
  const id = `${FREE_PREFIX}${globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)}`;
  const next: ElementPosition = { ...pos, x: pos.x + offset, y: pos.y + offset, locked: undefined, hidden: undefined, groupId: undefined };
  return {
    el: { ...el, id, x: next.x, y: next.y, w: next.w ?? el.w, h: next.h ?? el.h, page: next.page ?? 0, hidden: undefined, locked: undefined, groupId: undefined },
    pos: next,
  };
}

/** Position courante d'un élément : celle d'`absolutePositions` si elle existe,
 *  sinon sa position de création. */
export function freeElementPos(el: FreeElement, saved?: Record<string, ElementPosition>): ElementPosition {
  const p = saved?.[el.id];
  return p
    ? { ...p, page: p.page ?? 0 }
    : { x: el.x, y: el.y, w: el.w, h: el.h, page: el.page, z: el.z, hidden: el.hidden, locked: el.locked, groupId: el.groupId };
}

/** Éléments libres d'une page, avec leur position courante. */
export function freeElementsOnPage(layout: CVLayout, pageIndex: number): Array<{ el: FreeElement; pos: ElementPosition }> {
  return (layout.freeElements ?? [])
    .map((el) => ({ el, pos: freeElementPos(el, layout.absolutePositions) }))
    .filter(({ pos }) => (pos.page ?? 0) === pageIndex);
}

/** Positions des éléments libres seules (à conserver quand on recalcule ou
 *  vide les positions des sections). */
export function freePositionsOf(layout: CVLayout): Record<string, ElementPosition> {
  const out: Record<string, ElementPosition> = {};
  for (const el of layout.freeElements ?? []) out[el.id] = freeElementPos(el, layout.absolutePositions);
  return out;
}

/** Une ligne plus haute que large est verticale. */
export const isVerticalLine = (w: number, h: number): boolean => h > w;

/** Éléments libres avec leur position courante recopiée dans l'élément, à
 *  appeler avant d'effacer `absolutePositions` (changement de modèle). */
export function bakeFreeElementPositions(layout: CVLayout): FreeElement[] | undefined {
  if (!layout.freeElements?.length) return layout.freeElements;
  return layout.freeElements.map((el) => {
    const p = freeElementPos(el, layout.absolutePositions);
    return { ...el, x: p.x, y: p.y, w: p.w ?? el.w, h: p.h ?? el.h, page: p.page ?? 0, z: p.z, hidden: p.hidden, locked: p.locked, groupId: p.groupId };
  });
}

type Box = { x: number; y: number; w: number; h: number };

/**
 * Place a new element of size `w`×`h` in the first empty area of the visible
 * part of the page (`fromY`..`toY`, pt), scanning top to bottom and trying the
 * centre, then the left and right margins. Nothing free → centre of the
 * visible area, so the element is always in view.
 */
export function findFreeSpot(
  occupied: Box[],
  w: number,
  h: number,
  page: { width: number; height: number },
  fromY: number,
  toY: number,
  margin = 24,
  gap = 6,
): { x: number; y: number } {
  const xs = [(page.width - w) / 2, margin, page.width - w - margin].map((x) => Math.max(0, Math.round(x)));
  const hits = (x: number, y: number) =>
    occupied.some((b) => x < b.x + b.w + gap && x + w + gap > b.x && y < b.y + b.h + gap && y + h + gap > b.y);
  const scan = (from: number, to: number) => {
    const top = Math.max(margin / 2, from + 12);
    const bottom = Math.min(page.height - margin / 2, to - 12);
    for (let y = top; y + h <= bottom; y += 6) {
      for (const x of xs) if (!hits(x, y)) return { x, y: Math.round(y) };
    }
    return null;
  };
  // Visible area first, then anywhere on the page.
  const spot = scan(fromY, toY) ?? scan(0, page.height);
  if (spot) return spot;
  const y = Math.max(0, Math.min(page.height - h, (fromY + toY - h) / 2));
  return { x: xs[0], y: Math.round(y) };
}

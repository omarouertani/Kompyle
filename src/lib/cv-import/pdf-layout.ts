/**
 * Texte d'un PDF dans l'ORDRE DE LECTURE, à partir des positions (pdf.js) :
 *  - les fragments sont regroupés en lignes (même ligne de base) puis triés ;
 *  - une mise en page en deux colonnes (colonne latérale) est détectée par une
 *    gouttière verticale vide : chaque colonne est lue en entier, l'une après
 *    l'autre, au lieu d'entrelacer leurs lignes (« Compétences » mêlé aux
 *    expériences) ;
 *  - les URL des liens cliquables (« LinkedIn », « Portfolio ») sont ajoutées,
 *    car seul le libellé figure dans le texte.
 * Fonctions pures + un lecteur pdf.js : testables dans Node.
 */

export interface PdfTextItem {
  str: string;
  /** Abscisse et ordonnée de la ligne de base (repère PDF : y vers le haut). */
  x: number;
  y: number;
  width: number;
  /** Taille de police approximative. */
  size: number;
  /** pdf.js signale une fin de ligne après ce fragment (ordre du fichier). */
  eol?: boolean;
}

/** Une page lue par pdf.js : fragments dans l'ordre du fichier + largeur. */
export interface PdfPageItems {
  items: PdfTextItem[];
  width: number;
}

interface Line {
  y: number;
  size: number;
  items: PdfTextItem[];
}

/** Regroupe les fragments en lignes (tolérance : 45 % de la taille de police). */
function toLines(items: PdfTextItem[]): Line[] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: Line[] = [];
  for (const it of sorted) {
    const line = lines.find((l) => Math.abs(l.y - it.y) <= Math.max(2, Math.min(l.size, it.size) * 0.45));
    if (line) {
      line.items.push(it);
      line.size = Math.max(line.size, it.size);
    } else lines.push({ y: it.y, size: it.size, items: [it] });
  }
  for (const l of lines) l.items.sort((a, b) => a.x - b.x);
  return lines.sort((a, b) => b.y - a.y);
}

/** Texte d'une ligne : espace entre deux fragments séparés d'un blanc visible. */
function lineText(l: Line): string {
  let out = "";
  let prevEnd: number | null = null;
  for (const it of l.items) {
    if (prevEnd !== null) {
      const gap = it.x - prevEnd;
      const needsSpace = gap > it.size * 0.18 && !out.endsWith(" ") && !it.str.startsWith(" ");
      // Large écart (date alignée à droite, cellules) : séparateur visible.
      if (gap > it.size * 2.5) out += "  ·  ";
      else if (needsSpace) out += " ";
    }
    out += it.str;
    prevEnd = it.x + it.width;
  }
  return out.replace(/\s+/g, " ").trim();
}

/** Lignes → texte, avec une ligne vide quand l'écart vertical trahit un nouveau bloc. */
function linesToText(lines: Line[]): string {
  let out = "";
  let prev: Line | null = null;
  for (const l of lines) {
    const t = lineText(l);
    if (!t) continue;
    if (prev) out += prev.y - l.y > Math.max(prev.size, l.size) * 1.9 ? "\n\n" : "\n";
    out += t;
    prev = l;
  }
  return out;
}

/**
 * Mise en page en deux colonnes : position x de la gouttière et ordonnée du
 * haut de la zone en colonnes, ou null. La gouttière est une bande verticale
 * (entre 22 % et 78 % de la largeur) qu'aucun fragment ne traverse DANS LA
 * ZONE où les deux côtés portent du texte : un en-tête pleine largeur (nom,
 * contact, résumé) au-dessus des colonnes ne l'empêche pas. Chaque côté doit
 * porter une part réelle du texte de cette zone, sur une bonne hauteur ; une
 * date alignée à droite (≥ 80 % de la largeur) ne crée donc pas de colonne.
 */
export function findColumns(items: PdfTextItem[], pageWidth: number): { x: number; top: number } | null {
  if (items.length < 12 || pageWidth <= 0) return null;
  const totalChars = items.reduce((n, it) => n + it.str.trim().length, 0);
  if (totalChars < 200) return null;

  const step = pageWidth / 200;
  let best: { x: number; top: number; score: number } | null = null;
  for (let x = pageWidth * 0.22; x <= pageWidth * 0.78; x += step) {
    const crosses = (it: PdfTextItem) => it.x < x - 1 && it.x + it.width > x + 1;
    // Haut de la zone en colonnes : le plus bas des deux sommets de colonne,
    // en ne comptant que les lignes sans fragment à cheval sur x.
    const rows = new Map<number, { cross: boolean; left: boolean; right: boolean }>();
    for (const it of items) {
      const key = Math.round(it.y / 3);
      const r = rows.get(key) ?? { cross: false, left: false, right: false };
      if (crosses(it)) r.cross = true;
      else if (it.x + it.width <= x + 1) r.left = true;
      else r.right = true;
      rows.set(key, r);
    }
    // Haut de chaque colonne, sous le dernier fragment pleine largeur de l'en-tête
    // (le nom, à gauche au-dessus du contact, appartient à l'en-tête, pas à la colonne).
    const columnTop = (side: "left" | "right", below: number) => {
      let y = -Infinity;
      for (const it of items) {
        if (crosses(it) || it.y >= below) continue;
        if ((it.x + it.width <= x + 1) === (side === "left")) y = Math.max(y, it.y);
      }
      return y;
    };
    const first = Math.min(columnTop("left", Infinity), columnTop("right", Infinity));
    if (!Number.isFinite(first)) continue;
    const headerCross = items.filter((it) => crosses(it) && it.y >= first - 1).map((it) => it.y);
    const below = headerCross.length ? Math.min(...headerCross) - 1 : Infinity;
    const leftTop = columnTop("left", below);
    const rightTop = columnTop("right", below);
    if (!Number.isFinite(leftTop) || !Number.isFinite(rightTop)) continue;
    const top = Math.max(leftTop, rightTop) + 2;
    let crossing = 0;
    let left = 0;
    let right = 0;
    const leftYs = new Set<number>();
    const rightYs = new Set<number>();
    let zoneChars = 0;
    for (const it of items) {
      const len = it.str.trim().length;
      if (!len || it.y > top) continue;
      zoneChars += len;
      if (crosses(it)) crossing += len;
      else if (it.x + it.width <= x + 1) {
        left += len;
        leftYs.add(Math.round(it.y / 4));
      } else {
        right += len;
        rightYs.add(Math.round(it.y / 4));
      }
    }
    // Quelques fragments pleine largeur (pied de page, intertitre) sont tolérés.
    if (crossing > zoneChars * 0.08) continue;
    if (left < zoneChars * 0.12 || right < zoneChars * 0.12) continue;
    if (leftYs.size < 6 || rightYs.size < 6) continue;
    // Dates et lieux alignés à droite en face des intitulés : métadonnées des
    // lignes, pas une colonne (chaque fragment partage sa ligne avec la gauche
    // et tous finissent au même bord droit).
    const rightItems = items.filter((it) => it.y <= top && it.str.trim() && !crosses(it) && it.x + it.width > x + 1);
    const edge = Math.max(...rightItems.map((it) => it.x + it.width));
    const shares = rightItems.filter((it) => rows.get(Math.round(it.y / 3))?.left).length;
    const flush = rightItems.filter((it) => edge - (it.x + it.width) <= pageWidth * 0.015).length;
    // Une colonne de texte est alignée à gauche (débuts communs) ; des dates
    // alignées à droite ont des débuts variés.
    const start = Math.min(...rightItems.map((it) => it.x));
    const leftAligned = rightItems.filter((it) => it.x - start <= pageWidth * 0.015).length >= rightItems.length * 0.8;
    if (shares >= rightItems.length * 0.8 && flush >= rightItems.length * 0.8 && !leftAligned) continue;
    const score = Math.min(left, right) - crossing * 4;
    if (!best || score > best.score) best = { x, top, score };
  }
  return best ? { x: best.x, top: best.top } : null;
}

/** Position x de la gouttière d'une mise en page en colonnes, ou null. */
export function findGutter(items: PdfTextItem[], pageWidth: number): number | null {
  return findColumns(items, pageWidth)?.x ?? null;
}

/** Lecture « ligne par ligne » sur toute la largeur, sans détection de
 *  colonnes : ce que lit un analyseur qui ignore la mise en page. */
export function rowText(items: PdfTextItem[]): string {
  return linesToText(toLines(items.filter((it) => it.str.trim())));
}

/**
 * Formulaire « libellé ⇥ valeur » (CV Europass, fiches) : la colonne de gauche
 * ne porte que des libellés courts, alignés sur le bord droit de la gouttière,
 * et chaque valeur commence à droite sur la ligne de son libellé. Lire les deux
 * colonnes l'une après l'autre séparerait chaque libellé de sa valeur : on lit
 * chaque bloc de libellé suivi de ses valeurs, la première sur la même ligne
 * (« Dates : 2001 → »). Renvoie null si la colonne de gauche n'est pas un
 * ensemble de libellés (colonne latérale ordinaire, alignée à gauche).
 */
function formText(left: Line[], right: Line[]): string | null {
  if (left.length < 6 || right.length < 4) return null;
  const edge = (l: Line) => Math.max(...l.items.map((it) => it.x + it.width));
  const maxEdge = Math.max(...left.map(edge));
  const flush = left.filter((l) => maxEdge - edge(l) <= 3).length;
  const minX = (l: Line) => Math.min(...l.items.map((it) => it.x));
  const leftEdges = new Set(left.map((l) => Math.round(minX(l))));
  // Aligné à droite : bords droits communs, débuts de ligne variés.
  if (flush < left.length * 0.75 || leftEdges.size < left.length * 0.4) return null;
  const words = left.reduce((n, l) => n + lineText(l).split(/\s+/).length, 0) / left.length;
  if (words > 7) return null;

  const sameRow = (a: Line, b: Line) => Math.abs(a.y - b.y) <= Math.max(3, Math.min(a.size, b.size) * 0.5);
  // Blocs de libellés : une ligne qui a sa propre valeur sur sa rangée, ou séparée
  // de la précédente par un vrai blanc, ouvre un bloc ; sinon elle prolonge le
  // libellé coupé (« Emploi recherché / Domaine » ⏎ « de compétence »).
  const blocks: { y: number; label: string }[] = [];
  let prev: Line | null = null;
  for (const l of left) {
    const hasValue = right.some((r) => sameRow(r, l));
    const close = !!prev && prev.y - l.y <= Math.max(prev.size, l.size) * 1.9;
    // Suite en minuscule (« Aptitudes et compétences » ⏎ « organisationnelles ») : même libellé.
    const lower = /^\p{Ll}/u.test(lineText(l));
    if (prev && close && (!hasValue || lower)) {
      blocks[blocks.length - 1].label += ` ${lineText(l)}`;
    } else blocks.push({ y: l.y, label: lineText(l) });
    prev = l;
  }
  const out: string[] = [];
  for (let b = 0; b < blocks.length; b++) {
    const { y, label } = blocks[b];
    const nextY = b + 1 < blocks.length ? blocks[b + 1].y : -Infinity;
    const tol = 3;
    const values = right.filter((r) => r.y <= y + tol && r.y > nextY + tol).map(lineText).filter(Boolean);
    // Valeurs au-dessus du premier libellé : en tête, telles quelles.
    if (b === 0) out.push(...right.filter((r) => r.y > y + tol).map(lineText));
    if (out.length) out.push("");
    out.push(values.length ? `${label} : ${values[0]}` : label, ...values.slice(1));
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Texte d'une page, en tenant compte d'une éventuelle mise en page en colonnes. */
export function pageText(items: PdfTextItem[], pageWidth: number): string {
  const clean = items.filter((it) => it.str.trim());
  const columns = findColumns(clean, pageWidth);
  if (columns === null) return linesToText(toLines(clean));

  const { x: gutter, top } = columns;
  const crosses = (it: PdfTextItem) => it.x < gutter - 1 && it.x + it.width > gutter + 1;
  // Au-dessus de la zone en colonnes (nom, titre, contact, résumé) : lu en premier, ligne par ligne.
  const header = clean.filter((it) => it.y > top);
  const body = clean.filter((it) => it.y <= top);
  const left = body.filter((it) => !crosses(it) && it.x + it.width <= gutter + 1);
  const right = body.filter((it) => !crosses(it) && it.x + it.width > gutter + 1);
  const footer = body.filter(crosses);
  const form = formText(toLines(left), toLines(right));
  if (form !== null) {
    return [linesToText(toLines(header)), form, linesToText(toLines(footer))].filter(Boolean).join("\n\n");
  }
  return [header, left, right, footer]
    .filter((group) => group.length)
    .map((group) => linesToText(toLines(group)))
    .join("\n\n");
}

/** Lecture brute d'un PDF avec pdf.js (via unpdf) : fragments positionnés de
 *  chaque page, dans l'ordre du fichier, et URL des liens cliquables. */
type PdfDocument = Awaited<ReturnType<typeof import("unpdf").getDocumentProxy>>;
export type PageVisitor = (page: Awaited<ReturnType<PdfDocument["getPage"]>>, layout: PdfPageItems, count: number) => Promise<void>;

export async function readPdfPages(data: Uint8Array, visit?: PageVisitor): Promise<{ pages: PdfPageItems[]; links: string[] }> {
  const { getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(data, visit ? { maxImageSize: 32_000_000 } : {});
  const pages: PdfPageItems[] = [];
  const links: string[] = [];
  try {
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const items: PdfTextItem[] = [];
      for (const raw of content.items as { str?: string; transform?: number[]; width?: number; height?: number; hasEOL?: boolean }[]) {
        if (typeof raw.str !== "string" || !raw.transform) continue;
        const [a, b, c, d, e, f] = raw.transform;
        const size = Math.max(Math.hypot(c, d), Math.hypot(a, b), raw.height ?? 0, 1);
        items.push({ str: raw.str, x: e, y: f, width: raw.width ?? 0, size, eol: raw.hasEOL === true });
      }
      const layout = { items, width: viewport.width };
      pages.push(layout);
      if (visit) await visit(page, layout, pdf.numPages);
      try {
        for (const ann of (await page.getAnnotations()) as { subtype?: string; url?: string; unsafeUrl?: string }[]) {
          const url = ann.url ?? ann.unsafeUrl;
          if (ann.subtype === "Link" && typeof url === "string") links.push(url);
        }
      } catch {
        /* annotations illisibles : texte seul */
      }
      page.cleanup();
    }
  } finally {
    await pdf.loadingTask.destroy();
  }
  return { pages, links };
}

/** Lecture d'un PDF : texte dans l'ordre de lecture (colonnes) + URL des liens. */
export async function readPdfLayout(data: Uint8Array): Promise<{ text: string; links: string[]; pageCount: number }> {
  const { pages, links } = await readPdfPages(data);
  return { text: pages.map((p) => pageText(p.items, p.width)).join("\n\n"), links, pageCount: pages.length };
}

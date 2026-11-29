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
 * Position x d'une gouttière séparant deux colonnes, ou null. Critères : une
 * bande verticale (entre 22 % et 78 % de la largeur) qu'aucun fragment ne
 * traverse sur la zone des colonnes, avec au moins 20 % du texte de chaque
 * côté et des lignes des deux côtés sur une bonne hauteur. Une date alignée à
 * droite (≥ 80 % de la largeur) ne crée donc pas de fausse colonne.
 */
export function findGutter(items: PdfTextItem[], pageWidth: number): number | null {
  if (items.length < 12 || pageWidth <= 0) return null;
  const totalChars = items.reduce((n, it) => n + it.str.trim().length, 0);
  if (totalChars < 200) return null;

  const step = pageWidth / 200;
  let best: { x: number; score: number } | null = null;
  for (let x = pageWidth * 0.22; x <= pageWidth * 0.78; x += step) {
    let crossing = 0;
    let left = 0;
    let right = 0;
    const leftYs = new Set<number>();
    const rightYs = new Set<number>();
    for (const it of items) {
      const len = it.str.trim().length;
      if (!len) continue;
      if (it.x < x - 1 && it.x + it.width > x + 1) crossing += len;
      else if (it.x + it.width <= x + 1) {
        left += len;
        leftYs.add(Math.round(it.y / 4));
      } else {
        right += len;
        rightYs.add(Math.round(it.y / 4));
      }
    }
    // Quelques fragments pleine largeur (en-tête, nom) sont tolérés.
    if (crossing > totalChars * 0.12) continue;
    if (left < totalChars * 0.2 || right < totalChars * 0.2) continue;
    if (leftYs.size < 6 || rightYs.size < 6) continue;
    const score = Math.min(left, right) - crossing * 4;
    if (!best || score > best.score) best = { x, score };
  }
  return best?.x ?? null;
}

/** Texte d'une page, en tenant compte d'une éventuelle mise en page en colonnes. */
export function pageText(items: PdfTextItem[], pageWidth: number): string {
  const clean = items.filter((it) => it.str.trim());
  const gutter = findGutter(clean, pageWidth);
  if (gutter === null) return linesToText(toLines(clean));

  const crosses = (it: PdfTextItem) => it.x < gutter - 1 && it.x + it.width > gutter + 1;
  const columnItems = clean.filter((it) => !crosses(it));
  const top = Math.max(...columnItems.map((it) => it.y));
  // Lignes pleine largeur au-dessus des colonnes (nom, titre, contact) : en premier.
  const header = clean.filter((it) => crosses(it) && it.y > top);
  const footer = clean.filter((it) => crosses(it) && it.y <= top);
  const left = columnItems.filter((it) => it.x + it.width <= gutter + 1);
  const right = columnItems.filter((it) => it.x + it.width > gutter + 1);
  return [header, left, right, footer]
    .filter((group) => group.length)
    .map((group) => linesToText(toLines(group)))
    .join("\n\n");
}

/** Lecture d'un PDF avec pdf.js (via unpdf) : texte ordonné + URL des liens. */
export async function readPdfLayout(data: Uint8Array): Promise<{ text: string; links: string[]; pageCount: number }> {
  const { getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(data);
  const pages: string[] = [];
  const links: string[] = [];
  try {
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const items: PdfTextItem[] = [];
      for (const raw of content.items as { str?: string; transform?: number[]; width?: number; height?: number }[]) {
        if (typeof raw.str !== "string" || !raw.transform) continue;
        const [a, b, c, d, e, f] = raw.transform;
        const size = Math.max(Math.hypot(c, d), Math.hypot(a, b), raw.height ?? 0, 1);
        items.push({ str: raw.str, x: e, y: f, width: raw.width ?? 0, size });
      }
      pages.push(pageText(items, viewport.width));
      try {
        for (const ann of (await page.getAnnotations()) as { subtype?: string; url?: string; unsafeUrl?: string }[]) {
          const url = ann.url ?? ann.unsafeUrl;
          if (ann.subtype === "Link" && typeof url === "string") links.push(url);
        }
      } catch {
        /* annotations illisibles : texte seul */
      }
    }
  } finally {
    await pdf.loadingTask.destroy();
  }
  return { text: pages.join("\n\n"), links, pageCount: pages.length };
}

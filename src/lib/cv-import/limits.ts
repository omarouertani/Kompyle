/** Limites de l'import de CV, partagées par le client et la route `/api/import-cv`. */

/** Taille maximale du fichier déposé (lu dans le navigateur, jamais envoyé). */
export const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024;

/** Texte envoyé à l'IA : un CV fait 3 000 à 8 000 caractères ; au-delà on tronque. */
export const MAX_IMPORT_TEXT_CHARS = 30_000;

/**
 * Below this (characters other than spaces) the text cannot hold a CV. Kept low
 * on purpose: a first-internship CV (name, e-mail, one diploma, one skill) is
 * short but usable; empty or unrelated text is caught after analysis
 * (`isEmptyImport` → not_a_cv). Shared by the client and `/api/import-cv`.
 */
export const MIN_IMPORT_TEXT_CHARS = 40;

/** A PDF with less readable text than this has no text layer (scan or image). */
export const MAX_SCANNED_PDF_CHARS = 10;

/** Corps JSON maximal accepté par la route (texte + clé + modèle). */
export const MAX_IMPORT_BODY_BYTES = 200 * 1024;

/** Extensions acceptées par le sélecteur de fichier. */
export const IMPORT_ACCEPT = ".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain";

/**
 * Nettoie un texte extrait : fins de ligne unifiées, espaces insécables et
 * caractères de contrôle retirés, espaces en fin de ligne supprimés, pas plus
 * d'une ligne vide d'affilée.
 */
export function cleanExtractedText(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/[\u00a0\u2007\u202f]/g, " ")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Ajoute au texte les URL des liens cliquables (PDF / DOCX) qui n'y figurent
 * pas déjà : un « LinkedIn » cliquable ne contient que son libellé. Les liens
 * mailto: donnent l'e-mail. Ligne bilingue, reconnue par le prompt d'import.
 */
export function appendLinks(text: string, urls: string[]): string {
  const norm = (u: string) => u.toLowerCase().replace(/^mailto:/, "").replace(/^https?:\/\/(www\.)?/, "").replace(/\/+$/, "");
  const haystack = text.toLowerCase();
  const seen = new Set<string>();
  const extra: string[] = [];
  for (const raw of urls) {
    const u = raw.trim();
    if (!/^(https?:\/\/|mailto:)/i.test(u)) continue;
    const n = norm(u);
    if (!n || seen.has(n) || haystack.includes(n)) continue;
    seen.add(n);
    extra.push(u.replace(/^mailto:/i, ""));
    if (extra.length >= 12) break;
  }
  return extra.length ? `${text}\n\nLiens / Links : ${extra.join(" · ")}` : text;
}

/** Nombre de caractères « utiles » (hors espaces) — sert à détecter un PDF scanné. */
export function meaningfulLength(text: string): number {
  return text.replace(/\s+/g, "").length;
}

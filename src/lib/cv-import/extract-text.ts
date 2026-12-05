/**
 * Lecture d'un CV déposé par l'utilisateur, DANS LE NAVIGATEUR : le fichier ne
 * quitte jamais l'appareil ; seul le texte extrait est ensuite envoyé au
 * provider IA choisi (étape séparée, annoncée dans l'interface).
 *
 *  - TXT / MD : lecture directe ;
 *  - DOCX : sans dépendance (`docx-text.ts`) ;
 *  - PDF : `unpdf` (pdf.js), chargé à la demande uniquement pour un PDF.
 */

import { extractDocxText, extractDocxLinks } from "./docx-text";
import { readPdfLayout } from "./pdf-layout";
import {
  MAX_IMPORT_FILE_BYTES,
  MAX_IMPORT_TEXT_CHARS,
  MAX_SCANNED_PDF_CHARS,
  MIN_IMPORT_TEXT_CHARS,
  appendLinks,
  cleanExtractedText,
  meaningfulLength,
} from "./limits";

export type ImportFileKind = "pdf" | "docx" | "txt" | "paste";

/** Erreur d'extraction, avec un code traduit par l'interface (namespace CVImport). */
export type ExtractErrorCode =
  | "unsupported"   // format non pris en charge (.doc, .odt, image…)
  | "too_large"     // fichier > 10 Mo
  | "scanned"       // PDF sans couche texte (scan / image)
  | "empty"         // texte trop court pour être un CV
  | "read_failed";  // fichier illisible ou corrompu

export class ExtractError extends Error {
  constructor(public code: ExtractErrorCode) {
    super(code);
    this.name = "ExtractError";
  }
}

export interface ExtractedText {
  text: string;
  kind: ImportFileKind;
  pageCount?: number;
  /** Vrai si le texte a été coupé à MAX_IMPORT_TEXT_CHARS. */
  truncated: boolean;
}

/** Type de fichier d'après l'extension, puis le type MIME. */
export function detectKind(file: { name: string; type: string }): ImportFileKind | null {
  const name = file.name.toLowerCase();
  if (name.endsWith(".pdf") || file.type === "application/pdf") return "pdf";
  if (name.endsWith(".docx") || file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") return "docx";
  if (name.endsWith(".txt") || name.endsWith(".md") || file.type === "text/plain" || file.type === "text/markdown") return "txt";
  return null;
}

/** PDF : ordre de lecture reconstruit (colonnes) + URL des liens. Repli sur
 *  l'extraction brute si la lecture par positions échoue. */
async function readPdfText(buffer: ArrayBuffer): Promise<{ text: string; pageCount: number }> {
  try {
    const { text, links, pageCount } = await readPdfLayout(new Uint8Array(buffer.slice(0)));
    if (text.trim()) return { text: appendLinks(text, links), pageCount };
  } catch {
    /* repli ci-dessous */
  }
  const { extractText } = await import("unpdf");
  const { text, totalPages } = await extractText(new Uint8Array(buffer), { mergePages: true });
  return { text, pageCount: totalPages };
}

/** Finalise un texte brut : nettoyage, contrôle de longueur, troncature. */
export function finalizeText(raw: string, kind: ImportFileKind): ExtractedText {
  const text = cleanExtractedText(raw);
  const length = meaningfulLength(text);
  // A PDF with (almost) no text is a scan; a PDF with a little readable text is
  // a short document, not an image.
  if (kind === "pdf" && length < MAX_SCANNED_PDF_CHARS) throw new ExtractError("scanned");
  if (length < MIN_IMPORT_TEXT_CHARS) throw new ExtractError("empty");
  const truncated = text.length > MAX_IMPORT_TEXT_CHARS;
  return { text: truncated ? text.slice(0, MAX_IMPORT_TEXT_CHARS) : text, kind, truncated };
}

/** Extrait le texte d'un fichier déposé ou choisi. */
export async function extractCvText(file: File): Promise<ExtractedText> {
  const kind = detectKind(file);
  if (!kind) throw new ExtractError("unsupported");
  if (file.size > MAX_IMPORT_FILE_BYTES) throw new ExtractError("too_large");

  let raw: string;
  let pageCount: number | undefined;
  try {
    if (kind === "txt") raw = await file.text();
    else if (kind === "docx") {
      const buf = await file.arrayBuffer();
      raw = appendLinks(await extractDocxText(buf), await extractDocxLinks(buf).catch(() => []));
    }
    else ({ text: raw, pageCount } = await readPdfText(await file.arrayBuffer()));
  } catch {
    throw new ExtractError("read_failed");
  }
  return { ...finalizeText(raw, kind), pageCount };
}

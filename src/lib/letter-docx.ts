import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  ImageRun,
  Packer,
  Paragraph,
  TextRun,
  type IParagraphOptions,
  type ParagraphChild,
} from "docx";
import type { CoverLetterTemplateId, CVTheme } from "@/types/cv";
import { cssColorToHex } from "@/lib/cv-docx";
import { displayUrl, linkHref, type LetterContent } from "@/lib/letter-content";

/**
 * Export DOCX de la lettre de motivation : mêmes textes que le PDF
 * (`letterContent`), police et couleur d'accent du thème du CV, signature
 * manuscrite incluse. Généré dans le navigateur (la signature ne quitte pas
 * l'appareil).
 */

export interface LetterSignatureImage {
  data: Uint8Array;
  type: "png" | "jpg";
  width: number;
  height: number;
}

const MUTED = "6B7280";
/** Largeur max de la signature dans le document (px ≈ pt à 96 dpi). */
const SIGNATURE_MAX_W = 150;
const SIGNATURE_MAX_H = 60;

function fontFor(theme: CVTheme | undefined, template: CoverLetterTemplateId): string {
  if (template === "folio") return "Georgia";
  switch (theme?.fontFamily) {
    case "merriweather":
      return "Merriweather";
    case "lato":
      return "Lato";
    case "serif":
      return "Georgia";
    default:
      return "Calibri";
  }
}

export function buildLetterDocx(
  c: LetterContent,
  opts: { theme?: CVTheme; template?: CoverLetterTemplateId; signature?: LetterSignatureImage; title: string; locale: string },
): Document {
  const template = opts.template ?? "classic";
  const font = fontFor(opts.theme, template);
  const text = cssColorToHex(opts.theme?.textColor) ?? "000000";
  const accent = cssColorToHex(opts.theme?.primaryColor) ?? text;
  const size = 22; // 11 pt, comme le PDF
  const run = (t: string, extra: Partial<{ bold: boolean; italics: boolean; color: string; size: number }> = {}) =>
    new TextRun({ text: t, font, size, color: text, ...extra });
  const para = (children: ParagraphChild[], o: Omit<IParagraphOptions, "children"> = {}) =>
    new Paragraph({ children, spacing: { after: 0, line: 276 }, ...o });
  const line = (t: string, o: Omit<IParagraphOptions, "children"> = {}, extra = {}) => (t ? [para([run(t, extra)], o)] : []);

  const children: Paragraph[] = [];

  // Expéditeur
  children.push(para([run(c.sender.name, { bold: true, size: 32, color: accent })], { spacing: { after: 60 } }));
  children.push(...line(c.sender.role, {}, { color: MUTED }));
  children.push(...line(c.sender.contact, {}, { color: MUTED }));
  children.push(...line(c.sender.location, {}, { color: MUTED }));
  if (c.sender.links.length) {
    const linkRuns: ParagraphChild[] = [];
    c.sender.links.forEach((url, i) => {
      if (i > 0) linkRuns.push(run(" • ", { color: MUTED }));
      const href = linkHref(url);
      const label = run(displayUrl(url), { color: MUTED });
      linkRuns.push(href ? new ExternalHyperlink({ link: href, children: [label] }) : label);
    });
    children.push(para(linkRuns));
  }
  // Filet sous l'en-tête (comme le PDF)
  children.push(new Paragraph({ children: [], spacing: { after: 360 }, border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: accent, space: 6 } } }));

  // Destinataire puis date (à droite, sauf composition « Tribune »)
  children.push(...line(c.recipient.name, {}, { bold: true }));
  children.push(...line(c.recipient.company, {}, { bold: true }));
  children.push(...line(c.recipient.address));
  children.push(
    para([run(c.date)], {
      alignment: template === "modern" ? AlignmentType.LEFT : AlignmentType.RIGHT,
      spacing: { before: 240, after: 360 },
    }),
  );

  // Objet, formule d'appel, corps
  children.push(...line(c.subject, { spacing: { after: 300 } }, { bold: true }));
  children.push(...line(c.salutation, { spacing: { after: 240 } }));
  for (const p of c.paragraphs) {
    children.push(para([run(p)], { alignment: AlignmentType.JUSTIFIED, spacing: { after: 200, line: 300 } }));
  }

  // Formule de politesse, signature, nom
  children.push(...line(c.signOff, { spacing: { before: 200, after: opts.signature ? 80 : 480 }, keepNext: true }));
  if (opts.signature) {
    const s = opts.signature;
    const scale = Math.min(SIGNATURE_MAX_W / s.width, SIGNATURE_MAX_H / s.height, 1);
    children.push(
      new Paragraph({
        keepNext: true,
        children: [new ImageRun({ type: s.type, data: s.data, transformation: { width: Math.round(s.width * scale), height: Math.round(s.height * scale) } })],
      }),
    );
  }
  children.push(...line(c.sender.name, {}, { bold: true }));

  return new Document({
    creator: c.sender.name || "Kompyle",
    title: opts.title,
    description: c.subject || opts.title,
    styles: { default: { document: { run: { font, size } } } },
    sections: [
      {
        // A4, marges de 2 cm (1 cm = 567 twips) comme le PDF.
        properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } },
        children,
      },
    ],
  });
}

export function letterToDocxBlob(...args: Parameters<typeof buildLetterDocx>): Promise<Blob> {
  return Packer.toBlob(buildLetterDocx(...args));
}

/** Décode la signature (data URL PNG/JPEG) pour l'insérer dans le DOCX. */
export async function loadSignatureImage(dataUrl?: string): Promise<LetterSignatureImage | undefined> {
  const m = dataUrl?.match(/^data:image\/(png|jpe?g);base64,(.+)$/i);
  if (!m || !dataUrl) return undefined;
  const bytes = Uint8Array.from(atob(m[2]), (ch) => ch.charCodeAt(0));
  const dims = await new Promise<{ width: number; height: number }>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = reject;
    img.src = dataUrl;
  });
  return { data: bytes, type: m[1].toLowerCase() === "png" ? "png" : "jpg", ...dims };
}

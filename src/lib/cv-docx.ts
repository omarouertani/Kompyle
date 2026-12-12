import {
  BorderStyle,
  Document,
  ExternalHyperlink,
  Packer,
  Paragraph,
  TextRun,
  type IParagraphOptions,
  type ParagraphChild,
} from "docx";
import type { CVData, CVTextStyleRole } from "@/types/cv";
import { docxTextStyle } from "@/lib/cv-text-styles";
import { getPageDims } from "@/lib/page-size";
import { getSectionLabel } from "@/lib/cv-layout";
import { cvDocText, cvLanguage } from "@/lib/cv-i18n";
import { buildExportModel, exportHeaderContact, type CVExportModel } from "@/lib/cv-export-model";
import { parseInlineHtml, type RichTextRun } from "@/utils/inline-html";
import { stripHtml } from "@/utils/strip-html";

/**
 * Export DOCX du CV (C11) : mise en page simple à une colonne, dans le même
 * ordre de lecture que l'export texte (les ATS lisent mieux une colonne), sans
 * reproduire le canvas absolu. Le gras, l'italique, le souligné, le barré, la
 * couleur, la taille et les liens des champs riches viennent de
 * `parseInlineHtml`, comme dans le PDF.
 */

const MUTED = "6B7280";

/** Couleur CSS (#rgb, #rrggbb, rgb()) → hexadécimal Word sans « # ». */
export function cssColorToHex(c?: string): string | undefined {
  if (!c) return undefined;
  const v = c.trim().toLowerCase();
  let m = /^#([0-9a-f]{3})$/.exec(v);
  if (m) return m[1].split("").map((x) => x + x).join("").toUpperCase();
  m = /^#([0-9a-f]{6})$/.exec(v);
  if (m) return m[1].toUpperCase();
  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(v);
  if (rgb) return rgb.slice(1, 4).map((n) => Math.min(255, Number(n)).toString(16).padStart(2, "0")).join("").toUpperCase();
  return undefined;
}

const plain = (s?: string): string => stripHtml(s ?? "").trim();

interface RunBase {
  font: string;
  size: number; // demi-points
  bold?: boolean;
  italics?: boolean;
  color?: string;
  allCaps?: boolean;
}

/** Base run with a CV style applied (Word subset; inline formatting still wins). */
const styled = (base: RunBase, data: CVData, role: CVTextStyleRole): RunBase => ({ ...base, ...docxTextStyle(data.layout?.theme, role) });

/** Un run du parseur → TextRun(s) Word ; les « \n » deviennent des sauts de ligne. */
function toTextRuns(run: RichTextRun, base: RunBase): TextRun[] {
  const st = run.style ?? {};
  const deco = st.textDecoration ?? "";
  const parts = run.text.split("\n");
  return parts.map(
    (text, i) =>
      new TextRun({
        text,
        break: i > 0 ? 1 : undefined,
        font: base.font,
        size: st.fontSize ? Math.round(st.fontSize * 2) : base.size,
        // Word has no 600 face for Calibri: semibold is exported as bold.
        bold: st.fontWeight ? st.fontWeight !== "normal" : base.bold,
        italics: st.fontStyle ? st.fontStyle === "italic" : base.italics,
        underline: deco.includes("underline") || st.href ? {} : undefined,
        strike: deco.includes("line-through") || undefined,
        color: cssColorToHex(st.color) ?? (st.href ? "1D4ED8" : base.color),
        allCaps: base.allCaps,
      }),
  );
}

/** Texte riche (HTML inline de l'éditeur) → enfants de paragraphe. */
function richChildren(html: string | undefined, base: RunBase): ParagraphChild[] {
  const out: ParagraphChild[] = [];
  for (const run of parseInlineHtml(html ?? "")) {
    const runs = toTextRuns(run, base);
    const href = run.style?.href;
    if (href) out.push(new ExternalHyperlink({ link: href, children: runs }));
    else out.push(...runs);
  }
  return out;
}

/** Retire les sauts de ligne de fin (un </li> final en ajoute un). */
function trimTrailingBreaks(html: string): string {
  return html.replace(/(<br\s*\/?>|\s)+$/i, "");
}

function para(children: ParagraphChild[], opts: Omit<IParagraphOptions, "children"> = {}): Paragraph {
  return new Paragraph({ spacing: { after: 60 }, ...opts, children });
}

/** Paragraphe riche ; vide si le champ n'a pas de texte. */
function richPara(html: string | undefined, base: RunBase, opts?: Omit<IParagraphOptions, "children">): Paragraph[] {
  if (!plain(html)) return [];
  return [para(richChildren(trimTrailingBreaks(html ?? ""), base), opts)];
}

/** Ligne « Titre — Organisation » en gras + date grisée à la ligne. */
function entryHeader(main: string[], date: string | undefined, base: RunBase, roles?: { title?: RunBase; date?: RunBase }): Paragraph[] {
  const children: ParagraphChild[] = [];
  main.filter((m) => plain(m)).forEach((m, i) => {
    if (i > 0) children.push(new TextRun({ text: " — ", font: base.font, size: base.size, bold: true }));
    children.push(...richChildren(m, i === 0 && roles?.title ? { bold: true, ...roles.title } : { ...base, bold: true }));
  });
  const out = children.length ? [para(children, { spacing: { before: 100, after: 20 }, keepNext: true })] : [];
  const d = { italics: true, color: MUTED, ...(roles?.date ?? {}) };
  if (plain(date)) out.push(para([new TextRun({ text: plain(date), font: base.font, size: base.size - 2, italics: d.italics, color: d.color, bold: d.bold, allCaps: d.allCaps })], { spacing: { after: 40 }, keepNext: true }));
  return out;
}

function sectionParagraphs(id: string, data: CVData, base: RunBase, model?: CVExportModel): Paragraph[] {
  const pi = data.personalInfo;
  switch (id) {
    case "summary":
      return richPara(pi.summary, styled(base, data, "body"));
    case "contact":
      if (model?.contactHidden) return [];
      return [pi.email, pi.phone, pi.location, pi.linkedin, pi.portfolio].flatMap((v) => richPara(v, base, { spacing: { after: 20 } }));
    case "experience":
      return data.experiences.flatMap((e) => [
        ...entryHeader([e.title, e.org], e.date, base, { title: styled(base, data, "jobTitle"), date: docxTextStyle(data.layout?.theme, "date") as RunBase }),
        ...e.bullets.flatMap((b) => richPara(b, styled(base, data, "body"), { bullet: { level: 0 }, spacing: { after: 20 } })),
      ]);
    case "projects":
      return data.projects.flatMap((p) => [
        ...entryHeader([p.title], undefined, base),
        ...richPara(p.description, styled(base, data, "body")),
        ...(plain(p.stack)
          ? [para([new TextRun({ text: cvDocText(cvLanguage(data)).stack, font: base.font, size: base.size, bold: true }), ...richChildren(p.stack, base)])]
          : []),
      ]);
    case "skills":
      return data.skills
        .filter((s) => plain(s.category) || plain(s.items))
        .map((s) =>
          para([
            ...(plain(s.category) ? [...richChildren(s.category, { ...base, bold: true }), new TextRun({ text: " : ", font: base.font, size: base.size, bold: true })] : []),
            ...richChildren(s.items, base),
          ], { spacing: { after: 20 } }),
        );
    case "languages":
      return data.spokenLanguages.flatMap((l) => richPara(l, base, { spacing: { after: 20 } }));
    case "education":
      return data.education.flatMap((e) => entryHeader([e.degree, e.institution], e.date, base));
    case "certifications":
      return richPara(pi.certifications, base);
    case "interests":
      return richPara(pi.interests, base);
    default:
      if (id.startsWith("custom_")) {
        const cs = data.customSections?.find((c) => `custom_${c.id}` === id);
        return richPara(cs?.content, styled(base, data, "body"));
      }
      return [];
  }
}

/** Paragraphes du document Word, dans l'ordre de `buildExportModel`. */
export function cvDocxParagraphs(source: CVData, model: CVExportModel = buildExportModel(source)): Paragraph[] {
  const data = model.data;
  const theme = data.layout?.theme ?? {};
  const base = docxBase(data);
  const accent = cssColorToHex(theme.primaryColor) ?? "1F2937";
  const pi = data.personalInfo;

  const children: Paragraph[] = [];
  if (model.header.name && plain(pi.name)) {
    children.push(para(richChildren(pi.name, { ...base, size: 40, bold: true, color: accent }), { spacing: { after: 40 } }));
  }
  if (model.header.role) children.push(...richPara(pi.role, { ...base, size: base.size + 6 }, { spacing: { after: 40 } }));
  children.push(...richPara(exportHeaderContact(model, source), base));
  if (model.header.techLine) children.push(...richPara(pi.techLine, { ...base, color: MUTED }, { spacing: { after: 120 } }));

  for (const block of model.blocks) {
    if (block.kind === "free") {
      children.push(...richPara(block.html, base));
      continue;
    }
    const body = sectionParagraphs(block.id, data, base, model);
    if (!body.length) continue;
    if (block.showTitle) {
      children.push(
        new Paragraph({
          spacing: { before: (theme.sectionMargin ?? 12) * 20, after: 80 },
          keepNext: true,
          border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: accent, space: 2 } },
          children: [(() => {
            const h = docxTextStyle(theme, "sectionHeading");
            const label = plain(getSectionLabel(block.id, data));
            return new TextRun({
              text: h.allCaps === false ? label : label.toUpperCase(),
              font: base.font,
              size: Math.round((theme.textStyles?.sectionHeading?.size ?? theme.headingSize ?? (base.size / 2 + 2)) * 2),
              bold: h.bold ?? true,
              italics: h.italics,
              color: h.color ?? accent,
            });
          })()],
        }),
      );
    }
    children.push(...body);
  }
  return children;
}

function docxBase(data: CVData): RunBase {
  const theme = data.layout?.theme ?? {};
  const families = {
    sans: "Calibri", serif: "Times New Roman", mono: "Courier New", modern: "Inter",
    lato: "Lato", montserrat: "Montserrat", poppins: "Poppins", opensans: "Open Sans",
    sourcesans: "Source Sans 3", merriweather: "Merriweather", playfair: "Playfair Display", georgia: "Georgia",
  };
  const font = families[theme.fontFamily ?? "sans"] ?? "Calibri";
  return { font, size: Math.round((theme.fontSize ?? 10.5) * 2), color: cssColorToHex(theme.textColor) };
}

/** Construit le document Word du CV (contenu visible seulement). */
export function buildCvDocx(data: CVData): Document {
  const page = getPageDims(data.layout);
  const base = docxBase(data);
  const pi = data.personalInfo;
  const children = cvDocxParagraphs(data);

  return new Document({
    creator: plain(pi.name) || "Kompyle",
    title: [plain(pi.name), plain(pi.role)].filter(Boolean).join(" — ") || "CV",
    description: "CV",
    styles: { default: { document: { run: { font: base.font, size: base.size } } } },
    sections: [
      {
        // Marges de 1,8 cm (1 cm = 567 twips).
        properties: { page: { size: { width: Math.round(page.widthPt * 20), height: Math.round(page.heightPt * 20) }, margin: { top: 1020, bottom: 1020, left: 1020, right: 1020 } } },
        children,
      },
    ],
  });
}

export async function cvToDocxBuffer(data: CVData): Promise<Buffer> {
  return Packer.toBuffer(buildCvDocx(data));
}


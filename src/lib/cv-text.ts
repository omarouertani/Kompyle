import type { CVData } from "@/types/cv";
import { defaultLayout, getSectionLabel } from "@/lib/cv-layout";
import { buildExportModel, exportHeaderContact, placedSectionIds, type CVExportModel } from "@/lib/cv-export-model";
import { stripHtml } from "@/utils/strip-html";

/**
 * Export texte brut du CV (C11) : une seule colonne, dans l'ordre de lecture
 * de `buildExportModel` (en-tête, sections page par page, zones de texte
 * libres à leur place), sans mise en forme ni objets décoratifs. Le contenu
 * masqué (calques, sections retirées) n'y figure jamais.
 */

const clean = (s?: string): string =>
  stripHtml(s ?? "")
    .replace(/ /g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

const lines = (...parts: Array<string | undefined>): string => parts.map(clean).filter(Boolean).join("\n");

export function sectionBody(id: string, data: CVData, model?: CVExportModel): string {
  const pi = data.personalInfo;
  switch (id) {
    case "summary":
      return clean(pi.summary);
    case "contact":
      return model?.contactHidden ? "" : lines(pi.email, pi.phone, pi.location, pi.linkedin, pi.portfolio);
    case "experience":
      return data.experiences
        .map((e) =>
          lines(
            [clean(e.title), clean(e.org)].filter(Boolean).join(" — "),
            e.date,
            ...e.bullets.map((b) => (clean(b) ? `- ${clean(b)}` : "")),
          ),
        )
        .filter(Boolean)
        .join("\n\n");
    case "projects":
      return data.projects
        .map((p) => lines(p.title, p.description, p.stack ? `Stack : ${clean(p.stack)}` : ""))
        .filter(Boolean)
        .join("\n\n");
    case "skills":
      return data.skills
        .map((s) => [clean(s.category), clean(s.items)].filter(Boolean).join(" : "))
        .filter(Boolean)
        .join("\n");
    case "languages":
      return data.spokenLanguages.map(clean).filter(Boolean).join("\n");
    case "education":
      return data.education
        .map((e) => lines([clean(e.degree), clean(e.institution)].filter(Boolean).join(" — "), e.date))
        .filter(Boolean)
        .join("\n\n");
    case "certifications":
      return clean(pi.certifications);
    case "interests":
      return clean(pi.interests);
    default:
      if (id.startsWith("custom_")) {
        const cs = data.customSections?.find((c) => `custom_${c.id}` === id);
        return clean(cs?.content);
      }
      return "";
  }
}

/**
 * Sections du CV placées sur une page, dans l'ordre de lecture d'une seule
 * colonne (pour chaque page : colonne principale puis colonne latérale).
 */
export function readingOrderSectionIds(data: CVData): string[] {
  return placedSectionIds(data.layout ?? defaultLayout());
}

/** Single-column layouts carry contact details in the first body paragraph. */
export function headerContact(data: CVData): string {
  return exportHeaderContact(buildExportModel(data), data);
}

/** One entry of the text projection (also used by the export preview). */
export interface TextExportPart {
  kind: "header" | "section" | "free";
  id: string;
  /** Section heading as the CV prints it (absent when hidden, and for header/free text). */
  title?: string;
  body: string;
  /** Plain-text rendering (TXT file). */
  text: string;
}

export function cvToTextParts(source: CVData, model: CVExportModel = buildExportModel(source)): TextExportPart[] {
  const data = model.data;
  const pi = data.personalInfo;
  const out: TextExportPart[] = [];
  const header = lines(
    model.header.name ? pi.name : "",
    model.header.role ? pi.role : "",
    exportHeaderContact(model, source),
    model.header.techLine ? pi.techLine : "",
  );
  if (header) out.push({ kind: "header", id: "header", body: header, text: header });

  for (const block of model.blocks) {
    if (block.kind === "free") {
      const text = clean(block.html);
      if (text) out.push({ kind: "free", id: block.id, body: text, text });
      continue;
    }
    const body = sectionBody(block.id, data, model);
    if (!body) continue;
    if (!block.showTitle) {
      out.push({ kind: "section", id: block.id, body, text: body });
      continue;
    }
    const label = clean(getSectionLabel(block.id, data));
    const title = label.toUpperCase();
    out.push({ kind: "section", id: block.id, title: label, body, text: `${title}\n${"-".repeat(Math.min(title.length, 40))}\n${body}` });
  }
  return out;
}

export function cvToPlainText(data: CVData): string {
  return cvToTextParts(data).map((p) => p.text).join("\n\n") + "\n";
}

import { v4 as uuidv4 } from "uuid";
import type { CVData, CVLang, LayoutPage } from "@/types/cv";
import { ALL_SECTION_IDS, dedupePages, defaultLayout, emptyLayoutPage } from "@/lib/cv-layout";
import { cvDocText, cvLanguage } from "@/lib/cv-i18n";

/** CEFR levels offered when adding a language (labels: CVDocument.language_levels). */
export const LANGUAGE_LEVELS = ["native", "c2", "c1", "b2", "b1", "a2", "a1"] as const;
export type LanguageLevel = (typeof LANGUAGE_LEVELS)[number];

/** Sections whose first entry is typed in the Sections menu before showing them. */
export type PromptedSection = "languages" | "certifications" | "interests";
export const isPromptedSection = (id: string): id is PromptedSection =>
  id === "languages" || id === "certifications" || id === "interests";

/** List sections that receive one blank, editable item when shown empty. */
export const LIST_SECTIONS = {
  experience: "experiences",
  projects: "projects",
  education: "education",
  skills: "skills",
} as const;
export type ListSection = keyof typeof LIST_SECTIONS;
export const isListSection = (id: string): id is ListSection => Object.hasOwn(LIST_SECTIONS, id);
export const ADD_ENTRY_LABEL = {
  experience: "add_experience", projects: "add_project", education: "add_education", skills: "add_skill",
} as const satisfies Record<ListSection, string>;

const SIDEBAR_SECTIONS = new Set(["contact", "skills", "languages", "education", "certifications", "interests"]);

/** A hidden section should appear where the Sections panel would restore it. */
export function revealSection(data: CVData, id: string): CVData {
  const layout = data.layout ?? defaultLayout();
  const pages = layout.pages.length ? layout.pages : [emptyLayoutPage()];
  if (pages.some(page => page.main.includes(id) || page.sidebar.includes(id))) return data;
  const sidebar = SIDEBAR_SECTIONS.has(id) && pages.some(page => page.sidebar.length);
  return { ...data, layout: { ...layout, pages: dedupePages(insertSectionInOrder(pages, id, sidebar)) } };
}

export function addListEntry(data: CVData, id: ListSection) {
  return revealSection(withFirstEntry(data, id), id);
}

/** Blank item of a list section: empty fields show hints on the canvas and stay out of the PDF. */
export function blankSectionItem(data: CVData, section: ListSection) {
  const doc = cvDocText(cvLanguage(data));
  const id = uuidv4();
  return {
    experience: { id, title: "", org: "", date: "", bullets: [doc.new_bullet] },
    projects: { id, title: "", description: "", stack: "" },
    education: { id, degree: "", institution: "", date: "" },
    skills: { id, category: "", items: doc.new_skill },
  }[section];
}

/** True when showing the section would print only its title. */
export function isSectionEmpty(data: CVData, id: string): boolean {
  const info = data.personalInfo;
  switch (id) {
    case "languages": return !data.spokenLanguages.some((l) => l.trim());
    case "certifications": return !info.certifications?.trim();
    case "interests": return !info.interests?.trim();
    case "summary": return false;
    default: return isListSection(id) ? (data[LIST_SECTIONS[id]] as unknown[]).length === 0 : false;
  }
}

/** "Anglais (Courant – C1)": same shape as the sample CV and imports. */
export function formatLanguage(lang: CVLang, name: string, level: LanguageLevel): string {
  return `${name.trim()} (${cvDocText(lang).language_levels[level]})`;
}

/** Common languages, named in the CV's language (no hard-coded labels). */
export function languageSuggestions(lang: CVLang): string[] {
  const codes = ["fr", "en", "ar", "es", "de", "it", "pt", "nl", "zh", "ja", "ru", "tr"];
  const names = new Intl.DisplayNames([lang], { type: "language" });
  return codes.map((c) => {
    const n = names.of(c) ?? c;
    return n.charAt(0).toLocaleUpperCase(lang) + n.slice(1);
  });
}

/** Adds the first entry of a section (blank item for list sections). */
export function withFirstEntry(data: CVData, id: string, text = ""): CVData {
  if (id === "languages") return { ...data, spokenLanguages: [...data.spokenLanguages.filter((l) => l.trim()), text] };
  if (id === "certifications" || id === "interests") {
    return { ...data, personalInfo: { ...data.personalInfo, [id]: text } };
  }
  if (isListSection(id)) {
    const key = LIST_SECTIONS[id];
    return { ...data, [key]: [...(data[key] as object[]), blankSectionItem(data, id)] };
  }
  return data;
}

/**
 * Shows a section at its natural place: right before the next visible section
 * of the standard CV order (same page and column), else after the last one.
 * The canvas then re-stacks the blocks from their measured heights.
 */
export function insertSectionInOrder(pages: LayoutPage[], id: string, toSidebar: boolean): LayoutPage[] {
  const next = pages.map((p) => ({ ...p, main: [...p.main], sidebar: [...p.sidebar] }));
  const column = toSidebar ? "sidebar" : "main";
  const order = ALL_SECTION_IDS as readonly string[];
  const rank = (s: string) => (order.includes(s) ? order.indexOf(s) : order.length);
  const myRank = rank(id);
  for (const page of next) {
    const at = page[column].findIndex((s) => rank(s) > myRank);
    if (at >= 0) {
      page[column].splice(at, 0, id);
      return next;
    }
  }
  const last = [...next].reverse().find((p) => p[column].length > 0) ?? next[0];
  last[column].push(id);
  return next;
}

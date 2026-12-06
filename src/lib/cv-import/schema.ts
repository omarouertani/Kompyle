import { z } from "zod";
import type { AIProvider, CVData } from "@/types/cv";

/**
 * Schéma de la réponse de l'IA pour l'IMPORT d'un CV.
 *
 * Plus tolérant que `resumeSchema` (adaptation) : un vrai CV peut n'avoir ni
 * formation ni projet, et les modèles renvoient souvent `null`, un nombre
 * (« 2020 ») ou un tableau là où le modèle attend une chaîne. On accepte ces
 * écarts de FORME (convertis), mais une réponse qui n'est pas un objet JSON
 * avec ces sections reste rejetée → relance auto-correctrice.
 */

/** Chaîne tolérante : null/undefined → "", nombre → texte, tableau → jointure. */
const text = z.preprocess((v) => {
  if (v === null || v === undefined) return "";
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return v.filter((x) => typeof x === "string" || typeof x === "number").join(", ");
  return v;
}, z.string());

/** Tableau tolérant : null/undefined → [], valeur seule → [valeur]. */
function list<T extends z.ZodTypeAny>(item: T) {
  return z.preprocess((v) => (v === null || v === undefined ? [] : Array.isArray(v) ? v : [v]), z.array(item));
}

/** Objet tolérant : null/undefined → {}. */
function obj<T extends z.ZodRawShape>(shape: T) {
  return z.preprocess((v) => (v === null || v === undefined ? {} : v), z.object(shape));
}

/** Langue : chaîne, ou objet { language, level } aplati en « Langue (niveau) ». */
const language = z.preprocess((v) => {
  if (v && typeof v === "object" && !Array.isArray(v)) {
    const o = v as Record<string, unknown>;
    const name = String(o.language ?? o.name ?? "").trim();
    const level = String(o.level ?? o.proficiency ?? "").trim();
    return level ? `${name} (${level})` : name;
  }
  return v;
}, text);

export const importedCvSchema = z.object({
  personalInfo: obj({
    name: text,
    role: text,
    techLine: text,
    email: text,
    phone: text,
    location: text,
    linkedin: text,
    portfolio: text,
    summary: text,
    birthDate: text,
    certifications: text,
    interests: text,
  }),
  skills: list(obj({ category: text, items: text })),
  spokenLanguages: list(language),
  education: list(obj({ degree: text, institution: text, date: text })),
  experiences: list(obj({ title: text, org: text, date: text, bullets: list(text) })),
  projects: list(obj({ title: text, description: text, stack: text })),
  customSections: list(obj({ title: text, content: text })),
});

export type ImportedCVRaw = z.infer<typeof importedCvSchema>;

/** CV importé, prêt à être appliqué (sans mise en page : elle reste celle de l'utilisateur). */
export type ImportedCV = Omit<CVData, "layout">;

/** Codes d'avertissement affichés sur l'écran de vérification (namespace CVImport). */
export type ImportWarning =
  | "missing_name"
  | "missing_email"
  | "missing_phone"
  | "no_experience"
  | "no_education"
  | "no_skills"
  | "experience_dates"
  /** Des lignes du CV source n'ont été reprises nulle part : à vérifier. */
  | "partial";

/** Garde-fous de volume : au-delà, c'est du bruit (texte mal découpé). */
const MAX_ITEMS = 40;
const MAX_BULLETS = 20;

/** Remove markup from imported plain text and discard unmatched opening brackets. */
function removeMarkup(text: string): string {
  let plain = "";
  let start = 0;
  for (let open = text.indexOf("<"); open !== -1; open = text.indexOf("<", start)) {
    plain += text.slice(start, open);
    const close = text.indexOf(">", open + 1);
    if (close === -1) return plain + text.slice(open + 1).replaceAll("<", "");
    start = close + 1;
  }
  return plain + text.slice(start);
}

/** Texte propre : balises retirées, espaces normalisés (sauts de ligne gardés).
 *  Pour les contenus libres (sections libres), où les lignes ont un sens. */
function block(s: string): string {
  return removeMarkup(s)
    .replace(/[^\S\n]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Champ d'une seule ligne (nom, poste, entreprise, dates, puce…) : un retour à
 *  la ligne n'y vient que du découpage du PDF → espace. */
function line(s: string): string {
  return block(s).replace(/\s*\n\s*/g, " ");
}

/** Paragraphe (résumé, description) : les retours simples viennent du retour
 *  automatique du PDF → espace ; une ligne vide (vrai paragraphe) → un retour. */
function para(s: string): string {
  return block(s).replace(/([^\n])\n(?!\n)/g, "$1 ").replace(/\n{2,}/g, "\n");
}

/** Puce sans son marqueur (•, -, *, ▪…) : le modèle de CV dessine déjà les puces. */
function cleanBullet(s: string): string {
  return line(s).replace(/^[•\-*▪◦●·–—]\s*/, "").trim();
}

const newId = (): string => crypto.randomUUID();

/**
 * Normalise la réponse validée : nettoyage, éléments vides retirés, ids neufs,
 * volumes bornés. Ne renvoie AUCUNE donnée du CV courant (remplacement complet).
 */
export function normalizeImportedCV(raw: ImportedCVRaw): ImportedCV {
  const pi = raw.personalInfo;
  const opt = (s: string) => {
    const c = line(s);
    return c ? c : undefined;
  };
  return {
    personalInfo: {
      name: line(pi.name),
      role: line(pi.role),
      techLine: line(pi.techLine),
      email: line(pi.email).replace(/^mailto:/i, ""),
      phone: line(pi.phone),
      location: line(pi.location),
      linkedin: line(pi.linkedin).replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, ""),
      portfolio: opt(pi.portfolio)?.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, ""),
      summary: para(pi.summary),
      birthDate: opt(pi.birthDate),
      certifications: opt(pi.certifications),
      interests: opt(pi.interests),
    },
    skills: raw.skills
      .map((s) => ({ id: newId(), category: line(s.category), items: line(s.items) }))
      .filter((s) => s.items)
      .slice(0, MAX_ITEMS),
    spokenLanguages: raw.spokenLanguages.map(line).filter(Boolean).slice(0, MAX_ITEMS),
    education: raw.education
      .map((e) => ({ id: newId(), degree: line(e.degree), institution: line(e.institution), date: line(e.date) }))
      .filter((e) => e.degree || e.institution)
      .slice(0, MAX_ITEMS),
    experiences: raw.experiences
      .map((e) => ({
        id: newId(),
        title: line(e.title),
        org: line(e.org),
        date: line(e.date),
        bullets: e.bullets.map(cleanBullet).filter(Boolean).slice(0, MAX_BULLETS),
      }))
      .filter((e) => e.title || e.org || e.bullets.length > 0)
      .slice(0, MAX_ITEMS),
    projects: raw.projects
      .map((p) => ({ id: newId(), title: line(p.title), description: para(p.description), stack: opt(p.stack) }))
      .filter((p) => p.title || p.description)
      .slice(0, MAX_ITEMS),
    customSections: raw.customSections
      .map((c) => ({ id: newId(), title: line(c.title), content: block(c.content) }))
      .filter((c) => c.content)
      .slice(0, MAX_ITEMS),
  };
}

/** Template filler a model copies from a blank CV model ("Your Name", "Job Title", "N/A"…). */
const PLACEHOLDERS = new Set([
  "n/a", "na", "none", "null", "aucun", "aucune", "néant", "tbd", "todo", "xxx", "...", "…", "-", "–", "—",
  "your name", "full name", "name", "nom", "prénom nom", "nom prénom", "votre nom",
  "job title", "your job title", "position", "title", "intitulé du poste", "poste", "titre",
  "company", "company name", "employer", "entreprise", "nom de l'entreprise", "employeur",
  "degree", "diploma", "diplôme", "school", "école", "university", "université", "institution", "établissement",
  "dates", "date", "start date - end date", "date de début - date de fin", "city, country", "ville, pays",
  "skill", "skills", "skill 1", "compétence", "compétences", "description", "project", "projet", "project title",
]);

/** Text that carries real information (not empty, not a template placeholder). */
export function isMeaningfulText(value: string | undefined): boolean {
  const v = (value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!/[\p{L}\p{N}]/u.test(v)) return false;
  if (/^[[<{(].*[\]>})]$/.test(v)) return false; // "[Your Name]", "<company>"
  if (v.startsWith("lorem ipsum")) return false;
  return !PLACEHOLDERS.has(v.replace(/[.:;,]+$/, ""));
}

/**
 * True when the extraction found nothing that makes a CV. Every content section
 * counts (education, skills, projects, certifications, languages, volunteering
 * and other custom sections, summary, experience): a student without any
 * professional experience is a valid CV. Contact details alone, empty values
 * and template placeholders do not count.
 */
export function isEmptyImport(cv: ImportedCV): boolean {
  const pi = cv.personalInfo;
  const some = <T,>(list: T[] | undefined, fields: (item: T) => (string | undefined)[]) =>
    (list ?? []).some((item) => fields(item).some(isMeaningfulText));
  const hasContent =
    isMeaningfulText(pi.summary) ||
    isMeaningfulText(pi.certifications) ||
    some(cv.experiences, (e) => [e.title, e.org, ...e.bullets]) ||
    some(cv.education, (e) => [e.degree, e.institution]) ||
    some(cv.skills, (s) => [s.items]) ||
    some(cv.projects, (p) => [p.title, p.description]) ||
    some(cv.customSections, (c) => [c.content]) ||
    some(cv.spokenLanguages, (l) => [l]);
  return !hasContent;
}

/** Ce qui manque, pour l'écran de vérification. */
export function importWarnings(cv: ImportedCV): ImportWarning[] {
  const w: ImportWarning[] = [];
  if (!cv.personalInfo.name) w.push("missing_name");
  if (!cv.personalInfo.email) w.push("missing_email");
  if (!cv.personalInfo.phone) w.push("missing_phone");
  if (cv.experiences.length === 0) w.push("no_experience");
  else if (cv.experiences.some((e) => !e.date)) w.push("experience_dates");
  if (cv.education.length === 0) w.push("no_education");
  if (cv.skills.length === 0) w.push("no_skills");
  return w;
}

// ─── Contrat de la route /api/import-cv ─────────────────────────────────────

export interface ImportCVRequest {
  text: string;
  provider?: AIProvider;
  model?: string;
  /** Clé API du provider (BYOK). Jamais loggée. */
  apiKey?: string;
}

export interface ImportCVResponse {
  cv: ImportedCV;
  warnings: ImportWarning[];
  provider: AIProvider;
  model: string;
}

/** Codes d'erreur traduits côté client (namespace CVImport). */
export type ImportErrorCode = "rate_limited" | "too_large" | "too_short" | "invalid_request" | "ai_failed" | "invalid_output" | "not_a_cv";

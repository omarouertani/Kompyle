import { z } from "zod";
import type { CVData } from "@/types/cv";

/**
 * Schéma Zod du CV de Kompyle — calqué EXACTEMENT sur l'interface CVData
 * (src/types/cv.ts). Inspiré de l'approche de Reactive Resume (packages/schema) :
 * schémas composables + `.describe()` sur chaque champ (documentation ET, à
 * terme, injectable dans le prompt de l'IA pour un respect strict du format).
 *
 * Validation STRICTE des champs de contenu (on veut détecter si l'IA casse la
 * structure) ; les champs cosmétiques/métadonnées restent optionnels — ils sont
 * de toute façon ré-imposés depuis le CV original par la route /api/adapt-cv.
 */

export const personalInfoSchema = z.object({
  name: z.string().describe("Nom complet du candidat (immuable)."),
  role: z.string().describe("Intitulé de poste (immuable)."),
  techLine: z.string().describe("Ligne de mots-clés techniques (adaptable : réordonner/reformuler)."),
  email: z.string().describe("Email (immuable)."),
  phone: z.string().describe("Téléphone (immuable)."),
  location: z.string().describe("Localisation (immuable)."),
  linkedin: z.string().describe("LinkedIn (immuable)."),
  portfolio: z.string().optional().describe("Portfolio (immuable, optionnel)."),
  summary: z.string().describe("Résumé de profil (adaptable)."),
  photo: z.string().optional().describe("Photo de profil en base64 ou URL (immuable, optionnel)."),
  birthDate: z.string().optional().describe("Date de naissance (immuable, optionnel)."),
  certifications: z.string().optional().describe("Certifications (immuable, optionnel)."),
  interests: z.string().optional().describe("Centres d'intérêt (immuable, optionnel)."),
});

export const skillGroupSchema = z.object({
  id: z.string().optional(),
  category: z.string().describe("Catégorie de compétences (immuable)."),
  items: z.string().describe("Compétences séparées par des virgules (adaptable : réordonner/prioriser)."),
  levels: z
    .record(z.string(), z.number())
    .optional()
    .describe("Niveau 1-5 par compétence (piloté par l'utilisateur, ré-imposé côté serveur)."),
});

export const experienceSchema = z.object({
  id: z.string().optional(),
  forcePageBreak: z.boolean().optional(),
  customMarginBottom: z.number().optional(),
  title: z.string().describe("Intitulé du poste (immuable)."),
  org: z.string().describe("Organisation (immuable)."),
  date: z.string().describe("Période (immuable)."),
  bullets: z
    .array(z.string())
    .describe("Puces d'accomplissements (adaptable : reformuler — sans changer leur nombre)."),
});

export const projectSchema = z.object({
  id: z.string().optional(),
  forcePageBreak: z.boolean().optional(),
  customMarginBottom: z.number().optional(),
  title: z.string().describe("Titre du projet (immuable)."),
  description: z.string().describe("Description du projet (adaptable)."),
  stack: z.string().optional().describe("Stack technique (immuable, optionnel)."),
});

export const educationSchema = z.object({
  id: z.string().optional(),
  forcePageBreak: z.boolean().optional(),
  customMarginBottom: z.number().optional(),
  degree: z.string().describe("Diplôme (immuable)."),
  institution: z.string().describe("Établissement (immuable)."),
  // `date` DOIT figurer dans le schéma : Zod supprime silencieusement les clés
  // inconnues, donc l'omettre faisait DISPARAÎTRE la date de formation à chaque
  // passage par /api/refine-cv (qui ne restaure que l'id, pas la date).
  date: z.string().optional().describe("Période de la formation (immuable, optionnel)."),
});

export const layoutPageSchema = z.object({
  main: z.array(z.string()),
  sidebar: z.array(z.string()),
});

export const cvThemeSchema = z.object({
  primaryColor: z.string().optional(),
  textColor: z.string().optional(),
  sidebarBg: z.string().optional(),
  fontSize: z.number().optional(),
  headingSize: z.number().optional(),
  sectionMargin: z.number().optional(),
  lineHeight: z.number().optional(),
});

export const elementPositionSchema = z.object({
  x: z.number(),
  y: z.number(),
  w: z.number().optional(),
  h: z.number().optional(),
});

export const cvLayoutSchema = z.object({
  sidebarWidth: z.number().optional(),
  pages: z.array(layoutPageSchema),
  theme: cvThemeSchema.optional(),
  absolutePositions: z.record(z.string(), elementPositionSchema).optional(),
  useAbsolutePositioning: z.boolean().optional(),
});

export const resumeSchema = z.object({
  origin: z.enum(["sample", "import"]).optional(),
  personalInfo: personalInfoSchema,
  // Empty sections are legitimate: a student with no experience, a self-taught
  // candidate with no education, a CV without a skills section. Only the shape
  // of the entries present is validated; an AI answer that EMPTIES a non-empty
  // section is caught separately (`emptiedSections`).
  skills: z.array(skillGroupSchema).describe("Groupes de compétences (peut être vide)."),
  spokenLanguages: z.array(z.string()).describe("Langues parlées (immuable)."),
  education: z.array(educationSchema).describe("Formations (peut être vide : autodidacte)."),
  experiences: z.array(experienceSchema).describe("Expériences professionnelles (peut être vide : premier stage)."),
  projects: z.array(projectSchema),
  // Sections libres — pilotées par l'utilisateur, jamais par l'IA.
  customSections: z
    .array(z.object({ id: z.string(), title: z.string(), content: z.string() }))
    .optional(),
  // Mise en page (sections/pages) — pilotée par l'utilisateur, jamais par l'IA.
  layout: cvLayoutSchema.optional(),
});

/** Type inféré du schéma — équivalent à CVData. */
export type ResumeSchema = z.infer<typeof resumeSchema>;

/**
 * Garde de synchronisation au compile-time : si CVData et le schéma Zod
 * divergent (champ ajouté/renommé/retypé d'un seul côté), ces lignes ne
 * compilent plus. Empêche toute dérive silencieuse entre types et validation.
 */
type _SchemaAssignableToCV = ResumeSchema extends CVData ? true : false;
type _CVAssignableToSchema = CVData extends ResumeSchema ? true : false;
const _assertSchemaInSync: [_SchemaAssignableToCV, _CVAssignableToSchema] = [true, true];
void _assertSchemaInSync;

type KeptSections = Pick<CVData, "experiences" | "education" | "skills" | "projects">;

/**
 * Sections that are non-empty in `source` but empty in an AI `output`: the
 * model dropped facts (instead of omitting the key, which is filled back from
 * the source). Callers keep the source section.
 */
export function emptiedSections(output: KeptSections, source: KeptSections): (keyof KeptSections)[] {
  const keys: (keyof KeptSections)[] = ["experiences", "education", "skills", "projects"];
  return keys.filter((k) => (source[k]?.length ?? 0) > 0 && (output[k]?.length ?? 0) === 0);
}

/**
 * Formate les erreurs Zod en messages lisibles « chemin: message » pour les
 * renvoyer proprement dans la réponse de l'API.
 */
export function formatZodIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const path = issue.path.length > 0 ? issue.path.join(".") : "(racine)";
    return `${path}: ${issue.message}`;
  });
}

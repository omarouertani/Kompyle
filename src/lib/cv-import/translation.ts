import type { CVLang } from "@/types/cv";
import type { ImportedCV } from "./schema";
import { enforceExperienceEvidence, experienceGuardContext } from "@/lib/experience-evidence";
import { stripMarkup } from "@/utils/strip-html";

// Only these fields leave the editor. IDs, contact details, employers, schools,
// dates and technology stacks are copied from the source, never from the model.
function mapText(source: ImportedCV, translate: (value: string) => string): ImportedCV {
  const pi = source.personalInfo;
  return {
    ...source,
    personalInfo: {
      ...pi, role: translate(pi.role), techLine: translate(pi.techLine),
      summary: translate(pi.summary), interests: pi.interests && translate(pi.interests),
    },
    skills: source.skills.map((s) => ({ ...s, category: translate(s.category), items: translate(s.items) })),
    spokenLanguages: source.spokenLanguages.map(translate),
    education: source.education.map((e) => ({ ...e, degree: translate(e.degree) })),
    experiences: source.experiences.map((e) => ({ ...e, title: translate(e.title), bullets: e.bullets.map(translate) })),
    projects: source.projects.map((p) => ({ ...p, title: translate(p.title), description: translate(p.description) })),
    customSections: source.customSections?.map((c) => ({ ...c, title: translate(c.title), content: translate(c.content) })),
  };
}

export function translationFields(source: ImportedCV) {
  const fields: string[] = [];
  mapText(source, (value) => {
    if (value.trim()) fields.push(value);
    return value;
  });
  return fields;
}

export function validateTranslation(source: string[], translated: string[]) {
  if (source.length !== translated.length) return null;
  const clean = translated.map((value) => stripMarkup(value).trim());
  const numbers = (s: string) => s.match(/\d+/g)?.join("|");
  if (clean.some((value, i) => !value || numbers(value) !== numbers(source[i]))) return null;
  return clean;
}

export function translatedCopy(source: ImportedCV, target: CVLang, fields: string[]) {
  const clean = validateTranslation(translationFields(source), fields);
  if (!clean || source.language === target) return null;
  let i = 0;
  const copy = mapText(source, (value) => value.trim() ? clean[i++] : value);
  copy.language = target;
  if (enforceExperienceEvidence(copy, source, experienceGuardContext(source)).length) return null;
  return copy;
}

/**
 * Fictional CV fixtures for candidates with little or no professional
 * experience (first internship, projects only, volunteering only, self-taught,
 * no skills section) and an experienced control. Raw shapes cover normalization at the import boundary (sections omitted, null or empty).
 */
import type { ImportedCVRaw } from "../../src/lib/cv-import/schema";

type Raw = Partial<Record<keyof ImportedCVRaw, unknown>> & { personalInfo?: Record<string, unknown> | null };

const info = (over: Record<string, unknown>) => ({
  name: "", role: "", techLine: "", email: "", phone: "", location: "", linkedin: "",
  portfolio: "", summary: "", birthDate: "", certifications: "", interests: "", ...over,
});

export interface Fixture {
  id: string;
  lang: "fr" | "en";
  /** Source text (as extracted from the file or pasted). */
  text: string;
  /** Fields expected from the extracted CV. */
  fields: Raw;
}

/** Jane Doe, student, first internship, experiences: []. */
export const STUDENT_FR: Fixture = {
  id: "student-fr",
  lang: "fr",
  text: `Jane Doe
Étudiante en Licence Informatique
jane.doe@example.com · +33 6 00 00 00 00 · Lyon, France

OBJECTIF
Recherche un stage de 2 mois en analyse de données à partir de juin 2027.

FORMATION
Licence Informatique — Université Exemple, Lyon · 2024 – 2027
Cours : bases de données, statistiques, algorithmique

COMPÉTENCES
SQL, Python, Excel

LANGUES
Français (natif), Anglais (B2)`,
  fields: {
    personalInfo: info({
      name: "Jane Doe", role: "Étudiante en Licence Informatique", email: "jane.doe@example.com",
      phone: "+33 6 00 00 00 00", location: "Lyon, France",
      summary: "Recherche un stage de 2 mois en analyse de données à partir de juin 2027.",
    }),
    skills: [{ category: "Compétences", items: "SQL, Python, Excel" }],
    spokenLanguages: ["Français (natif)", "Anglais (B2)"],
    education: [{ degree: "Licence Informatique", institution: "Université Exemple, Lyon", date: "2024 – 2027" }],
    experiences: [],
    projects: [],
    customSections: [{ title: "Cours", content: "bases de données, statistiques, algorithmique" }],
  },
};

/** Same student in English, empty sections are omitted or null. */
export const STUDENT_EN_NULLS: Fixture = {
  id: "student-en-nulls",
  lang: "en",
  text: `Jane Doe
Computer Science student
jane.doe@example.com · London, UK

OBJECTIVE
Seeking a summer internship in data analysis.

EDUCATION
BSc Computer Science — Example University · 2024 – 2027

SKILLS
SQL, Python`,
  fields: {
    personalInfo: info({ name: "Jane Doe", role: "Computer Science student", email: "jane.doe@example.com", location: "London, UK", summary: "Seeking a summer internship in data analysis." }),
    skills: [{ category: "Skills", items: "SQL, Python" }],
    spokenLanguages: null,
    education: [{ degree: "BSc Computer Science", institution: "Example University", date: "2024 – 2027" }],
    experiences: null,
    // projects and customSections omitted entirely
  },
};

/** Academic projects only: no name line extracted, no education, no experience. */
export const PROJECTS_ONLY_EN: Fixture = {
  id: "projects-only-en",
  lang: "en",
  text: `PROJECTS
Library app — Academic project: a web app to borrow books, built in a team of 3. Stack: SQL, Java.
Weather dashboard — Personal project charting open weather data. Stack: Python.`,
  fields: {
    personalInfo: info({}),
    skills: [],
    spokenLanguages: [],
    education: [],
    experiences: [],
    projects: [
      { title: "Library app", description: "Academic project: a web app to borrow books, built in a team of 3.", stack: "SQL, Java" },
      { title: "Weather dashboard", description: "Personal project charting open weather data.", stack: "Python" },
    ],
    customSections: [],
  },
};

/** Volunteering only, French, no name extracted. */
export const VOLUNTEER_ONLY_FR: Fixture = {
  id: "volunteer-only-fr",
  lang: "fr",
  text: `BÉNÉVOLAT
Association Exemple Solidaire — Animation d'ateliers numériques pour seniors (2025)
Collecte alimentaire — Organisation de la logistique pour 40 bénévoles`,
  fields: {
    personalInfo: info({}),
    skills: [], spokenLanguages: [], education: [], experiences: [], projects: [],
    customSections: [{ title: "Bénévolat", content: "Association Exemple Solidaire — Animation d'ateliers numériques pour seniors (2025)\nCollecte alimentaire — Organisation de la logistique pour 40 bénévoles" }],
  },
};

/** Self-taught: no formal education, certifications + projects. */
export const SELF_TAUGHT_EN: Fixture = {
  id: "self-taught-en",
  lang: "en",
  text: `John Sample
Self-taught web developer · john.sample@example.com
Certifications: Example SQL Fundamentals
Projects: Recipe finder — a React app searching an open recipe API.
Skills: JavaScript, React, SQL`,
  fields: {
    personalInfo: info({ name: "John Sample", role: "Self-taught web developer", email: "john.sample@example.com", certifications: "Example SQL Fundamentals" }),
    skills: [{ category: "Skills", items: "JavaScript, React, SQL" }],
    spokenLanguages: [], education: [], experiences: [],
    projects: [{ title: "Recipe finder", description: "A React app searching an open recipe API.", stack: "React" }],
    customSections: [],
  },
};

/** No skills section at all. */
export const NO_SKILLS_FR: Fixture = {
  id: "no-skills-fr",
  lang: "fr",
  text: `Jane Doe
jane.doe@example.com
FORMATION
BTS SIO — Lycée Exemple, Nantes · 2025 – 2027`,
  fields: {
    personalInfo: info({ name: "Jane Doe", email: "jane.doe@example.com" }),
    skills: [], spokenLanguages: [], experiences: [], projects: [], customSections: [],
    education: [{ degree: "BTS SIO", institution: "Lycée Exemple, Nantes", date: "2025 – 2027" }],
  },
};

/** A completed internship must stay an experience. */
export const COMPLETED_INTERNSHIP_EN: Fixture = {
  id: "completed-internship-en",
  lang: "en",
  text: `Jane Doe
jane.doe@example.com
INTERNSHIPS
Data Analyst Intern — Fictional Corp · Jun 2025 – Aug 2025
- Cleaned sales data with SQL.
EDUCATION
BSc Statistics — Example University · 2023 – 2026`,
  fields: {
    personalInfo: info({ name: "Jane Doe", email: "jane.doe@example.com" }),
    skills: [], spokenLanguages: [], projects: [], customSections: [],
    education: [{ degree: "BSc Statistics", institution: "Example University", date: "2023 – 2026" }],
    experiences: [{ title: "Data Analyst Intern", org: "Fictional Corp", date: "Jun 2025 – Aug 2025", bullets: ["Cleaned sales data with SQL."] }],
  },
};

/** Experienced control. */
export const EXPERIENCED_FR: Fixture = {
  id: "experienced-fr",
  lang: "fr",
  text: `Jane Doe
Développeuse Full-Stack · jane.doe@example.com
EXPÉRIENCES
Développeuse Full-Stack — Exemple SaaS Corp · janv. 2021 – déc. 2024
- Conçu une plateforme SaaS.
FORMATION
Master Informatique — Université Exemple · 2020
COMPÉTENCES
React, Node.js, SQL`,
  fields: {
    personalInfo: info({ name: "Jane Doe", role: "Développeuse Full-Stack", email: "jane.doe@example.com" }),
    skills: [{ category: "Compétences", items: "React, Node.js, SQL" }],
    spokenLanguages: [], projects: [], customSections: [],
    education: [{ degree: "Master Informatique", institution: "Université Exemple", date: "2020" }],
    experiences: [{ title: "Développeuse Full-Stack", org: "Exemple SaaS Corp", date: "janv. 2021 – déc. 2024", bullets: ["Conçu une plateforme SaaS."] }],
  },
};

/** Unrelated text: the model finds nothing (or only placeholders). */
export const UNRELATED_EN: Fixture = {
  id: "unrelated-en",
  lang: "en",
  text: `Pancake recipe: mix 250 g of flour, 3 eggs and half a litre of milk. Rest for one hour, then cook in a hot pan.`,
  fields: { personalInfo: info({}), skills: [], spokenLanguages: [], education: [], experiences: [], projects: [], customSections: [] },
};

export const PLACEHOLDER_EN: Fixture = {
  id: "placeholder-en",
  lang: "en",
  text: `Your Name
Your Job Title
email@example.com
EXPERIENCE
Job Title — Company Name · Dates
EDUCATION
Degree — School`,
  fields: {
    personalInfo: info({ name: "Your Name", role: "Your Job Title", email: "email@example.com" }),
    skills: [{ category: "Skills", items: "N/A" }],
    spokenLanguages: [],
    education: [{ degree: "Degree", institution: "School", date: "" }],
    experiences: [{ title: "Job Title", org: "Company Name", date: "Dates", bullets: [] }],
    projects: [], customSections: [],
  },
};

export const SPARSE_FIXTURES = [STUDENT_FR, STUDENT_EN_NULLS, PROJECTS_ONLY_EN, VOLUNTEER_ONLY_FR, SELF_TAUGHT_EN, NO_SKILLS_FR, COMPLETED_INTERNSHIP_EN, EXPERIENCED_FR];

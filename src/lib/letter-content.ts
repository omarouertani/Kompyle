import type { CoverLetterData, PersonalInfo } from "@/types/cv";
import { normalizeSpaces, stripHtml } from "@/utils/strip-html";

/**
 * Contenu d'une lettre de motivation, indépendant du format de sortie.
 * Le PDF (CoverLetterTemplate), le DOCX (letter-docx) et le texte brut
 * partent de ces mêmes valeurs pour rester identiques.
 */

/** Remplace les placeholders de nom laissés par l'IA ("[Votre nom]",
 *  "[Your Name]"…) par le vrai nom issu du CV. */
export const fillNamePlaceholders = (text: string, name: string): string =>
  name ? text.replace(/\[\s*(votre\s+nom|your\s+name|nom\s+pr[ée]nom|pr[ée]nom\s+nom|name|nom)\s*\]/gi, name) : text;

/** Today's date in the letter's language ("10 novembre 2026", "November 10, 2026"). */
export function defaultLetterDate(locale = "fr", now = new Date()): string {
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(now);
  } catch {
    return now.toLocaleDateString();
  }
}

/** URL shown without protocol / "www." / trailing slash (linkedin.com/in/x). */
export function displayUrl(url: string): string {
  return url.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/+$/, "");
}

/** Absolute link target for a profile URL typed without protocol. */
export function linkHref(url: string): string | undefined {
  if (/^https?:\/\//i.test(url)) return url;
  if (/^[^\s]+\.[^\s]+$/.test(url)) return `https://${url}`;
  return undefined;
}

export interface LetterContent {
  sender: {
    name: string;
    role: string;
    /** E-mail • téléphone (séparateur seulement entre deux valeurs présentes). */
    contact: string;
    location: string;
    /** Liens de profil tels que saisis (LinkedIn, portfolio). */
    links: string[];
  };
  recipient: { name: string; company: string; address: string };
  date: string;
  /** Objet avec son préfixe (« Objet : … »), vide si pas d'objet. */
  subject: string;
  salutation: string;
  paragraphs: string[];
  signOff: string;
}

/** Texte propre d'un champ : sans HTML ni espace insécable. */
const clean = (s: string | undefined) => normalizeSpaces(stripHtml(s ?? "")).trim();

/** En-tête de la lettre, identique sur la page éditable et dans le PDF :
 *  nom, titre, « e-mail • téléphone • ville », liens de profil. */
export function letterSender(pi: PersonalInfo) {
  return {
    name: clean(pi.name),
    role: clean(pi.role),
    contact: [clean(pi.email), clean(pi.phone), clean(pi.location)].filter(Boolean).join(" • "),
    links: [clean(pi.linkedin), clean(pi.portfolio)].filter(Boolean),
  };
}

export function letterContent(
  data: CoverLetterData,
  personalInfo: PersonalInfo,
  opts: { subjectPrefix: string; locale?: string },
): LetterContent {
  const name = clean(personalInfo.name);
  const subject = clean(data.subject);
  return {
    sender: {
      name,
      role: clean(personalInfo.role),
      contact: [clean(personalInfo.email), clean(personalInfo.phone)].filter(Boolean).join(" • "),
      location: clean(personalInfo.location),
      links: [clean(personalInfo.linkedin), clean(personalInfo.portfolio)].filter(Boolean),
    },
    recipient: {
      name: clean(data.recipientName),
      company: clean(data.recipientCompany),
      address: clean(data.recipientAddress),
    },
    date: clean(data.date) || defaultLetterDate(opts.locale),
    subject: subject ? `${opts.subjectPrefix} ${subject}` : "",
    salutation: clean(data.salutation),
    paragraphs: (data.paragraphs ?? []).map((p) => fillNamePlaceholders(clean(p), name)).filter(Boolean),
    signOff: fillNamePlaceholders(clean(data.signOff), name),
  };
}

/** Lettre en texte brut (copier-coller dans un formulaire de candidature). */
export function letterToPlainText(c: LetterContent): string {
  const block = (lines: string[]) => lines.filter(Boolean).join("\n");
  return [
    block([c.sender.name, c.sender.role, c.sender.contact, c.sender.location, c.sender.links.map(displayUrl).join(" • ")]),
    block([c.recipient.name, c.recipient.company, c.recipient.address]),
    c.date,
    c.subject,
    c.salutation,
    ...c.paragraphs,
    block([c.signOff, c.sender.name]),
  ]
    .filter(Boolean)
    .join("\n\n")
    .concat("\n");
}

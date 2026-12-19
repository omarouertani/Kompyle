// ─── CV Data Types ──────────────────────────────────────────────────────────
// Matches the exact structure of cv_data.json and the HTML CV layout.
// Any change here must be reflected in cv_data.json and the system prompt.

import type { PageSizeId } from "@/lib/page-size";
import type { ApiErrorCode, SafeFailure } from "@/lib/api-error";
import type { AIContextualMatch, HybridATSAnalysis } from "@/lib/ats/types";
import type { AdaptationConstraints } from "@/lib/ats/adaptation-guard";
import type { ClaimFix, ExperienceSummaryDTO } from "@/lib/experience-evidence";
import type { CVScope, LetterScope } from "@/lib/ai-scope";

export interface PersonalInfo {
  name: string;
  role: string;
  techLine: string;
  email: string;
  phone: string;
  location: string;
  linkedin: string;
  portfolio?: string;
  summary: string;
  photo?: string;          // Photo de profil (Base64 ou URL)
  birthDate?: string;      // Date de naissance
  certifications?: string; // Certifications
  interests?: string;      // Centres d'intérêt
}

export interface SkillGroup {
  id?: string;
  category: string;
  items: string;
  /** Niveau (1 à 5) de chaque compétence pour l'affichage en barres, indexé par
   *  le libellé de la compétence. Absent = niveau par défaut (barre aux 3/4). */
  levels?: Record<string, number>;
}

export interface Experience {
  id?: string;
  forcePageBreak?: boolean;
  customMarginBottom?: number;
  title: string;
  org: string;
  date: string;
  bullets: string[];
}

export interface Project {
  id?: string;
  forcePageBreak?: boolean;
  customMarginBottom?: number;
  title: string;
  description: string;
  stack?: string;
}

export interface Education {
  id?: string;
  forcePageBreak?: boolean;
  customMarginBottom?: number;
  degree: string;
  institution: string;
  date?: string;
}

// ─── Layout (sections & pages, modèle inspiré de Reactive Resume) ────────────
// Identifiants des sections "built-in". (Le header nom/rôle/techLine n'est pas
// une section : il est rendu en haut de la 1re page.)
export type SectionId =
  | "summary"
  | "experience"
  | "projects"
  | "contact"
  | "skills"
  | "languages"
  | "education"
  | "certifications"
  | "interests";

// Une page = un <Page> PDF, avec deux colonnes pilotées par des IDs de section.
export interface LayoutPage {
  main: string[];
  sidebar: string[];
}

export type CVFontFamily =
  | "sans"
  | "serif"
  | "modern"
  | "mono"
  // Pack pro (cf. FONT_FAMILIES / pdf-fonts.ts / layout.tsx)
  | "lato"
  | "montserrat"
  | "poppins"
  | "opensans"
  | "sourcesans"
  | "merriweather"
  | "playfair"
  | "georgia";
export type SkillMode = "text" | "tags" | "bars";
export type PhotoShape = "circle" | "rounded" | "square";

export type ItemSeparator = "none" | "line" | "dashed" | "dotted" | "accent" | "double";

export interface CVTheme {
  primaryColor?: string; // Couleur principale (titres, accents, puces)
  textColor?: string;    // Couleur du texte principal
  sidebarBg?: string;    // Couleur de fond de la barre latérale
  pageBg?: string;       // Couleur de fond de la page (blanc, ivoire...)
  fontFamily?: CVFontFamily; // Famille de police du CV
  skillMode?: SkillMode; // Rendu des compétences : texte, tags ou barres
  fontSize?: number;     // Taille du texte de base (pt)
  headingSize?: number;  // Taille des titres (pt)
  sectionMargin?: number;// Espacement entre les sections (pt)
  lineHeight?: number;   // Hauteur de ligne (interligne)
  /** Forme de la photo de profil (rond par défaut). */
  photoShape?: PhotoShape;
  /** Épaisseur de la bordure de la photo, en pt (1.5 par défaut, 0 = aucune). */
  photoBorderWidth?: number;
  /** Couleur de la bordure de la photo (couleur d'accent par défaut). */
  photoBorderColor?: string;
  /** Séparateur graphique entre deux expériences (aucun par défaut). */
  itemSeparator?: ItemSeparator;
  /** Couleurs de marque épinglées par l'utilisateur (panneau « Identité visuelle »). */
  brandColors?: string[];
  /** Dernières couleurs utilisées (persistées pour survivre au rechargement). */
  recentColors?: string[];
  /** Dernières polices utilisées dans la barre d’outils (5 max). */
  recentFonts?: CVFontFamily[];
  /** Styles réutilisables (panneau Thème › Styles) par type de texte. Absent = rendu du modèle. */
  textStyles?: Partial<Record<CVTextStyleRole, CVTextStyle>>;
}

/** Types de texte stylables : titres de section, intitulés de poste, dates, texte courant. */
export type CVTextStyleRole = "sectionHeading" | "jobTitle" | "date" | "body";

export interface CVTextStyle {
  color?: string;
  weight?: "normal" | "semibold" | "bold";
  italic?: boolean;
  uppercase?: boolean;
  /** Taille en pt (à la taille de base du thème). */
  size?: number;
}

export interface ElementPosition {
  x: number;
  y: number;
  w?: number;
  h?: number; // hauteur explicite (pt) — sinon auto selon le contenu
  page?: number; // index de page (0-based) en mode pagination auto
  contentScale?: number; // uniform fit of a dense imported block
  fontScale?: number; // échelle de police (resize diagonal) — 1 par défaut
  locked?: boolean;   // bloc verrouillé : ni drag ni resize
  groupId?: string;   // identifiant de groupe : les blocs partageant un groupId se déplacent ensemble
  align?: BlockTextAlign; // alignement du texte du bloc (toolbar, bloc sélectionné sans éditeur actif)
  z?: number;         // ordre de superposition sur la page (plus grand = devant) ; défaut : sections 0, éléments libres 1
  hidden?: boolean;   // masqué (panneau de calques) : invisible dans le canvas, absent du PDF
  /** Expérience continuée sur plusieurs pages : indice de la 1re puce de chaque
   *  suite (`experience_N~1`, `~2`…). Posé sur le bloc `experience_N`. */
  bulletCuts?: number[];
  /** Pagination choices of the user, stored with the block (undoable, saved,
   *  kept across model changes) and applied by the automatic layout:
   *  - start the block on a new page; */
  breakBefore?: boolean;
  /** - keep the block on the same page as the next one (section titles do by
   *    default; `false` lets a title end a page); */
  keepWithNext?: boolean;
  /** - start the block on this page (0-based) or later. */
  startPage?: number;
}

export type BlockTextAlign = "left" | "center" | "right" | "justify";

export interface CVLayout {
  /** Format de page (A4 par défaut ; Letter pour l'Amérique du Nord). */
  pageSize?: PageSizeId;
  paginationMarginPt?: number;
  sidebarWidth?: number; // largeur de la colonne latérale, en points (défaut 165)
  pages: LayoutPage[];
  theme?: CVTheme;       // Thème de couleurs personnalisé
  absolutePositions?: Record<string, ElementPosition>; // Canva-style absolute coordinates
  useAbsolutePositioning?: boolean; // toggle to enable Canva absolute layout
  /** Renommage des sections built-in (id → titre affiché). Vide = libellé par défaut. */
  sectionTitles?: Record<string, string>;
  /** Pending first measured layout of a single-page PDF import. */
  fitImportedPage?: boolean;
  /** Version of the block spacing the saved positions were measured with. */
  spacingVersion?: number;
  autoPaginated?: boolean; // les blocs sont répartis sur plusieurs pages via ElementPosition.page
  /** Éléments libres posés sur les pages (texte, ligne, rectangle). */
  freeElements?: FreeElement[];
  /** Réglages par bloc (masqué, verrou, groupe, alignement, taille, plan)
   *  gardés pendant que la géométrie est recalculée (changement de modèle,
   *  suppression de page) : la pagination les ré-applique puis l'efface. */
  pendingBlockState?: Record<string, BlockState>;
  /** Modèle pour lequel cette mise en page a été faite (annuler / rétablir un
   *  changement de modèle). Absent sur les anciens CV. */
  template?: string;
}

/** Réglages d'un bloc indépendants de sa place sur la page. */
export type BlockState = Pick<ElementPosition, "fontScale" | "locked" | "groupId" | "align" | "z" | "hidden" | "breakBefore" | "keepWithNext" | "startPage">;

export type FreeElementKind = "text" | "line" | "rect" | "ellipse" | "image" | "icon";

/**
 * Élément libre du canvas, indépendant des sections. Son id (`free_<uuid>`)
 * sert de clé dans `absolutePositions`, qui porte la position courante (le
 * glisser, le redimensionnement, l'alignement et le verrou fonctionnent donc
 * comme pour les blocs). `page/x/y/w/h` sont la position de création, reprise
 * si `absolutePositions` est vidé (changement de modèle, adaptation IA).
 */
export interface FreeElement {
  id: string;
  kind: FreeElementKind;
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Texte (HTML inline, même format que les autres champs). */
  html?: string;
  /** Couleur du texte, ou du trait (ligne, bord du rectangle). */
  color?: string;
  /** Remplissage du rectangle ("transparent" = aucun). */
  fill?: string;
  /** Épaisseur du trait en pt (0 = sans bord pour un rectangle) ; pour une
   *  icône, en unités de sa grille de 24 (le trait suit la taille de l'icône). */
  strokeWidth?: number;
  /** Icône : nom dans `CV_ICON_NAMES` (src/lib/cv-icons.ts). */
  iconName?: string;
  /** Rayon des coins du rectangle, en pt. */
  radius?: number;
  /** Image : data URL PNG/JPEG redimensionnée (jamais une URL distante). */
  src?: string;
  /** Ordre de superposition, masquage, verrou et groupe recopiés de la position (voir `bakeFreeElementPositions`). */
  z?: number;
  hidden?: boolean;
  locked?: boolean;
  groupId?: string;
}

/** Section libre créée par l'utilisateur (titre + texte).
 *  Référencée dans layout.pages via l'id `custom_<id>`. */
export interface CustomSection {
  id: string;
  title: string;
  content: string;
}

/** Langue du contenu d'un CV (le document), indépendante de la langue de l'UI. */
export type CVLang = "fr" | "en";

export interface CVData {
  /** Local provenance, independent of editable contact details. */
  origin?: "sample" | "import";
  /** Langue du contenu. Absente sur les anciens CV : détectée depuis le texte. */
  language?: CVLang;
  personalInfo: PersonalInfo;
  skills: SkillGroup[];
  spokenLanguages: string[];
  education: Education[];
  experiences: Experience[];
  projects: Project[];
  customSections?: CustomSection[];
  layout?: CVLayout;
}

// ─── API Types ──────────────────────────────────────────────────────────────

// Providers supportés (BYOK : clé de l'utilisateur). Gratuits : Google Gemini,
// Groq, OpenRouter (`:free`), NVIDIA NIM. Payants : Anthropic, OpenAI.
export type AIProvider = "google" | "groq" | "openrouter" | "nvidia" | "anthropic" | "openai";

/** Which provider/model answered, next to the one the user selected (after fallback). */
export interface AIModelTrace {
  provider: AIProvider;
  /** Model that actually answered (after any fallback). */
  model: string;
  requestedProvider: string;
  requestedModel: string | null;
  fellBack: boolean;
}

/** What the output guards corrected (shown behind an optional disclosure). */
export interface AIGuardReport {
  figures: number;
  skills: number;
  durations: ClaimFix[];
}

export interface AdaptCVRequest {
  jobDescription: string;
  cvData: CVData;
  /** Optional preference combined with the posting (emphasis only, never a fact source). */
  instruction?: string;
  provider?: AIProvider;
  model?: string;
  /** Clé API du provider, saisie par l'utilisateur (BYOK). Jamais loggée. */
  apiKey?: string;
}

export interface AdaptCVResponse extends AIModelTrace {
  adaptedCV: CVData;
  guard: AIGuardReport;
  experience: ExperienceSummaryDTO;
}

export interface AdaptCVErrorResponse {
  error: string;
  details?: string;
}

// ─── Refinement (discussion continue sur le même document) ─────────────────

export interface RefineCVRequest {
  instruction: string;
  cvData: CVData;
  /** Offre d'emploi d'origine — contexte optionnel pour garder l'alignement. */
  jobDescription?: string;
  provider?: AIProvider;
  model?: string;
  /** Clé API du provider, saisie par l'utilisateur (BYOK). Jamais loggée. */
  apiKey?: string;
  atsAdaptation?: AdaptationConstraints;
  /** What may change (enforced by the server). Default: the whole CV. */
  scope?: CVScope;
}

export interface RefineCVResponse extends AIModelTrace {
  /** The source CV with ONLY the authorized changes applied. */
  refinedCV: CVData;
  scope: CVScope;
  /** Set when the AI needs one fact from the candidate: nothing was changed. */
  question?: string;
  /** Readable before/after of the scope (empty when nothing changed). */
  changes: { before: string; after: string }[];
  guard: AIGuardReport;
  experience: ExperienceSummaryDTO;
}

export interface RefineCoverLetterRequest {
  instruction: string;
  coverLetter: CoverLetterData;
  /** Selected CV version: the factual grounding of the letter. */
  cvData?: CVData;
  scope?: LetterScope;
  jobDescription?: string;
  provider?: AIProvider;
  model?: string;
  /** Clé API du provider, saisie par l'utilisateur (BYOK). Jamais loggée. */
  apiKey?: string;
}

export interface RefineCoverLetterResponse extends AIModelTrace {
  coverLetter: CoverLetterData;
  scope: LetterScope;
  question?: string;
  changes: { before: string; after: string }[];
  guard: AIGuardReport;
  experience: ExperienceSummaryDTO | null;
}

// ─── Cover Letter Types ─────────────────────────────────────────────────────

export interface CoverLetterData {
  recipientName: string; // e.g., "Hiring Manager" or actual name
  recipientCompany: string; // e.g., "Tech Corp"
  recipientAddress: string; // Optional Address
  date: string;
  subject: string;
  salutation: string; // e.g., "Dear Hiring Manager,"
  paragraphs: string[];
  signOff: string; // e.g., "Sincerely,"
  /** Image de signature (data URL PNG, transparente), ajoutée par l'utilisateur.
   *  Jamais envoyée à l'IA. */
  signature?: string;
  /** Modèle visuel de la lettre (classique par défaut). */
  template?: CoverLetterTemplateId;
}

export type CoverLetterTemplateId = "classic" | "modern" | "folio";

export interface GenerateCoverLetterRequest {
  jobDescription: string;
  cvData: CVData;
  /** Optional preference (emphasis, tone), never a fact source. */
  instruction?: string;
  provider?: AIProvider;
  model?: string;
  /** Clé API du provider, saisie par l'utilisateur (BYOK). Jamais loggée. */
  apiKey?: string;
}

export interface GenerateCoverLetterResponse extends AIModelTrace {
  coverLetter: CoverLetterData;
  guard: AIGuardReport;
  experience: ExperienceSummaryDTO;
}

// ─── ATS Checker ────────────────────────────────────────────────────────────

export type ATSSectionStatus = "good" | "warning" | "missing";

export interface ATSSectionFeedback {
  section: string;
  status: ATSSectionStatus;
  feedback: string;
}

export interface ATSSubScores {
  keywords: number;
  skills: number;
  experience: number;
  formatting: number;
}

/** Mot-clé trouvé dans le CV, accompagné de la preuve de son emplacement. */
export interface ATSMatchedKeyword {
  term: string;
  /** Emplacement exact où le terme a été trouvé (ex: "skills.items", "projects.stack"). */
  foundInSection: string;
}

export interface ATSReport {
  overallScore: number;
  scoreLabel: string;
  summary: string;
  subScores: ATSSubScores;
  matchedKeywords: ATSMatchedKeyword[];
  missingKeywords: string[];
  sectionFeedback: ATSSectionFeedback[];
  strengths: string[];
  recommendations: string[];
  /** Requirements absent as written but demonstrated by equivalent experience (verified by the hybrid layer). */
  contextualMatches?: AIContextualMatch[];
  postingPriorities?: { requirement: string; importance: "critical" | "optional"; postingQuote: string }[];
}

export interface ATSCheckRequest {
  jobDescription: string;
  cvData: CVData;
  provider?: AIProvider;
  model?: string;
  /** Clé API du provider, saisie par l'utilisateur (BYOK). Jamais loggée. */
  apiKey?: string;
  /** Skip the AI engine (no key): only the deterministic analysis runs. */
  deterministicOnly?: boolean;
}

/** Why the AI engine produced no report, when the deterministic one did. */
export interface ATSEngineError {
  /** Legacy field: the code. */
  error: string;
  /** Normalized code (`api-error.ts`): a provider reason, `invalid_output` or `ai_failed`. */
  code?: ApiErrorCode;
  provider?: AIProvider;
  model?: string;
  retryAfterSeconds?: number;
  details?: string | string[];
  failures?: SafeFailure[];
}

export interface ATSCheckResponse {
  /** Existing AI audit (null when the AI engine failed or was skipped). */
  report: ATSReport | null;
  /** Hybrid analysis: deterministic engine + AI, reconciled. */
  hybrid: HybridATSAnalysis;
  /** Set when the AI engine failed while the deterministic one succeeded. */
  aiError?: ATSEngineError;
  provider: AIProvider;
  model: string | null;
}

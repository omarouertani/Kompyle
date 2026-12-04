import type { CVData, CoverLetterData } from "@/types/cv";
import { cvForAiPrompt } from "@/lib/cv-payload";
import { cvGroundingText, cvScopeFragment, cvScopeKey, letterScopeKey, type CVScope, type LetterScope } from "@/lib/ai-scope";

/**
 * THE SUBMISSION DECISION — one function decides what the assistant will do
 * for the active document. The primary button's label, the keyboard shortcut,
 * the request that is built and the conversation entry all come from it, so
 * they can never disagree (e.g. Enter refining the CV from the Letter tab).
 */

export type AIDocument = "cv" | "letter" | "ats";
export type CVIntent = "adapt" | "edit";
export type LetterIntent = "draft" | "edit";
export type AIActionKind = "adapt-cv" | "refine-cv" | "generate-letter" | "refine-letter" | "ats-check";

export const MIN_JOB = 20;
export const MIN_INSTRUCTION = 3;

export type AIActionLabel =
  | "adapt_cv"
  | "update_summary"
  | "update_skills"
  | "revise_experience"
  | "update_projects"
  | "update_section"
  | "edit_cv"
  | "draft_letter"
  | "revise_subject"
  | "revise_paragraph"
  | "revise_letter"
  | "analyze_cv";

export interface AIActionInput {
  document: AIDocument;
  cvIntent: CVIntent;
  letterIntent: LetterIntent;
  cvScope: CVScope;
  letterScope: LetterScope;
  instruction: string;
  jobDescription: string;
  /** Edits: send the job posting as context. */
  attachJob: boolean;
  /** A letter exists (generated or written) for this profile/version. */
  hasLetter: boolean;
  busy: boolean;
}

export interface AIAction {
  kind: AIActionKind;
  label: AIActionLabel;
  /** What the composer's main field holds for this action. */
  primaryField: "job" | "instruction";
  /** The optional second field ("Optional instruction" next to a posting). */
  secondaryField: "instruction" | null;
  canSubmit: boolean;
  blocker: null | "need_job" | "need_instruction" | "busy";
  /** Exact texts that will be sent (null = not sent). */
  job: string | null;
  instruction: string | null;
  /** Purpose of the draft (drafts are kept per profile, version, document and purpose). */
  purpose: string;
}

export function effectiveLetterIntent(input: Pick<AIActionInput, "letterIntent" | "hasLetter">): LetterIntent {
  return input.hasLetter ? input.letterIntent : "draft";
}

const CV_EDIT_LABEL: Record<CVScope["kind"], AIActionLabel> = {
  summary: "update_summary",
  skills: "update_skills",
  experience: "revise_experience",
  projects: "update_projects",
  custom: "update_section",
  cv: "edit_cv",
};

export function resolveAIAction(input: AIActionInput): AIAction {
  const job = input.jobDescription.trim();
  const instruction = input.instruction.trim();
  const hasJob = job.length >= MIN_JOB;
  const hasInstruction = instruction.length >= MIN_INSTRUCTION;

  const build = (a: Omit<AIAction, "canSubmit" | "blocker">, needs: "job" | "instruction"): AIAction => {
    const blocker = input.busy ? "busy" : needs === "job" && !hasJob ? "need_job" : needs === "instruction" && !hasInstruction ? "need_instruction" : null;
    return { ...a, canSubmit: blocker === null, blocker };
  };

  if (input.document === "ats") {
    return build({ kind: "ats-check", label: "analyze_cv", primaryField: "job", secondaryField: null, job: job || null, instruction: null, purpose: "ats" }, "job");
  }

  if (input.document === "letter") {
    if (effectiveLetterIntent(input) === "draft") {
      return build(
        { kind: "generate-letter", label: "draft_letter", primaryField: "job", secondaryField: "instruction", job: job || null, instruction: instruction || null, purpose: "letter-draft" },
        "job",
      );
    }
    const s = input.letterScope;
    const label: AIActionLabel = s.kind === "subject" ? "revise_subject" : s.kind === "paragraph" ? "revise_paragraph" : "revise_letter";
    return build(
      { kind: "refine-letter", label, primaryField: "instruction", secondaryField: null, job: input.attachJob && hasJob ? job : null, instruction: instruction || null, purpose: "letter-edit" },
      "instruction",
    );
  }

  if (input.cvIntent === "adapt") {
    return build(
      { kind: "adapt-cv", label: "adapt_cv", primaryField: "job", secondaryField: "instruction", job: job || null, instruction: instruction || null, purpose: "cv-adapt" },
      "job",
    );
  }
  return build(
    { kind: "refine-cv", label: CV_EDIT_LABEL[input.cvScope.kind], primaryField: "instruction", secondaryField: null, job: input.attachJob && hasJob ? job : null, instruction: instruction || null, purpose: "cv-edit" },
    "instruction",
  );
}

/** Ctrl+Enter (⌘+Enter on macOS) sends; Enter alone always inserts a new line. */
export function isSubmitShortcut(e: { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean; nativeEvent?: { isComposing?: boolean } }): boolean {
  return e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && !e.nativeEvent?.isComposing;
}

export const isMacPlatform = () => typeof navigator !== "undefined" && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent);

// ─── Snapshot ───────────────────────────────────────────────────────────────

/**
 * Everything one request is about, frozen at submission. The display ("What
 * was sent") and the request body are built from the same snapshot; results,
 * cancellation and errors are bound to it.
 */
export interface AIRequestSnapshot {
  id: string;
  kind: AIActionKind;
  label: AIActionLabel;
  document: AIDocument;
  /** Profile + version identity at submission (stale-response protection). */
  identity: string;
  profile: string;
  versionId: string | null;
  /** "Jane Doe — Developer · version name" */
  versionLabel: string;
  cvScope: CVScope | null;
  letterScope: LetterScope | null;
  /** Readable scope name (resolved by the UI at submission). */
  scopeLabel: string;
  instruction: string | null;
  job: string | null;
  /** Candidate content actually included in the request, after sanitization. */
  content: string;
  provider: string;
  model: string;
  createdAt: number;
  /** Frozen inputs (never shown: the CV object and the letter). */
  cv: CVData;
  letter: CoverLetterData | null;
}

/** The candidate content as it is sent (photo, layout and signature removed). */
export function snapshotContent(kind: AIActionKind, cv: CVData, letter: CoverLetterData | null, cvScope: CVScope | null): string {
  if (kind === "refine-cv" && cvScope && cvScope.kind !== "cv") {
    return `${cvGroundingText(cv)}\n\n— ${cvScopeKey(cvScope)} —\n${JSON.stringify(cvScopeFragment(cv, cvScope), null, 2)}`;
  }
  if (kind === "refine-letter") {
    const body = letter ? [letter.subject, ...letter.paragraphs].join("\n\n") : "";
    return `${body}\n\n— CV —\n${cvGroundingText(cv)}`;
  }
  return JSON.stringify(cvForAiPrompt(cv), null, 2);
}

/** Request body for the route, built only from the snapshot. */
export function snapshotRequestBody(s: AIRequestSnapshot, credentials: { apiKey?: string; backups: unknown }): { url: string; body: Record<string, unknown> } {
  const common = { provider: s.provider, model: s.model, apiKey: credentials.apiKey, backups: credentials.backups };
  switch (s.kind) {
    case "adapt-cv":
      return { url: "/api/adapt-cv", body: { jobDescription: s.job, instruction: s.instruction ?? undefined, cvData: s.cv, ...common } };
    case "generate-letter":
      return { url: "/api/generate-cover-letter", body: { jobDescription: s.job, instruction: s.instruction ?? undefined, cvData: s.cv, ...common } };
    case "refine-cv":
      return { url: "/api/refine-cv", body: { instruction: s.instruction, cvData: s.cv, scope: s.cvScope, jobDescription: s.job ?? undefined, ...common } };
    case "refine-letter":
      return {
        url: "/api/refine-cover-letter",
        body: {
          instruction: s.instruction,
          // The signature image and the visual template never go to the AI.
          coverLetter: s.letter ? { ...s.letter, signature: undefined, template: undefined } : null,
          cvData: s.cv,
          scope: s.letterScope,
          jobDescription: s.job ?? undefined,
          ...common,
        },
      };
    default:
      return { url: "", body: {} };
  }
}

export const snapshotScopeKey = (s: AIRequestSnapshot) =>
  s.cvScope ? cvScopeKey(s.cvScope) : s.letterScope ? letterScopeKey(s.letterScope) : s.document;

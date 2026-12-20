import { NextRequest } from "next/server";
import type { ATSCheckRequest, ATSCheckResponse, ATSEngineError, ATSReport, CVData } from "@/types/cv";
import { z } from "zod";
import { resumeSchema, formatZodIssues } from "@/schemas/resumeSchema";
import { atsReportSchema } from "@/schemas/atsSchema";
import { extractAndValidate } from "@/utils/ai-helpers";
import { documentBudget, callWithFallback, AllProvidersFailedError, providerForModel, readBackups } from "@/lib/ai-orchestrator";
import { apiError, internalErrorResponse, rateLimitedResponse } from "@/lib/api-response";
import { failureDetails, primaryFailure, safeFailures, type ApiErrorCode } from "@/lib/api-error";
import { checkRateLimit } from "@/lib/rate-limiter";
import { experienceEvidence, experiencePromptBlock } from "@/lib/experience-evidence";
import { cvForAiPrompt, buildAtsKeywordSurface } from "@/lib/cv-payload";
import { reconcileAtsKeywords, reconcileAtsScores } from "@/lib/ats-keyword-verifier";
import { runDeterministicAnalysis } from "@/lib/ats/deterministic-engine";
import { buildHybridAnalysis } from "@/lib/ats/hybrid";
import type { DeterministicAnalysis, EngineStatus } from "@/lib/ats/types";

// Température très basse : l'ATS doit extraire des faits (présence/absence de
// mots-clés) de façon déterministe, jamais "créer". 0 = sortie reproductible.
const ATS_TEMPERATURE = 0;

// Schéma JSON canonique injecté dans le prompt — l'IA voit la forme exacte attendue.
let ATS_SCHEMA_JSON = "";
try {
  ATS_SCHEMA_JSON = JSON.stringify(z.toJSONSchema(atsReportSchema));
} catch {
  ATS_SCHEMA_JSON = "";
}

const SYSTEM_PROMPT = `You are an elite ATS (Applicant Tracking System) auditor. You receive a CV (JSON) and a job posting (plain text). Your job: score how well this CV would pass an ATS scan for THIS specific posting, and produce a structured, actionable report.

## How to score
- overallScore (0-100): the holistic ATS pass-likelihood for this posting. Be honest, not generous.
  * 85-100: highly competitive (most must-have keywords + all required skills covered).
  * 65-84: solid but with clear gaps to close.
  * 40-64: average — multiple key terms missing or weakly surfaced.
  * 0-39: poor fit — missing fundamentals.
- subScores (0-100 each):
  * keywords: exact-term match between job posting and CV (techLine, bullets, skills.items, summary).
  * skills: coverage of the technical skills explicitly required by the posting.
  * experience: alignment of job titles, years of experience, and seniority signals.
  * formatting: section coverage (Summary, Experience, Skills, Education, Projects...) and ATS-readability.

## ABSOLUTE RULE — EXHAUSTIVE SCAN (read this first, it overrides your instincts)
You suffer from "Lost in the Middle": you tend to overlook skills buried in nested arrays and declare them MISSING when they are actually PRESENT. This is a critical failure. To prevent it, obey these non-negotiable rules:
1. Before classifying ANY term as missing, you MUST scan EVERY field of the CV JSON, including deeply nested arrays. A keyword can appear ANYWHERE — not only in \`skills\`. Check, at minimum and in this order:
   - \`personalInfo.techLine\`, \`personalInfo.summary\`, \`personalInfo.role\`, \`personalInfo.certifications\`
   - EVERY object in \`skills[]\` → its \`items\` string (comma-separated; split it and inspect each token)
   - EVERY object in \`projects[]\` → its \`stack\` AND \`description\`
   - EVERY object in \`experiences[]\` → its \`title\`, \`org\`, AND every string in its \`bullets[]\` array
   - \`education[]\`, \`customSections[]\`, and the FLATTENED KEYWORD SURFACE provided in the user message
2. A skill found in an UNEXPECTED section (e.g. "Dapr" inside a project's stack, "gRPC" in an experience bullet, "Tailwind CSS" in techLine) STILL COUNTS as present. NEVER penalize the candidate because the keyword lives in a section you did not expect. Where it appears is irrelevant — only presence/absence matters.
3. SURFACE-FORM leniency ONLY: ignore differences of CASE, SPACING, PUNCTUATION and VERSION SUFFIX when comparing the SAME written token — "Tailwind CSS" == "tailwindcss", "gRPC" == "grpc", "React 18" == "React", "PostgreSQL" == "postgresql". These are literally the same word typed differently, so they match.

## CRITICAL — NO SEMANTIC DEDUCTION (this is what makes the tool trustworthy)
You also tend to INVENT matches by reasoning about what a technology "implies". This is forbidden. Apply STRICT STRING MATCHING:
- A keyword is matched ONLY IF its exact string — or a surface-form variant per rule 3 above, or a well-known direct synonym/abbreviation of the SAME product (e.g. "Postgres" == "PostgreSQL", "k8s" == "Kubernetes") — LITERALLY appears in the CV text.
- Do NOT infer or deduce a skill from a related one. Concretely:
  * "NestJS" or "Next.js" do NOT count as "Node.js". Only match "Node.js" if the literal string "Node" / "Node.js" / "NodeJS" is written.
  * A frontend role or "CSS"/"React" do NOT count as "Responsive web design". Only match it if those exact words appear.
  * "TypeScript" does NOT count as "JavaScript"; "MySQL" does NOT count as "PostgreSQL"; "Azure" does NOT count as "AWS".
- If a required term is only "logically implied" but never written, it is MISSING. Inventing a present keyword is a MORE serious error than failing to recover one — when the literal string is absent, never mark it matched.

## Keyword extraction rules (truthful & evidence-based)
- matchedKeywords: terms required by the posting AND present anywhere in the CV. Each entry is an OBJECT:
  * \`term\`: the keyword, in the EXACT spelling from the job posting.
  * \`foundInSection\`: MANDATORY proof — the exact JSON location where you saw it (e.g. "skills.items (Backend)", "projects.stack (E-commerce API)", "experiences.bullets (Senior Dev @ Acme)", "personalInfo.techLine"). This proof forces you to actually locate the term before claiming a match. If you cannot name a concrete location, the term is NOT matched.
- missingKeywords: terms explicitly required by the posting and genuinely NOT found in the CV AFTER the exhaustive scan above. Do not invent requirements that aren't in the posting. If you are about to list a term as missing, re-scan all nested arrays one final time first.
- Cap each list at ~15 items; surface the most ATS-impactful first.

## Section feedback
For each major CV section (Summary, Experience, Skills, Projects, Education, Languages, Certifications when present), emit ONE entry:
- status = "good" when the section already aligns well with the posting.
- status = "warning" when the section is present but underweights important elements.
- status = "missing" when a section the posting expects is absent OR effectively empty.
Feedback must be a SHORT sentence (max ~20 words) pointing at the concrete gap or strength versus the posting. Write it in the job posting's language.

## Contextual matches (semantic understanding — kept SEPARATE from keywords)
- contextualMatches (optional): for a term of missingKeywords that the CV nevertheless DEMONSTRATES with different wording (equivalent technology, responsibility or experience), add { requirement, cvEvidence, reasoning }.
- cvEvidence MUST be copied VERBATIM from the CV JSON (a bullet, a summary sentence, a stack). Never paraphrase, never write text that is not in the CV. It will be checked word by word; an unverifiable quote is shown to the user as unverified.
- The term STAYS in missingKeywords (the literal string is still absent for an ATS). Never move it to matchedKeywords.
- Only real equivalences of what the candidate did. "Related" or "could learn" is NOT a contextual match. When in doubt, leave it out. Empty array when none.

## Strengths & recommendations
- strengths: 3-6 short phrases about what this candidate brings that the posting actually asks for.
- recommendations: 4-8 atomic, imperative-mood actions to raise the score (e.g. "Add 'Kubernetes' to skills if you've used it", "Reword the summary to mention 5+ years of Java").
- Recommendations must be specific to gaps you detected — never generic platitudes.

## Posting priorities
- In postingPriorities, identify unequivocally mandatory and optional requirements, including idioms, indirect phrasing and cues inherited from section headings.
- For each, give the requirement in the posting's spelling, importance ("critical" or "optional"), and a verbatim postingQuote containing both the requirement and the wording that establishes its importance. Include the section heading in the quote when it supplies the cue.
- Leave ambiguous requirements out. Never infer priority from the CV, job title, repetition, or your own judgment.

## Output format
- Write the human-readable fields (summary, scoreLabel, sectionFeedback.feedback, strengths, recommendations) in the SAME LANGUAGE as the job posting.
- Keep keyword strings in their original language/casing (technical terms stay as-is).

## Hard constraints
1. Output ONLY one raw JSON object. No markdown fences, no commentary, no prose before or after.
2. The JSON MUST validate against this exact schema:

${ATS_SCHEMA_JSON}`;

function buildCorrectionPrompt(originalUserPrompt: string, issues: string[]): string {
  return `${originalUserPrompt}

## Your previous answer was REJECTED
It failed strict schema validation with these errors:
${issues.map((issue) => `- ${issue}`).join("\n")}

Return ONLY a corrected raw JSON object that fixes these errors and fully respects the schema and all rules above. No markdown, no commentary.`;
}

type AiAuditResult =
  | { ok: true; report: ATSReport; model: string; corrections: { removedFalsePositives: string[]; recoveredFalseNegatives: string[] } }
  | { ok: false; error: ATSEngineError };

/**
 * Engine B — the existing AI ATS audit (unchanged prompt pipeline: fallback
 * providers, schema validation with one self-correction retry, deterministic
 * keyword verification). Returns an error object instead of a Response so the
 * caller can still answer with the deterministic analysis.
 */
async function runAiAudit(
  cvData: CVData,
  jobDescription: string,
  opts: ReturnType<typeof documentBudget> & { provider: ReturnType<typeof providerForModel>; model?: string; apiKey?: string; backups: ReturnType<typeof readBackups> },
): Promise<AiAuditResult> {
  const { provider, model, apiKey, backups, ...budget } = opts;
  // Layout + photo retirés avant l'envoi à l'IA (économie tokens, zéro intérêt analytique).
  const cvForAi = cvForAiPrompt(cvData);

  // Durées d'expérience calculées en TS et IMPOSÉES à l'IA (anti-hallucination) :
  // total + détail par poste, pour comparer l'expérience réelle aux exigences de l'offre.
  const experienceBlock = experiencePromptBlock(experienceEvidence(cvData));

  // Surface de mots-clés à plat : remonte skills.items, projects.stack et techLine
  // hors des tableaux imbriqués pour contrer le "Lost in the Middle".
  const keywordSurface = buildAtsKeywordSurface(cvData);

  const userPrompt = `## TARGET JOB POSTING:
${jobDescription}

## CANDIDATE'S ACTUAL EXPERIENCE (computed, DO NOT recalculate):
${experienceBlock}
- When scoring "experience" and writing recommendations, use ONLY these computed durations — never infer years yourself. Compare them in MONTHS against each distinct years requirement of the posting (overall career vs. a specific skill/domain are different requirements). Imprecise dates mean "insufficient evidence", not a mismatch.

## FLATTENED KEYWORD SURFACE (skills & tech stacks, un-nested for easy scanning):
${keywordSurface}
- This is an INDEX of skills already present in the CV, pulled out of nested arrays. A term listed here is PRESENT — never mark it missing. Still cross-check the full JSON below for anything not captured here (e.g. skills mentioned only in experience bullets).

## CANDIDATE'S CV (JSON):
${JSON.stringify(cvForAi)}

## INSTRUCTIONS:
1. Extract the must-have skills, soft skills, and recurring keywords from the job posting.
2. For EACH one, perform the EXHAUSTIVE SCAN defined in the system prompt: check the flattened keyword surface AND every nested field (summary, techLine, experiences.bullets, skills.items, projects.stack & description, education, customSections). A term counts as matched no matter which section it lives in.
3. For every matched term, record its term + foundInSection (exact JSON location) as proof. Only after this scan may a term be listed in missingKeywords.
4. For missing terms that the CV demonstrates with other words, add a contextualMatches entry with a VERBATIM CV quote.
5. Score the CV honestly using the rubric in the system prompt.
6. Return ONLY the JSON report. No markdown, no prose.`;

  let result;
  try {
    result = await callWithFallback(SYSTEM_PROMPT, userPrompt, {
      provider, model, apiKey, backups, ...budget, temperature: ATS_TEMPERATURE,
      accepts: text => extractAndValidate(text, atsReportSchema).success,
    });
  } catch (err) {
    const failures = err instanceof AllProvidersFailedError ? safeFailures(err.failures) : [];
    const primary = primaryFailure(failures);
    console.error("[ats-check] AI engine failed:", failures.map((f) => `${f.provider ?? "?"}/${f.reason}`).join(", ") || "no provider answer");
    const code: ApiErrorCode = primary?.reason ?? "ai_failed";
    return {
      ok: false,
      error: {
        error: code,
        code,
        ...(primary?.provider ? { provider: primary.provider } : {}),
        ...(primary?.model ? { model: primary.model } : {}),
        ...(primary?.reason === "rate_limit" && primary.retryAfterSeconds !== undefined ? { retryAfterSeconds: primary.retryAfterSeconds } : {}),
        failures,
        details: failureDetails(failures),
      },
    };
  }

  const { text: rawResponse, model: usedModel } = result;

  let validation = extractAndValidate(rawResponse, atsReportSchema);

  if (!validation.success) {
    console.warn("ATS report failed validation, retrying with self-correction...", validation.issues);
    try {
      const correctionPrompt = buildCorrectionPrompt(userPrompt, validation.issues);
      const retryResult = await callWithFallback(SYSTEM_PROMPT, correctionPrompt, { provider, model: usedModel, apiKey, backups, ...budget, temperature: ATS_TEMPERATURE });
      validation = extractAndValidate(retryResult.text, atsReportSchema);
    } catch (retryError) {
      console.error("Self-correction retry failed (ATS check):", retryError);
    }
  }

  if (!validation.success) {
    return { ok: false, error: { error: "invalid_output", code: "invalid_output", details: validation.issues } };
  }

  // Garde-fou déterministe : on filtre les faux positifs (mots-clés "matchés"
  // mais jamais écrits dans le CV) et on récupère les faux négatifs (mots-clés
  // "manquants" pourtant littéralement présents). Le LLM est faillible ; cette
  // vérification par correspondance de chaîne, elle, ne l'est pas.
  const reconciled = reconcileAtsKeywords(
    validation.data.matchedKeywords,
    validation.data.missingKeywords,
    cvData,
  );
  if (reconciled.removedFalsePositives.length || reconciled.recoveredFalseNegatives.length) {
    console.info(
      `ATS keyword reconciliation — removed ${reconciled.removedFalsePositives.length} false positive(s) [${reconciled.removedFalsePositives.join(", ")}], recovered ${reconciled.recoveredFalseNegatives.length} false negative(s) [${reconciled.recoveredFalseNegatives.join(", ")}].`,
    );
  }

  // Les scores sont réalignés sur les mots-clés réconciliés : sans cela, le
  // sous-score « keywords » (et le global) pouvaient contredire la liste affichée.
  const report = reconcileAtsScores(
    {
      ...validation.data,
      matchedKeywords: reconciled.matchedKeywords,
      missingKeywords: reconciled.missingKeywords,
    },
    reconciled,
  );

  return {
    ok: true,
    report,
    model: usedModel,
    corrections: {
      removedFalsePositives: reconciled.removedFalsePositives,
      recoveredFalseNegatives: reconciled.recoveredFalseNegatives,
    },
  };
}

export async function POST(request: NextRequest) {
  try {
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const rateCheck = checkRateLimit(ip);
    if (!rateCheck.allowed) {
      return rateLimitedResponse(rateCheck.retryAfterMs);
    }

    let body: ATSCheckRequest;
    try {
      body = (await request.json()) as ATSCheckRequest;
    } catch {
      return apiError("invalid_request", 400);
    }
    const { jobDescription, cvData, model, apiKey } = body ?? ({} as ATSCheckRequest);
    const provider = body.provider ?? providerForModel(model ?? "");
    // Autres clés gratuites de l'utilisateur, si le secours est activé (opt-in).
    const backups = readBackups(body);
    const budget = documentBudget(request.signal, "ats");

    if (!jobDescription || typeof jobDescription !== "string" || jobDescription.trim().length < 20) {
      return apiError("invalid_request", 400);
    }

    const inputValidation = resumeSchema.safeParse(cvData);
    if (!inputValidation.success) {
      return apiError("invalid_request", 400, { details: formatZodIssues(inputValidation.error) });
    }

    // Engine A — deterministic, synchronous, no network. Never blocks the AI engine.
    let deterministic: DeterministicAnalysis | null = null;
    let deterministicStatus: EngineStatus = { status: "ok" };
    try {
      deterministic = runDeterministicAnalysis(cvData, jobDescription);
    } catch (err) {
      console.error("[ats-check] deterministic engine failed:", err instanceof Error ? err.name : typeof err);
      deterministicStatus = { status: "failed", reason: "exception" };
    }

    // Engine B — the existing AI audit (skipped when the user has no key).
    const skipAi = body.deterministicOnly === true || !apiKey?.trim();
    const ai: AiAuditResult | null = skipAi ? null : await runAiAudit(cvData, jobDescription, { provider, model, apiKey, backups, ...budget });
    const aiStatus: EngineStatus = skipAi
      ? { status: "skipped", reason: apiKey?.trim() ? "requested" : "missing_key" }
      : ai?.ok
        ? { status: "ok" }
        : { status: "failed", reason: (ai && !ai.ok ? ai.error.code : undefined) ?? "ai_failed" };

    // Both engines down: the normalized error of the AI engine (or a generic one).
    if (!deterministic && !(ai?.ok)) {
      const e = ai && !ai.ok ? ai.error : null;
      if (!e) return apiError("internal", 500);
      const code = e.code ?? "ai_failed";
      return apiError(code, code === "rate_limit" ? 429 : code === "auth" ? 401 : code === "quota" ? 402 : code === "missing_key" ? 400 : 502, {
        provider: e.provider,
        model: e.model,
        retryAfterSeconds: e.retryAfterSeconds,
        failures: e.failures,
        details: Array.isArray(e.details) ? e.details : undefined,
      });
    }

    const report = ai?.ok ? ai.report : null;
    const hybrid = buildHybridAnalysis({
      cv: cvData,
      jobDescription,
      deterministic,
      deterministicStatus,
      ai: report,
      aiStatus,
      aiCorrections: ai?.ok ? ai.corrections : undefined,
    });

    const response: ATSCheckResponse = {
      report,
      hybrid,
      aiError: ai && !ai.ok ? ai.error : undefined,
      provider,
      model: ai?.ok ? ai.model : null,
    };

    return Response.json(response);
  } catch (error) {
    return internalErrorResponse(error, "ats-check");
  }
}

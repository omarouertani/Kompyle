import { NextRequest } from "next/server";
import { carrySkillLevels } from "@/lib/skill-levels";
import type { RefineCVRequest, RefineCVResponse, CVData } from "@/types/cv";
import { z } from "zod";
import { resumeSchema, formatZodIssues, emptiedSections } from "@/schemas/resumeSchema";
import { documentBudget, providerForModel, readBackups } from "@/lib/ai-orchestrator";
import { checkRateLimit } from "@/lib/rate-limiter";
import { apiError, internalErrorResponse, rateLimitedResponse, readJsonBody } from "@/lib/api-response";
import { cvForAiPrompt } from "@/lib/cv-payload";
import { guardAdaptedCV } from "@/lib/fact-guard";
import { adaptationConstraintsSchema, guardATSAdaptation } from "@/lib/ats/adaptation-guard";
import {
  enforceExperienceEvidence,
  experienceAllowedNumbers,
  experienceGuardContext,
  experiencePromptBlock,
  experienceSummaryDTO,
} from "@/lib/experience-evidence";
import {
  cvGroundingText,
  cvPatchSchema,
  cvScopeFragment,
  cvScopeSchema,
  cvScopeText,
  mergeCVPatch,
  type CVScope,
} from "@/lib/ai-scope";
import { aiFailureResponse, callForJson, instructionNumbers, modelTrace } from "@/lib/ai-route";

// ─── Prompts ────────────────────────────────────────────────────────────────

let RESUME_SCHEMA_JSON = "";
try {
  RESUME_SCHEMA_JSON = JSON.stringify(z.toJSONSchema(resumeSchema));
} catch {
  RESUME_SCHEMA_JSON = "";
}

const TRUTH_RULES = `## Truth (the code checks it and reverts any violation)
- Use only facts from the candidate's CV, or facts the user states explicitly in the instruction. An instruction about EMPHASIS ("prioritize backend", "sound more senior") is not a new fact.
- Never add seniority, metrics, leadership, team size, years with a technology, certifications or employer facts that the CV does not show. Keep the candidate's real level of ownership ("contributed" is not "led").
- If the user asks to quantify impact and the CV has no figure for it, do not invent one: reuse an existing figure, or ask ONE focused question instead (see the output contract).
- Never write a total duration of experience other than the one allowed in EXPERIENCE EVIDENCE.`;

const WHOLE_SYSTEM_PROMPT = `You are an elite professional CV editor. The user already has a CV (provided as JSON) and gives you ONE editing instruction. Your job: apply EXACTLY that instruction — nothing more, nothing less.

## Conflict resolution order (when rules collide)
1. Valid JSON matching the exact schema (never break the shape).
2. Truthfulness.
3. The user's instruction.
4. One-page A4 conciseness.

${TRUTH_RULES}

## Surgical editing — the golden rule
- Modify ONLY what the instruction targets. Every other field MUST be copied character-for-character from the input CV.
- If the instruction is ambiguous, choose the most conservative interpretation (smallest change).
- Adding or removing array items is allowed ONLY if the instruction explicitly asks for it.

## Hard constraints
1. Preserve the EXACT key structure of the schema — never add, remove, or rename a key.
2. Copy all id / forcePageBreak / customMarginBottom metadata verbatim.
3. Employers, dates, schools and degrees are facts: copy them verbatim.
4. Keep the language of the CV unless the instruction asks to change it.

## Output contract
- Return ONLY one raw JSON object containing the COMPLETE CV (every top-level key) — no markdown fences, no prose.
- It MUST validate against this exact JSON schema:

${RESUME_SCHEMA_JSON}`;

const SCOPED_SYSTEM_PROMPT = `You are an elite professional CV editor. You edit ONE part of a CV (the "fragment") following ONE instruction from the candidate. The rest of the CV is given as read-only grounding: use it as the only source of facts.

${TRUTH_RULES}

## Editing rules
- Change only the fragment. Keep its ids, its order and its language. Do not add or remove items unless the instruction asks for it.
- Keep what the instruction does not target, word for word.
- Write for a recruiter: concrete, specific, active voice, no clichés ("passionate", "dynamic", "results-driven").
- Inline HTML present in the fragment (<b>, <i>, <span style>) may be kept as is.

## Output contract
- Return ONLY one raw JSON object with exactly the keys of the fragment (same shape, same ids). No markdown, no prose.
- If (and only if) the instruction cannot be done truthfully without a fact the CV lacks, return {"question": "<one short, focused question to the candidate, in the CV's language>"} instead.`;

const questionSchema = z.object({ question: z.string().min(5) });

// ─── Helpers ────────────────────────────────────────────────────────────────

function preserveIds<T extends { id?: string }>(next: T[], prev: T[]): T[] {
  return next.length === prev.length ? next.map((item, i) => ({ ...item, id: prev[i]?.id ?? item.id })) : next;
}

/** Skills written by the user in the instruction may be added (user-provided facts). */
function skillsNamedIn(instruction: string, cv: CVData): string[] {
  const text = instruction.toLowerCase();
  return cv.skills.flatMap((g) => g.items.split(",").map((s) => s.trim()).filter((s) => s && text.includes(s.toLowerCase())));
}

// ─── Route Handler ──────────────────────────────────────────────────────────

export async function POST(request: NextRequest) {
  try {
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const rateCheck = checkRateLimit(ip);
    if (!rateCheck.allowed) {
      return rateLimitedResponse(rateCheck.retryAfterMs);
    }

    const body = await readJsonBody<RefineCVRequest>(request);
    if (!body) return apiError("invalid_request", 400);
    const { instruction, cvData, jobDescription, model, apiKey } = body;
    const provider = body.provider ?? providerForModel(model ?? "");
    const backups = readBackups(body);
    const budget = documentBudget(request.signal, "cv");

    if (!instruction || typeof instruction !== "string" || instruction.trim().length < 3) {
      return apiError("invalid_request", 400);
    }

    const inputValidation = resumeSchema.safeParse(cvData);
    if (!inputValidation.success) {
      return apiError("invalid_request", 400, { details: formatZodIssues(inputValidation.error) });
    }

    const atsAdaptation = adaptationConstraintsSchema.optional().safeParse(body.atsAdaptation);
    if (!atsAdaptation.success) {
      return apiError("invalid_request", 400);
    }

    // Scope: enforced HERE, whatever the client shows. Default = the whole CV.
    const scopeParse = cvScopeSchema.optional().safeParse(body.scope);
    if (!scopeParse.success) return apiError("invalid_request", 400);
    const scope: CVScope = scopeParse.data ?? { kind: "cv" };
    const fragment = scope.kind === "cv" ? null : cvScopeFragment(cvData, scope);
    if (scope.kind !== "cv" && !fragment) {
      return apiError("conflict", 409);
    }

    const ctx = experienceGuardContext(cvData);
    const experienceBlock = experiencePromptBlock(ctx.evidence);
    const jobContext = jobDescription?.trim()
      ? `## Target job posting (context only — its requirements are NOT candidate facts):\n${jobDescription.trim()}\n\n`
      : "";
    const opts = { provider, model, apiKey, backups, ...budget };

    let refinedCV: CVData;
    let call;
    if (scope.kind === "cv") {
      const cvForAi = cvForAiPrompt(cvData);
      const userPrompt = `${jobContext}## Current CV (JSON):
${JSON.stringify(cvForAi)}

${experienceBlock}

## User instruction to apply:
${instruction.trim()}

Apply this instruction surgically and return the COMPLETE CV as one JSON object (every top-level key, even unchanged sections).`;
      let result;
      try {
        result = await callForJson(WHOLE_SYSTEM_PROMPT, userPrompt, resumeSchema, opts, cvForAi);
      } catch (err) {
        return aiFailureResponse(err, "refine-cv");
      }
      call = result.call;
      if (!result.ok) {
        return apiError("invalid_output", 502, { details: result.issues });
      }
      refinedCV = result.data;
      // Empty sections are valid input (first internship, self-taught…), so the
      // schema no longer rejects an answer that EMPTIED a section: keep the source.
      for (const key of emptiedSections(refinedCV, cvData)) {
        (refinedCV as unknown as Record<string, unknown>)[key] = cvData[key];
      }
      // Merge by stable id: ids, levels and custom-section identities from the source.
      refinedCV.layout = cvData.layout;
      if (cvData.language) refinedCV.language = cvData.language;
      refinedCV.personalInfo.photo = cvData.personalInfo.photo;
      refinedCV.experiences = preserveIds(refinedCV.experiences, cvData.experiences).map((e) => {
        const src = cvData.experiences.find((s) => s.id && s.id === e.id);
        return src ? { ...e, org: src.org, date: src.date } : e;
      });
      refinedCV.skills = carrySkillLevels(preserveIds(refinedCV.skills, cvData.skills), cvData.skills);
      refinedCV.projects = preserveIds(refinedCV.projects, cvData.projects);
      refinedCV.education = cvData.education;
      refinedCV.customSections =
        refinedCV.customSections && cvData.customSections ? preserveIds(refinedCV.customSections, cvData.customSections) : cvData.customSections;
    } else {
      const patchSchema = cvPatchSchema(scope)!;
      const userPrompt = `${jobContext}## Candidate CV (read-only grounding — the only source of facts):
${cvGroundingText(cvData)}

${experienceBlock}

## Fragment to edit (JSON):
${JSON.stringify(fragment)}

## Candidate's instruction:
${instruction.trim()}

Return the edited fragment as one JSON object with the same keys and ids (or {"question": "..."} if a missing fact is needed).`;
      const answerSchema = z.union([questionSchema, patchSchema]);
      let result;
      try {
        result = await callForJson(SCOPED_SYSTEM_PROMPT, userPrompt, answerSchema, opts);
      } catch (err) {
        return aiFailureResponse(err, "refine-cv");
      }
      call = result.call;
      let patch: Record<string, unknown> | null = null;
      if (result.ok) {
        const data = result.data as Record<string, unknown>;
        if (typeof data.question === "string" && !Object.keys(data).some((k) => k !== "question")) {
          const response: RefineCVResponse = {
            refinedCV: cvData,
            scope,
            question: data.question,
            changes: [],
            guard: { figures: 0, skills: 0, durations: [] },
            experience: experienceSummaryDTO(ctx.evidence),
            ...modelTrace({ provider, model }, call),
          };
          return Response.json(response);
        }
        patch = data;
      } else {
        // The provider returned a whole document instead of a patch: take only the authorized part.
        const whole = resumeSchema.safeParse((() => { try { return JSON.parse(result.raw.replace(/^```(?:json)?|```$/g, "")); } catch { return null; } })());
        if (whole.success) patch = cvScopeFragment({ ...cvData, ...whole.data, layout: cvData.layout } as CVData, scope);
      }
      const merged = patch ? mergeCVPatch(cvData, scope, patch) : null;
      if (!merged) {
        return apiError("invalid_output", 502, { details: result.ok ? [] : result.issues });
      }
      refinedCV = merged;
    }

    // ─── Guards (the same policy for every edit path) ───────────────────────
    const durations = enforceExperienceEvidence(refinedCV, cvData, ctx);
    const allowedNumbers = [...experienceAllowedNumbers(ctx.evidence), ...instructionNumbers(instruction)];
    const allowedSkills = [...(atsAdaptation.data?.allowedSkills ?? []), ...skillsNamedIn(instruction, refinedCV)];
    const factFixes = guardAdaptedCV(refinedCV, cvData, allowedNumbers, allowedSkills);
    if (atsAdaptation.data) refinedCV = guardATSAdaptation(refinedCV, cvData, atsAdaptation.data.blocked);
    if (durations.length) console.warn("[refine-cv] unsupported experience durations corrected:", durations.length);
    if (factFixes.length) console.warn("[refine-cv] unsupported facts reverted:", factFixes.length);

    // Scoped edits: anything outside the scope is the source, byte for byte.
    if (scope.kind !== "cv") {
      const fragmentAfter = cvScopeFragment(refinedCV, scope);
      refinedCV = (fragmentAfter && mergeCVPatch(cvData, scope, fragmentAfter)) || cvData;
    }

    const before = cvScopeText(cvData, scope);
    const after = cvScopeText(refinedCV, scope);
    const response: RefineCVResponse = {
      refinedCV,
      scope,
      changes: before === after ? [] : [{ before, after }],
      guard: {
        figures: factFixes.filter((f) => f.includes("figure")).length,
        skills: factFixes.filter((f) => f.includes("skill")).length,
        durations,
      },
      experience: experienceSummaryDTO(ctx.evidence),
      ...modelTrace({ provider, model }, call),
    };
    return Response.json(response);
  } catch (error) {
    return internalErrorResponse(error, "refine-cv");
  }
}

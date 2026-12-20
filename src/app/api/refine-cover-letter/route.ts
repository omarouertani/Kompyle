import { NextRequest, NextResponse } from "next/server";
import type { CoverLetterData, CVData, RefineCoverLetterRequest, RefineCoverLetterResponse } from "@/types/cv";
import { z } from "zod";
import { coverLetterSchema } from "@/schemas/coverLetterSchema";
import { resumeSchema, formatZodIssues } from "@/schemas/resumeSchema";
import { documentBudget, providerForModel, readBackups } from "@/lib/ai-orchestrator";
import { checkRateLimit } from "@/lib/rate-limiter";
import { apiError, internalErrorResponse, rateLimitedResponse, readJsonBody } from "@/lib/api-response";
import { stripHtml } from "@/utils/strip-html";
import { guardCoverLetter } from "@/lib/fact-guard";
import {
  enforceExperienceEvidenceInLetter,
  experienceAllowedNumbers,
  experienceGuardContext,
  experiencePromptBlock,
  experienceSummaryDTO,
  type ClaimFix,
} from "@/lib/experience-evidence";
import { evidenceMapPromptBlock } from "@/lib/evidence-map";
import { cvGroundingText, letterPatchSchema, letterScopeSchema, letterScopeText, mergeLetterPatch, type LetterScope } from "@/lib/ai-scope";
import { aiFailureResponse, callForJson, instructionNumbers, modelTrace } from "@/lib/ai-route";

const SYSTEM_PROMPT = `You are an elite cover-letter editor. You edit ONE part of a candidate's cover letter following ONE instruction. The candidate's CV is the only source of facts about the candidate.

## Truth (the code checks it: a sentence with an unsupported figure or duration is removed)
- Use only facts from the CV, or facts the user states explicitly in the instruction. An instruction about emphasis or tone is not a new fact. An earlier draft of the letter is not proof of anything.
- Never add seniority, metrics, leadership, team size, years with a technology, certifications or employer facts the CV does not show. Keep the candidate's real level of ownership.
- If the user asks to quantify impact and the CV has no figure, reuse an existing one or ask ONE focused question (see output contract).
- Posting requirements are not candidate facts: never claim a MISSING or UNKNOWN requirement.

## Editing rules
- Change only the part you are given. Keep the letter's voice, language, vouvoiement and the user's own edits outside the instruction's target.
- Prefer one or two specific, supported examples over a list of skills. Short sentences, first person, no clichés ("passionné", "dynamique", "results-driven", "leverage").
- No salutation or sign-off inside paragraphs.

## Output contract
- Return ONLY one raw JSON object with exactly the requested keys. No markdown, no prose.
- If (and only if) a missing fact is required, return {"question": "<one short, focused question, in the letter's language>"} instead.`;

const questionSchema = z.object({ question: z.string().min(5) });

function shapeFor(scope: LetterScope): string {
  if (scope.kind === "subject") return `{"subject": "<the new subject line>"}`;
  if (scope.kind === "paragraph") return `{"paragraph": "<the new paragraph>"}`;
  return `{"subject": "<subject>", "paragraphs": ["<paragraph 1>", "..."]}`;
}

export async function POST(req: NextRequest) {
  try {
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const rateCheck = checkRateLimit(ip);
    if (!rateCheck.allowed) {
      return rateLimitedResponse(rateCheck.retryAfterMs);
    }

    const body = await readJsonBody<RefineCoverLetterRequest>(req);
    if (!body) return apiError("invalid_request", 400);
    const { instruction, coverLetter, jobDescription, model, apiKey } = body;
    const provider = body.provider ?? providerForModel(model ?? "");
    const backups = readBackups(body);
    const budget = documentBudget(req.signal, "letter");

    if (!instruction || typeof instruction !== "string" || instruction.trim().length < 3) {
      return apiError("invalid_request", 400);
    }
    const letterParse = coverLetterSchema.safeParse(coverLetter);
    if (!letterParse.success) {
      return apiError("invalid_request", 400);
    }
    const scopeParse = letterScopeSchema.optional().safeParse(body.scope);
    if (!scopeParse.success) return apiError("invalid_request", 400);
    const scope: LetterScope = scopeParse.data ?? { kind: "letter" };
    if (scope.kind === "paragraph" && scope.index >= coverLetter.paragraphs.length) {
      return apiError("conflict", 409);
    }
    // The selected CV grounds the letter (optional for older clients).
    // A CV that was sent but does not validate is an error: dropping it would
    // let the letter be rewritten with no factual grounding or guards.
    const cvParse = body.cvData ? resumeSchema.safeParse(body.cvData) : null;
    if (cvParse && !cvParse.success) {
      return apiError("invalid_request", 400, { details: formatZodIssues(cvParse.error) });
    }
    const cvData: CVData | null = cvParse ? (body.cvData as CVData) : null;

    const ctx = cvData ? experienceGuardContext(cvData) : null;
    const job = jobDescription?.trim() ?? "";
    const letterForAi: Omit<CoverLetterData, "signature" | "template"> = { ...coverLetter };
    delete (letterForAi as Partial<CoverLetterData>).signature;
    delete (letterForAi as Partial<CoverLetterData>).template;

    const target =
      scope.kind === "subject" ? "the SUBJECT line"
        : scope.kind === "paragraph" ? `PARAGRAPH ${scope.index + 1} (only this one)`
          : "the subject and the body paragraphs";
    const userPrompt = `${job ? `## Target job posting (context — its requirements are NOT candidate facts):\n${job}\n\n` : ""}${cvData ? `## Candidate CV (the only source of candidate facts):\n${cvGroundingText(cvData)}\n\n${experiencePromptBlock(ctx!.evidence)}\n\n${job ? `${evidenceMapPromptBlock(cvData, job)}\n\n` : ""}` : ""}## Current letter (JSON, for context):
${JSON.stringify({ subject: letterForAi.subject, paragraphs: letterForAi.paragraphs })}

## Part to edit: ${target}
${letterScopeText(coverLetter, scope)}

## Candidate's instruction:
${instruction.trim()}

Return ${shapeFor(scope)} (or {"question": "..."}).`;

    let result;
    try {
      result = await callForJson(SYSTEM_PROMPT, userPrompt, z.union([questionSchema, letterPatchSchema(scope)]), { provider, model, apiKey, backups, ...budget });
    } catch (err) {
      return aiFailureResponse(err, "refine-cover-letter");
    }
    if (!result.ok) {
      return apiError("invalid_output", 502, { details: result.issues });
    }
    const data = result.data as Record<string, unknown>;
    const trace = modelTrace({ provider, model }, result.call);
    const experience = ctx ? experienceSummaryDTO(ctx.evidence) : null;
    if (typeof data.question === "string" && Object.keys(data).length === 1) {
      const response: RefineCoverLetterResponse = {
        coverLetter, scope, question: data.question, changes: [], guard: { figures: 0, skills: 0, durations: [] }, experience, ...trace,
      };
      return NextResponse.json(response);
    }

    // Only the scoped text changes: recipient, date, salutation, sign-off, signature, template are kept.
    const merged = mergeLetterPatch(coverLetter, scope, data);
    if (!merged) return apiError("invalid_output", 502);

    // Guards run on the edited part only (the rest is the user's own text).
    const edited = { subject: merged.subject, paragraphs: scope.kind === "paragraph" ? [merged.paragraphs[scope.index]] : merged.paragraphs };
    let durations: ClaimFix[] = [];
    if (ctx) durations = enforceExperienceEvidenceInLetter(edited, ctx);
    // Figures: the CV, the posting, the instruction and the text being edited (already guarded) are the sources.
    const sources: CVData = cvData ?? ({ personalInfo: { summary: "", role: "", techLine: "" }, experiences: [], projects: [], skills: [], education: [], spokenLanguages: [] } as unknown as CVData);
    const guarded = { ...merged, paragraphs: edited.paragraphs } as CoverLetterData;
    const factFixes = guardCoverLetter(guarded, sources, [job, stripHtml(letterScopeText(coverLetter, scope))].join("\n"), [
      ...(ctx ? experienceAllowedNumbers(ctx.evidence) : []),
      ...instructionNumbers(instruction),
    ]);
    let finalLetter: CoverLetterData;
    if (scope.kind === "paragraph") {
      const text = guarded.paragraphs[0] ?? "";
      finalLetter = text
        ? { ...coverLetter, paragraphs: coverLetter.paragraphs.map((p, i) => (i === scope.index ? text : p)) }
        : coverLetter; // everything was unsupported: keep the user's paragraph
    } else if (scope.kind === "subject") {
      finalLetter = { ...coverLetter, subject: edited.subject };
    } else {
      finalLetter = { ...coverLetter, subject: edited.subject, paragraphs: guarded.paragraphs.length ? guarded.paragraphs : coverLetter.paragraphs };
    }

    const before = letterScopeText(coverLetter, scope);
    const after = letterScopeText(finalLetter, scope);
    const response: RefineCoverLetterResponse = {
      coverLetter: finalLetter,
      scope,
      changes: before === after ? [] : [{ before, after }],
      guard: { figures: factFixes.length, skills: 0, durations },
      experience,
      ...trace,
    };
    return NextResponse.json(response);
  } catch (error) {
    return internalErrorResponse(error, "refine-cover-letter");
  }
}

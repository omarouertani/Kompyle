import { NextRequest, NextResponse } from "next/server";
import type { GenerateCoverLetterRequest, GenerateCoverLetterResponse } from "@/types/cv";
import { z } from "zod";
import { resumeSchema, formatZodIssues } from "@/schemas/resumeSchema";
import { coverLetterSchema } from "@/schemas/coverLetterSchema";
import { extractAndValidate } from "@/utils/ai-helpers";
import {
  enforceExperienceEvidenceInLetter,
  experienceAllowedNumbers,
  experienceGuardContext,
  experiencePromptBlock,
  experienceSummaryDTO,
} from "@/lib/experience-evidence";
import { evidenceMapPromptBlock } from "@/lib/evidence-map";
import { instructionNumbers, modelTrace } from "@/lib/ai-route";
import { documentBudget, callWithFallback, providerForModel, readBackups } from "@/lib/ai-orchestrator";
import { checkRateLimit } from "@/lib/rate-limiter";
import { aiFailureResponse, apiError, internalErrorResponse, rateLimitedResponse, readJsonBody } from "@/lib/api-response";
import { cvForAiPrompt } from "@/lib/cv-payload";
import { guardCoverLetter } from "@/lib/fact-guard";

let COVER_LETTER_SCHEMA_JSON = "";
try {
  COVER_LETTER_SCHEMA_JSON = JSON.stringify(z.toJSONSchema(coverLetterSchema));
} catch {
  COVER_LETTER_SCHEMA_JSON = "";
}

const SYSTEM_PROMPT = `You write cover letters the way a thoughtful candidate would write their own: a real person talking to another person about why this job, why them, and what they would do there. Not a template, not a list of adjectives, not a LinkedIn post.

## Truth first (the code checks it: a sentence with an invented figure is deleted)
1. Use ONLY facts from the CV: roles, companies, projects, tools, results, studies. Never invent an experience, a skill, a diploma, a figure or an anecdote.
2. Figures: only the CV's own figures (or the posting's, when you speak about the company). Experience duration: only what EXPERIENCE EVIDENCE allows, never rounded up. Career length is not experience with a given skill.
2b. Keep the candidate's real level of ownership (contributed ≠ led). Never add seniority, team size, certifications or employer facts. The candidate's optional preference sets emphasis or tone; it is not a source of facts.
3. Never claim a requirement the CV does not prove. If the posting asks for something missing, do not pretend: show the closest real experience or the speed of learning shown in the CV, briefly and honestly.
4. recipientCompany, recipientName, recipientAddress: ONLY if written in the posting, otherwise "" (never "Hiring Manager", "L'entreprise", "The company").

## What makes it human and convincing
- Length: 250-380 words in the body, 3 or 4 short paragraphs. Short sentences, active voice, first person.
- Opening (2-3 sentences): start with the company or the job itself, never with "I am writing to apply…" / "Je me permets de…" / "Suite à votre annonce…". Say concretely what draws the candidate to THIS role (its mission, its product, its tech, its challenges as stated in the posting) and connect it to who the candidate is.
- The story (1-2 paragraphs): the candidate's path as a thread — where they come from, what they built, what they learned — told through ONE or TWO concrete CV examples that answer the posting's main needs. Show, don't list: what the situation was, what they did, what came of it (only if the CV says). Do not repeat the CV line by line.
- The person: one or two qualities the examples demonstrate (curiosity, rigor, team spirit…), shown by facts, never as a bare adjective list ("dynamique, motivé, rigoureux").
- Forward look ("nous" / "together"): what the candidate wants to bring and learn in this team, with genuine, measured enthusiasm — confident, never begging, never arrogant.
- Closing: a natural, warm invitation to talk, then the sign-off.
- Mirror 3-5 of the posting's key terms naturally (ATS-friendly) — no keyword stuffing.
- Banned: clichés and filler ("passionné", "dynamique", "force de proposition", "team player", "results-driven", "I believe I would be a great fit", "leverage", "synergy"), em-dash flourishes, rhetorical questions, emojis.

## Language and form
- Write in the LANGUAGE OF THE JOB POSTING. French: natural modern French (vouvoiement), invisible "vous / moi / nous" flow, salutation "Madame, Monsieur," unless a name is given, sign-off such as "Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées." or a lighter "Bien cordialement," for startups. English: "Dear Hiring Team," (or the name), sign-off "Best regards," / "Sincerely,".
- date: the provided today's date in the letter's language.
- subject: specific ("Candidature – Développeuse Full-Stack (H/F)" / "Application – Full-Stack Developer").
- paragraphs: the body only (no salutation, no sign-off inside).

## Output contract
- Return ONLY one raw JSON object — no markdown fences, no comments, no prose before or after.
- It MUST validate against this exact JSON schema:

${COVER_LETTER_SCHEMA_JSON}`;

function buildCorrectionPrompt(originalUserPrompt: string, issues: string[]): string {
  return `${originalUserPrompt}

## Your previous answer was REJECTED
It failed strict schema validation with these errors:
${issues.map((issue) => `- ${issue}`).join("\n")}

Return ONLY a corrected raw JSON object that fixes these errors and fully respects the schema and all rules above. No markdown, no commentary.`;
}

export async function POST(req: NextRequest) {
  try {
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const rateCheck = checkRateLimit(ip);
    if (!rateCheck.allowed) {
      return rateLimitedResponse(rateCheck.retryAfterMs);
    }

    const body = await readJsonBody<GenerateCoverLetterRequest>(req);
    if (!body) return apiError("invalid_request", 400);
    const { jobDescription, cvData, model, apiKey } = body;
    const instruction = typeof body.instruction === "string" ? body.instruction.trim().slice(0, 2000) : "";
    const provider = body.provider ?? providerForModel(model ?? "");
    // Autres clés gratuites de l'utilisateur, si le secours est activé (opt-in).
    const backups = readBackups(body);
    const budget = documentBudget(req.signal, "letter");

    if (!jobDescription || typeof jobDescription !== "string" || jobDescription.trim().length < 20) {
      return apiError("invalid_request", 400);
    }

    const inputValidation = resumeSchema.safeParse(cvData);
    if (!inputValidation.success) {
      return apiError("invalid_request", 400, { details: formatZodIssues(inputValidation.error) });
    }

    // Layout + photo retirés avant l'envoi à l'IA (inutiles, gonflent le contexte).
    const cvForAi = cvForAiPrompt(cvData);

    // Date fournie dans les deux langues : le modèle choisit celle de l'offre.
    const today = new Date();
    const todayFr = today.toLocaleDateString("fr-FR", { year: "numeric", month: "long", day: "numeric" });
    const todayEn = today.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });

    const ctx = experienceGuardContext(cvData);
    const userPrompt = `Today's date — French format: ${todayFr} · English format: ${todayEn}

=== JOB POSTING ===
${jobDescription}

=== CANDIDATE'S CV (JSON) ===
${JSON.stringify(cvForAi)}

=== FIXED FACTS ===
${experiencePromptBlock(ctx.evidence)}

${evidenceMapPromptBlock(cvData, jobDescription)}
${instruction ? `
=== CANDIDATE'S PREFERENCE (emphasis/tone only — not a source of facts) ===
${instruction}
` : ""}
Before writing, identify silently: (1) what this company/team does and needs according to the posting (mandatory first), (2) the ONE or TWO CV facts with DIRECT evidence that best answer those needs — specific examples beat a list of skills, (3) the thread of the candidate’s path. Then write the letter in the language of the job posting. Return only the JSON object.`;

    let result;
    try {
      result = await callWithFallback(SYSTEM_PROMPT, userPrompt, {
        provider, model, apiKey, backups, ...budget,
        accepts: text => extractAndValidate(text, coverLetterSchema).success,
      });
    } catch (err) {
      return aiFailureResponse(err, "generate-cover-letter");
    }

    const { text: rawResponse, model: usedModel } = result;

    // Extract + repair + validate avec self-healing retry (même pipeline que /api/adapt-cv)
    let validation = extractAndValidate(rawResponse, coverLetterSchema);

    if (!validation.success) {
      console.warn("Cover letter failed validation, retrying with self-correction...", validation.issues);
      try {
        const correctionPrompt = buildCorrectionPrompt(userPrompt, validation.issues);
        const retryResult = await callWithFallback(SYSTEM_PROMPT, correctionPrompt, { provider, model: usedModel, apiKey, backups, ...budget });
        validation = extractAndValidate(retryResult.text, coverLetterSchema);
      } catch (retryError) {
        console.error("Self-correction retry failed:", retryError);
      }
    }

    if (!validation.success) {
      return apiError("invalid_output", 502, { details: validation.issues });
    }

    const durations = enforceExperienceEvidenceInLetter(validation.data, ctx);
    if (durations.length > 0) console.warn("[cover-letter] unsupported experience durations corrected:", durations.length);
    // Garde-fou : une phrase avec un chiffre absent du CV et de l’offre est retirée.
    const factFixes = guardCoverLetter(validation.data, cvData, jobDescription, [...experienceAllowedNumbers(ctx.evidence), ...instructionNumbers(instruction)]);
    if (factFixes.length > 0) console.warn("[cover-letter] unsupported facts removed:", factFixes.length);

    const response: GenerateCoverLetterResponse = {
      coverLetter: validation.data,
      guard: { figures: factFixes.length, skills: 0, durations },
      experience: experienceSummaryDTO(ctx.evidence),
      ...modelTrace({ provider, model }, result),
    };
    return NextResponse.json(response);
  } catch (error) {
    return internalErrorResponse(error, "generate-cover-letter");
  }
}

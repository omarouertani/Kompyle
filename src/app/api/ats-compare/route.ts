import { NextRequest } from "next/server";
import type { CVData } from "@/types/cv";
import { resumeSchema, formatZodIssues } from "@/schemas/resumeSchema";
import { apiError, internalErrorResponse, rateLimitedResponse } from "@/lib/api-response";
import { checkRateLimit } from "@/lib/rate-limiter";
import { compareVersions } from "@/lib/ats/compare";

/** Same posting, two versions of a CV: local score and requirements before and after. No AI, no network. */
export async function POST(request: NextRequest) {
  try {
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    // Own quota: it runs after an adaptation and must not use up the audits.
    const rate = checkRateLimit(`compare:${ip}`, { max: 30 });
    if (!rate.allowed) return rateLimitedResponse(rate.retryAfterMs);

    let body: { jobDescription?: unknown; before?: unknown; after?: unknown };
    try {
      body = await request.json();
    } catch {
      return apiError("invalid_request", 400);
    }
    const posting = body?.jobDescription;
    if (typeof posting !== "string" || posting.trim().length < 20) return apiError("invalid_request", 400);
    for (const cv of [body.before, body.after]) {
      const valid = resumeSchema.safeParse(cv);
      if (!valid.success) return apiError("invalid_request", 400, { details: formatZodIssues(valid.error) });
    }
    return Response.json(compareVersions(body.before as CVData, body.after as CVData, posting));
  } catch (error) {
    return internalErrorResponse(error, "ats-compare");
  }
}

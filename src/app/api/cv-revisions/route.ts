import { NextRequest, NextResponse } from "next/server";
import pool from "@/lib/db";
import { apiError, readJsonBody } from "@/lib/api-response";
import { ensureRevisionsTable, isUuid, MAX_REVISIONS, REVISION_NAME_MAX } from "@/lib/revisions-db";

/**
 * Named revisions of one document (`profile_id` = the row of a profile, job
 * version and language). Listing never sends the CV itself; `GET /[id]` does.
 */

function storageFailure(err: unknown, route: string): Response {
  if ((err as { code?: unknown } | null)?.code === "23503") return apiError("not_found", 404);
  console.error(`[${route}] database error:`, (err as { code?: unknown } | null)?.code ?? (err instanceof Error ? err.name : typeof err));
  return apiError("storage_unavailable", 503);
}

export async function GET(req: NextRequest) {
  const profileId = req.nextUrl.searchParams.get("profile_id");
  if (!isUuid(profileId)) return apiError("invalid_request", 400);
  try {
    await ensureRevisionsTable();
    const { rows } = await pool.query(
      "SELECT id, profile_id, name, template, auto, created_at FROM cv_revisions WHERE profile_id = $1 ORDER BY created_at DESC LIMIT $2",
      [profileId, MAX_REVISIONS],
    );
    return NextResponse.json(rows);
  } catch (err) {
    return storageFailure(err, "cv-revisions GET");
  }
}

export async function POST(req: NextRequest) {
  const body = await readJsonBody<Record<string, unknown>>(req);
  if (!body) return apiError("invalid_request", 400);
  const name = typeof body.name === "string" ? body.name.trim().slice(0, REVISION_NAME_MAX) : "";
  const template = typeof body.template === "string" && body.template ? body.template : "default";
  if (!isUuid(body.profile_id) || !name || !body.cv_data || typeof body.cv_data !== "object") {
    return apiError("invalid_request", 400);
  }
  try {
    await ensureRevisionsTable();
    const { rows } = await pool.query(
      `INSERT INTO cv_revisions (profile_id, name, template, cv_data, auto)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, profile_id, name, template, auto, created_at`,
      [body.profile_id, name, template, JSON.stringify(body.cv_data), body.auto === true],
    );
    // Keep the newest MAX_REVISIONS: automatic ones are dropped before named ones.
    await pool.query(
      `DELETE FROM cv_revisions WHERE id IN (
         SELECT id FROM cv_revisions WHERE profile_id = $1
         ORDER BY auto ASC, created_at DESC OFFSET $2
       )`,
      [body.profile_id, MAX_REVISIONS],
    );
    return NextResponse.json(rows[0], { status: 201 });
  } catch (err) {
    return storageFailure(err, "cv-revisions POST");
  }
}

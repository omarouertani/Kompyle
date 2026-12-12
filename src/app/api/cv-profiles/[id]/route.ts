import { NextRequest, NextResponse } from "next/server";
import { applicationCvRevision } from "@/lib/applications";
import type { CVData } from "@/types/cv";
import pool from "@/lib/db";
import { apiError, readJsonBody } from "@/lib/api-response";

function storageFailure(err: unknown, route: string): Response {
  if ((err as { code?: unknown } | null)?.code === "23505") return apiError("conflict", 409);
  console.error(`[${route}] database error:`, (err as { code?: unknown } | null)?.code ?? (err instanceof Error ? err.name : typeof err));
  return apiError("storage_unavailable", 503);
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  try {
    if (req.nextUrl.searchParams.has("revision")) {
      const { rows } = await pool.query<{ cv_data: CVData }>("SELECT cv_data FROM cv_profiles WHERE id = $1", [id]);
      return rows.length ? NextResponse.json({ revision: applicationCvRevision(rows[0].cv_data) }) : apiError("not_found", 404);
    }
    const { rows } = await pool.query("SELECT * FROM cv_profiles WHERE id = $1", [id]);
    if (rows.length === 0) return apiError("not_found", 404);
    return NextResponse.json(rows[0]);
  } catch (err) {
    return storageFailure(err, "cv-profiles GET id");
  }
}

/**
 * Partial update. `cover_letter` is written whenever the key is PRESENT
 * (including `null`, which clears the letter); an absent key keeps it.
 * Answers the row's `id` and `updated_at` only: the client tracks what it
 * sent, not what came back.
 */
export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const body = await readJsonBody<Record<string, unknown>>(req);
  if (!body) return apiError("invalid_request", 400);
  const str = (v: unknown) => (typeof v === "string" && v ? v : null);
  const hasLetter = Object.prototype.hasOwnProperty.call(body, "cover_letter");
  const cvData = body.cv_data && typeof body.cv_data === "object" ? JSON.stringify(body.cv_data) : null;

  try {
    const { rows } = await pool.query(
      `UPDATE cv_profiles
       SET slug = COALESCE($2, slug),
           name = COALESCE($3, name),
           locale = COALESCE($4, locale),
           template = COALESCE($5, template),
           cv_data = COALESCE($6, cv_data),
           cover_letter = CASE WHEN $8 THEN $7::jsonb ELSE cover_letter END,
           updated_at = now()
       WHERE id = $1
       RETURNING id, updated_at`,
      [
        id,
        str(body.slug),
        str(body.name),
        str(body.locale),
        str(body.template),
        cvData,
        hasLetter && body.cover_letter != null ? JSON.stringify(body.cover_letter) : null,
        hasLetter,
      ]
    );

    if (rows.length === 0) return apiError("not_found", 404);
    return NextResponse.json(rows[0]);
  } catch (err) {
    return storageFailure(err, "cv-profiles PUT");
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  try {
    const { rowCount } = await pool.query("DELETE FROM cv_profiles WHERE id = $1", [id]);
    if (rowCount === 0) return apiError("not_found", 404);
    return NextResponse.json({ deleted: true });
  } catch (err) {
    return storageFailure(err, "cv-profiles DELETE id");
  }
}

import { NextRequest, NextResponse } from "next/server";
import pool from "@/lib/db";
import { apiError, readJsonBody } from "@/lib/api-response";
import { ensureRevisionsTable, isUuid, REVISION_NAME_MAX } from "@/lib/revisions-db";

function storageFailure(err: unknown, route: string): Response {
  console.error(`[${route}] database error:`, (err as { code?: unknown } | null)?.code ?? (err instanceof Error ? err.name : typeof err));
  return apiError("storage_unavailable", 503);
}

/** One revision with its CV (to restore it). */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) return apiError("not_found", 404);
  try {
    await ensureRevisionsTable();
    const { rows } = await pool.query("SELECT * FROM cv_revisions WHERE id = $1", [id]);
    if (rows.length === 0) return apiError("not_found", 404);
    return NextResponse.json(rows[0]);
  } catch (err) {
    return storageFailure(err, "cv-revisions GET id");
  }
}

/** Rename. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await readJsonBody<Record<string, unknown>>(req);
  const name = typeof body?.name === "string" ? body.name.trim().slice(0, REVISION_NAME_MAX) : "";
  if (!isUuid(id) || !name) return apiError("invalid_request", 400);
  try {
    await ensureRevisionsTable();
    const { rows } = await pool.query("UPDATE cv_revisions SET name = $2, auto = false WHERE id = $1 RETURNING id, name", [id, name]);
    if (rows.length === 0) return apiError("not_found", 404);
    return NextResponse.json(rows[0]);
  } catch (err) {
    return storageFailure(err, "cv-revisions PATCH");
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) return apiError("not_found", 404);
  try {
    await ensureRevisionsTable();
    const { rowCount } = await pool.query("DELETE FROM cv_revisions WHERE id = $1", [id]);
    if (rowCount === 0) return apiError("not_found", 404);
    return NextResponse.json({ deleted: true });
  } catch (err) {
    return storageFailure(err, "cv-revisions DELETE");
  }
}

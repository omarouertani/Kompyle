import { layoutForTemplate } from "@/lib/cv-layout";
import { DEFAULT_TEMPLATE } from "@/lib/cv-templates";
import { NextRequest, NextResponse } from "next/server";
import pool from "@/lib/db";
import { apiError, readJsonBody } from "@/lib/api-response";

/**
 * Profile library. Every failure answers a normalized error (`api-error.ts`):
 * a database that cannot be read is `storage_unavailable` (503), never an
 * empty list — the client must not mistake it for a confirmed empty library.
 */

const isUniqueViolation = (err: unknown) => (err as { code?: unknown } | null)?.code === "23505";

function storageFailure(err: unknown, route: string): Response {
  if (isUniqueViolation(err)) return apiError("conflict", 409);
  console.error(`[${route}] database error:`, (err as { code?: unknown } | null)?.code ?? (err instanceof Error ? err.name : typeof err));
  return apiError("storage_unavailable", 503);
}

const withLayout = (cv: Record<string, unknown>, template: string) =>
  JSON.stringify(cv.layout ? cv : { ...cv, layout: layoutForTemplate(template) });

export async function GET(req: NextRequest) {
  const locale = req.nextUrl.searchParams.get("locale");
  const slug = req.nextUrl.searchParams.get("slug");

  let query = "SELECT id, slug, name, locale, template, cv_data, cover_letter, original_cv, is_adaptation, parent_id, created_at, updated_at FROM cv_profiles";
  const conditions: string[] = [];
  const params: string[] = [];

  if (locale) {
    params.push(locale);
    conditions.push(`locale = $${params.length}`);
  }
  if (slug) {
    params.push(slug);
    conditions.push(`slug = $${params.length}`);
  }

  if (conditions.length > 0) {
    query += " WHERE " + conditions.join(" AND ");
  }

  query += " ORDER BY name, locale";

  try {
    const { rows } = await pool.query(query, params);
    return NextResponse.json(rows);
  } catch (err) {
    return storageFailure(err, "cv-profiles GET");
  }
}

interface VersionInput {
  locale?: unknown;
  cv_data?: unknown;
}

/**
 * Creates one row, or — with `versions` — every language of a main profile in
 * ONE statement (atomic: all languages are created, or none). A slug already
 * used in one of these languages answers 409 `conflict` (no duplicate profile).
 */
export async function POST(req: NextRequest) {
  const body = await readJsonBody<Record<string, unknown>>(req);
  if (!body) return apiError("invalid_request", 400);
  const { slug, name, locale, template, cv_data, cover_letter, original_cv, is_adaptation, parent_id, versions } = body;
  const tpl = typeof template === "string" && template ? template : DEFAULT_TEMPLATE;

  if (typeof slug !== "string" || !slug || typeof name !== "string" || !name) {
    return apiError("invalid_request", 400);
  }

  if (Array.isArray(versions)) {
    const list = (versions as VersionInput[]).filter(
      (v) => v && typeof v.locale === "string" && v.cv_data && typeof v.cv_data === "object",
    );
    if (list.length === 0 || list.length !== versions.length || list.length > 4) return apiError("invalid_request", 400);
    const params: unknown[] = [slug, name, tpl];
    const values = list.map((v) => {
      params.push(v.locale, withLayout(v.cv_data as Record<string, unknown>, tpl));
      return `($1, $2, $${params.length - 1}, $3, $${params.length}, false, null)`;
    });
    try {
      const { rows } = await pool.query(
        `INSERT INTO cv_profiles (slug, name, locale, template, cv_data, is_adaptation, parent_id)
         VALUES ${values.join(", ")}
         RETURNING *`,
        params,
      );
      return NextResponse.json(rows, { status: 201 });
    } catch (err) {
      return storageFailure(err, "cv-profiles POST");
    }
  }

  if (!cv_data || typeof cv_data !== "object") return apiError("invalid_request", 400);

  try {
    const { rows } = await pool.query(
      `INSERT INTO cv_profiles (slug, name, locale, template, cv_data, cover_letter, original_cv, is_adaptation, parent_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [
        slug,
        name,
        typeof locale === "string" && locale ? locale : "fr",
        tpl,
        withLayout(cv_data as Record<string, unknown>, tpl),
        cover_letter ? JSON.stringify(cover_letter) : null,
        original_cv ? JSON.stringify(original_cv) : null,
        is_adaptation === true,
        typeof parent_id === "string" && parent_id ? parent_id : null,
      ]
    );

    return NextResponse.json(rows[0], { status: 201 });
  } catch (err) {
    return storageFailure(err, "cv-profiles POST");
  }
}

/** Renames every language of a main profile in one statement (atomic). */
export async function PATCH(req: NextRequest) {
  const body = await readJsonBody<{ slug?: unknown; name?: unknown }>(req);
  const slug = typeof body?.slug === "string" ? body.slug : "";
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (!slug || !name) return apiError("invalid_request", 400);
  try {
    const { rows } = await pool.query(
      "UPDATE cv_profiles SET name = $2, updated_at = now() WHERE slug = $1 AND is_adaptation = false RETURNING id",
      [slug, name],
    );
    if (rows.length === 0) return apiError("not_found", 404);
    return NextResponse.json({ updated: rows.length });
  } catch (err) {
    return storageFailure(err, "cv-profiles PATCH");
  }
}

/** Deletes every language of a main profile in one statement (atomic). */
export async function DELETE(req: NextRequest) {
  const slug = req.nextUrl.searchParams.get("slug");
  if (!slug) return apiError("invalid_request", 400);
  try {
    const { rowCount } = await pool.query("DELETE FROM cv_profiles WHERE slug = $1 AND is_adaptation = false", [slug]);
    if (rowCount === 0) return apiError("not_found", 404);
    return NextResponse.json({ deleted: rowCount });
  } catch (err) {
    return storageFailure(err, "cv-profiles DELETE");
  }
}

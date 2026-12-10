import { layoutForTemplate } from "@/lib/cv-layout";
import { DEFAULT_TEMPLATE } from "@/lib/cv-templates";
import { NextRequest, NextResponse } from "next/server";
import pool from "@/lib/db";
import { apiError, readJsonBody } from "@/lib/api-response";
import { ensureApplicationTables } from "@/lib/applications-db";
import { duplicateProfileSql, ensureProfileLibrary, profileRoots } from "@/lib/profile-library-db";
import { isCVLang } from "@/lib/cv-i18n";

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

  if (slug && req.nextUrl.searchParams.has("deletionImpact")) {
    try {
      await ensureApplicationTables();
      const { rows } = await pool.query(`
        WITH roots AS (SELECT id FROM cv_profiles WHERE slug = $1 AND ${profileRoots})
        SELECT id, data->>'title' AS title, data->>'company' AS company FROM job_applications
        WHERE data->>'documentId' IN (SELECT id::text FROM roots
          UNION ALL SELECT id::text FROM cv_profiles WHERE parent_id IN (SELECT id FROM roots))
        ORDER BY title, company
      `, [slug]);
      return NextResponse.json(rows);
    } catch (err) {
      return storageFailure(err, "cv-profiles deletion impact");
    }
  }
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

  query = `SELECT cv.*, COALESCE(p.favorite, false) AS favorite, COALESCE(p.archived, false) AS archived
    FROM (${query}) cv LEFT JOIN cv_profile_preferences p ON p.slug = cv.slug ORDER BY cv.name, cv.locale`;

  try {
    await ensureProfileLibrary();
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

  if (typeof body.duplicate_from === "string" && body.duplicate_from) {
    try {
      const { rows } = await pool.query(duplicateProfileSql, [body.duplicate_from, slug, name]);
      return rows.length ? NextResponse.json(rows, { status: 201 }) : apiError("not_found", 404);
    } catch (err) {
      return storageFailure(err, "cv-profiles duplicate");
    }
  }

  if (body.add_language === true) {
    if (!isCVLang(locale) || !cv_data || typeof cv_data !== "object" || Array.isArray(cv_data)) {
      return apiError("invalid_request", 400);
    }
    try {
      const { rows } = await pool.query(`
        INSERT INTO cv_profiles (slug, name, locale, template, cv_data)
        SELECT slug, name, $2, $3, $4 FROM cv_profiles WHERE slug = $1 AND NOT is_adaptation
        ORDER BY locale LIMIT 1
        RETURNING *
      `, [slug, locale, tpl, withLayout(cv_data as Record<string, unknown>, tpl)]);
      return rows.length ? NextResponse.json(rows[0], { status: 201 }) : apiError("not_found", 404);
    } catch (err) {
      return storageFailure(err, "cv-profiles add language");
    }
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

/** Edits the shared profile name or its library preferences. */
export async function PATCH(req: NextRequest) {
  const body = await readJsonBody<{ slug?: unknown; name?: unknown; favorite?: unknown; archived?: unknown }>(req);
  const slug = typeof body?.slug === "string" ? body.slug : "";
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const favorite = typeof body?.favorite === "boolean" ? body.favorite : null;
  const archived = typeof body?.archived === "boolean" ? body.archived : null;
  if (!slug || (!name && favorite === null && archived === null)) return apiError("invalid_request", 400);
  try {
    if (favorite !== null || archived !== null) {
      await ensureProfileLibrary();
      const { rows } = await pool.query(`
        INSERT INTO cv_profile_preferences (slug, favorite, archived)
        SELECT $1, COALESCE($2::boolean, false), COALESCE($3::boolean, false)
        WHERE EXISTS (SELECT 1 FROM cv_profiles WHERE slug = $1 AND ${profileRoots})
        ON CONFLICT (slug) DO UPDATE
          SET favorite = COALESCE($2, cv_profile_preferences.favorite),
              archived = COALESCE($3, cv_profile_preferences.archived)
        RETURNING favorite, archived
      `, [slug, favorite, archived]);
      return rows.length ? NextResponse.json(rows[0]) : apiError("not_found", 404);
    }
    const { rows } = await pool.query(
      `UPDATE cv_profiles SET name = $2, updated_at = now() WHERE slug = $1 AND ${profileRoots} RETURNING id`,
      [slug, name],
    );
    if (rows.length === 0) return apiError("not_found", 404);
    return NextResponse.json({ updated: rows.length });
  } catch (err) {
    return storageFailure(err, "cv-profiles PATCH");
  }
}

/** Cascades to adaptations and revisions in the same operation. */
export async function DELETE(req: NextRequest) {
  const slug = req.nextUrl.searchParams.get("slug");
  if (!slug) return apiError("invalid_request", 400);
  try {
    await ensureProfileLibrary();
    const { rows } = await pool.query(`
      WITH deleted AS (DELETE FROM cv_profiles WHERE slug = $1 AND ${profileRoots} RETURNING id),
      preferences AS (DELETE FROM cv_profile_preferences WHERE slug = $1)
      SELECT id FROM deleted
    `, [slug]);
    if (rows.length === 0) return apiError("not_found", 404);
    return NextResponse.json({ deleted: rows.length });
  } catch (err) {
    return storageFailure(err, "cv-profiles DELETE");
  }
}

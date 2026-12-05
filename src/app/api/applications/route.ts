import { z } from "zod";
import db from "@/lib/db";
import { apiError, readJsonBody } from "@/lib/api-response";
import { applicationAuditSchema, applicationFormSchema, type Application } from "@/lib/applications";
import { applicationColumns, applicationStorageFailure, ensureApplicationTables } from "@/lib/applications-db";

export async function GET() {
  try {
    await ensureApplicationTables();
    const { rows } = await db.query<{ application: Application }>(`SELECT ${applicationColumns} FROM job_applications ORDER BY created_at DESC`);
    return Response.json(rows.map((row) => row.application));
  } catch (error) {
    return applicationStorageFailure(error);
  }
}

export async function POST(request: Request) {
  const input = applicationFormSchema.extend({ id: z.uuid(), audit: applicationAuditSchema.nullish() }).safeParse(await readJsonBody(request));
  if (!input.success) return apiError("invalid_request", 400);
  const { id, audit, ...data } = input.data;
  try {
    await ensureApplicationTables();
    const { rows } = await db.query<{ application: Application }>(
      `INSERT INTO job_applications (id, data, audit, history)
       VALUES ($1, $2::jsonb, $3::jsonb, jsonb_build_array(jsonb_build_object('at', now(), 'stage', $2::jsonb->>'stage')))
       ON CONFLICT (id) DO UPDATE SET id = EXCLUDED.id RETURNING ${applicationColumns}`,
      [id, JSON.stringify(data), audit ? JSON.stringify(audit) : null],
    );
    return Response.json(rows[0].application, { status: 201 });
  } catch (error) {
    return applicationStorageFailure(error);
  }
}

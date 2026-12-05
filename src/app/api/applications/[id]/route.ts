import { z } from "zod";
import db from "@/lib/db";
import { apiError, readJsonBody } from "@/lib/api-response";
import { applicationAuditSchema, applicationFormSchema, type Application } from "@/lib/applications";
import { applicationColumns, applicationStorageFailure, ensureApplicationTables } from "@/lib/applications-db";

const editSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("edit"), revision: z.number().int().positive(), data: applicationFormSchema }),
  z.object({
    action: z.literal("audit"),
    documentId: z.uuid().nullable(),
    posting: z.string().trim().max(60_000),
    audit: applicationAuditSchema,
  }),
]);

export async function PATCH(request: Request, context: RouteContext<"/api/applications/[id]">) {
  const { id } = await context.params;
  const input = editSchema.safeParse(await readJsonBody(request));
  if (!z.uuid().safeParse(id).success || !input.success) return apiError("invalid_request", 400);
  try {
    await ensureApplicationTables();
    const edit = input.data;
    const result = edit.action === "edit"
      ? await db.query<{ application: Application }>(
        `UPDATE job_applications SET
           audit = CASE WHEN data->>'posting' = $2::jsonb->>'posting'
                          AND data->'documentId' = $2::jsonb->'documentId' THEN audit ELSE NULL END,
           history = CASE WHEN data->>'stage' = $2::jsonb->>'stage' THEN history
                          ELSE history || jsonb_build_array(jsonb_build_object('at', now(), 'stage', $2::jsonb->>'stage')) END,
           data = $2::jsonb, revision = revision + 1
         WHERE id = $1 AND revision = $3 RETURNING ${applicationColumns}`,
        [id, JSON.stringify(edit.data), edit.revision],
      )
      : await db.query<{ application: Application }>(
        `UPDATE job_applications SET audit = $2::jsonb
         WHERE id = $1 AND data->>'posting' = $3 AND data->>'documentId' IS NOT DISTINCT FROM $4::text
           AND (audit IS NULL OR (audit->>'checkedAt')::timestamptz <= ($2::jsonb->>'checkedAt')::timestamptz)
         RETURNING ${applicationColumns}`,
        [id, JSON.stringify(edit.audit), edit.posting, edit.documentId],
      );
    return result.rowCount ? Response.json(result.rows[0].application) : apiError("conflict", 409);
  } catch (error) {
    return applicationStorageFailure(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext<"/api/applications/[id]">) {
  const { id } = await context.params;
  if (!z.uuid().safeParse(id).success) return apiError("invalid_request", 400);
  try {
    await ensureApplicationTables();
    await db.query("DELETE FROM job_applications WHERE id = $1", [id]);
    return new Response(null, { status: 204 });
  } catch (error) {
    return applicationStorageFailure(error);
  }
}

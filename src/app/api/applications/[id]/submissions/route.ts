import { z } from "zod";
import db from "@/lib/db";
import { apiError } from "@/lib/api-response";
import { applicationFileType, MAX_APPLICATION_FILES, MAX_APPLICATION_FILE_BYTES, type Submission } from "@/lib/applications";
import { applicationStorageFailure, ensureApplicationTables } from "@/lib/applications-db";

type Context = RouteContext<"/api/applications/[id]/submissions">;

export async function GET(_request: Request, { params }: Context) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return apiError("invalid_request", 400);
  try {
    await ensureApplicationTables();
    const { rows } = await db.query<Submission>(
      `SELECT id, sent_on::text AS "sentOn",
        (SELECT jsonb_agg(entry.value - 'content' ORDER BY entry.position)
         FROM jsonb_array_elements(files) WITH ORDINALITY AS entry(value, position)) AS files
       FROM job_application_submissions WHERE application_id = $1 ORDER BY sent_on DESC, id DESC`,
      [id],
    );
    return Response.json(rows);
  } catch (error) {
    return applicationStorageFailure(error);
  }
}

export async function POST(request: Request, { params }: Context) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return apiError("invalid_request", 400);
  if (Number(request.headers.get("content-length")) > MAX_APPLICATION_FILES * MAX_APPLICATION_FILE_BYTES + 65_536) {
    return apiError("too_large", 413);
  }
  const body = await request.formData().catch(() => null);
  if (!body) return apiError("invalid_request", 400);
  const submissionId = body.get("id");
  const sentOn = body.get("sentOn");
  if (!z.uuid().safeParse(submissionId).success || !z.iso.date().safeParse(sentOn).success) return apiError("invalid_request", 400);
  const files = body.getAll("files");
  if (!files.length || files.length > MAX_APPLICATION_FILES ||
      !files.every((f): f is File => typeof f !== "string" && f.name.length <= 240 &&
        !!applicationFileType(f.name) && f.size > 0 && f.size <= MAX_APPLICATION_FILE_BYTES)) {
    return apiError("invalid_request", 400);
  }

  try {
    await ensureApplicationTables();
    const attachments = await Promise.all(files.map(async (file) => ({
      name: file.name,
      size: file.size,
      content: Buffer.from(await file.arrayBuffer()).toString("base64"),
    })));
    const result = await db.query<{ present: boolean }>(
      `WITH added AS (
         INSERT INTO job_application_submissions (id, application_id, sent_on, files)
         SELECT $2, id, $3, $4 FROM job_applications WHERE id = $1
         ON CONFLICT (id) DO NOTHING RETURNING application_id
       ), advanced AS (
         UPDATE job_applications
         SET data = jsonb_set(data, '{stage}', '"sent"'),
             history = history || jsonb_build_array(jsonb_build_object('at', now(), 'stage', 'sent')),
             revision = revision + 1
         WHERE id IN (SELECT application_id FROM added) AND data->>'stage' = 'preparing'
       )
       SELECT EXISTS (SELECT 1 FROM job_applications WHERE id = $1) AS present`,
      [id, submissionId, sentOn, JSON.stringify(attachments)],
    );
    return result.rows[0]?.present ? Response.json({ id: submissionId }, { status: 201 }) : apiError("not_found", 404);
  } catch (error) {
    return applicationStorageFailure(error);
  }
}

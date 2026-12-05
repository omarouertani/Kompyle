import { z } from "zod";
import db from "@/lib/db";
import { apiError } from "@/lib/api-response";
import { applicationFileType, MAX_APPLICATION_FILES } from "@/lib/applications";
import { applicationStorageFailure, ensureApplicationTables } from "@/lib/applications-db";

export async function GET(_request: Request, context: RouteContext<"/api/applications/[id]/submissions/[submissionId]/[file]">) {
  const { id, submissionId, file } = await context.params;
  const index = Number(file);
  if (!z.uuid().safeParse(id).success || !z.uuid().safeParse(submissionId).success ||
      !/^\d+$/.test(file) || index < 0 || index >= MAX_APPLICATION_FILES) return apiError("invalid_request", 400);
  try {
    await ensureApplicationTables();
    const { rows } = await db.query<{ attachment: { name: string; content: string } | null }>(
      "SELECT files -> $3::int AS attachment FROM job_application_submissions WHERE id = $1 AND application_id = $2",
      [submissionId, id, index],
    );
    const attachment = rows[0]?.attachment;
    if (!attachment) return apiError("not_found", 404);
    const encodedName = encodeURIComponent(attachment.name.toWellFormed()).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);
    return new Response(new Uint8Array(Buffer.from(attachment.content, "base64")), {
      headers: {
        "Content-Type": applicationFileType(attachment.name) ?? "application/octet-stream",
        "Content-Disposition": `attachment; filename*=UTF-8''${encodedName}`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return applicationStorageFailure(error);
  }
}

import db from "@/lib/db";
import { apiError } from "@/lib/api-response";

let ready: Promise<void> | undefined;

export function ensureApplicationTables() {
  ready ??= (async () => {
    await db.query(`CREATE TABLE IF NOT EXISTS job_applications (
      id UUID PRIMARY KEY,
      data JSONB NOT NULL,
      audit JSONB,
      history JSONB NOT NULL DEFAULT '[]'::jsonb,
      revision INTEGER NOT NULL DEFAULT 1,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
    await db.query(`CREATE TABLE IF NOT EXISTS job_application_submissions (
      id UUID PRIMARY KEY,
      application_id UUID NOT NULL REFERENCES job_applications(id) ON DELETE CASCADE,
      sent_on DATE NOT NULL,
      files JSONB NOT NULL
    )`);
    await db.query("CREATE INDEX IF NOT EXISTS idx_application_submissions ON job_application_submissions(application_id, sent_on DESC)");
  })().catch((err) => {
    ready = undefined;
    throw err;
  });
  return ready;
}

export const applicationColumns = `data || jsonb_build_object(
  'id', id, 'audit', audit, 'history', history, 'revision', revision, 'createdAt', created_at
) AS application`;

export function applicationStorageFailure(error: unknown) {
  console.error("[applications] database error:", error instanceof Error ? error.name : typeof error);
  return apiError("storage_unavailable", 503);
}

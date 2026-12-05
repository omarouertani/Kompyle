import pool from "@/lib/db";

/**
 * The revisions table is in `scripts/init.sql`, which a PostgreSQL server
 * created before this release never ran again (Docker only applies it to a
 * new database). Creating it here (idempotent, once per process) keeps
 * existing installations working without a manual migration.
 */
let ready: Promise<void> | null = null;

export function ensureRevisionsTable(): Promise<void> {
  ready ??= (async () => {
    await pool.query(`CREATE TABLE IF NOT EXISTS cv_revisions (
      id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      profile_id UUID NOT NULL REFERENCES cv_profiles(id) ON DELETE CASCADE,
      name       TEXT NOT NULL,
      template   TEXT NOT NULL DEFAULT 'default',
      cv_data    JSONB NOT NULL,
      auto       BOOLEAN NOT NULL DEFAULT false,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
    await pool.query("CREATE INDEX IF NOT EXISTS idx_cv_revisions_profile ON cv_revisions(profile_id, created_at DESC)");
  })().catch((err) => {
    ready = null;
    throw err;
  });
  return ready;
}

/** Most revisions kept per document: the oldest automatic ones go first, then the oldest named ones. */
export const MAX_REVISIONS = 50;

export const REVISION_NAME_MAX = 80;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID_RE.test(v);

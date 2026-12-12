import db, { type Db } from "@/lib/db";
import { ensureProfileLibrary } from "@/lib/profile-library-db";
import { ensureRevisionsTable } from "@/lib/revisions-db";
import { ensureApplicationTables } from "@/lib/applications-db";
import { BackupError, digest, pack, summarize, unpack, type Tables } from "./archive";
import type { Preferences, Preview } from "./shared";

// Only identifiers from this constant enter SQL. Never import SQL from a file.
const columns = {
  cv_profiles: "id, slug, name, locale, template, cv_data, cover_letter, original_cv, is_adaptation, parent_id, created_at, updated_at",
  cv_profile_preferences: "slug, favorite, archived",
  cv_revisions: "id, profile_id, name, template, cv_data, auto, created_at",
  job_applications: "id, data, audit, history, revision, created_at",
  job_application_submissions: "id, application_id, sent_on, files",
} satisfies Record<keyof Tables, string>;
const names = Object.keys(columns) as (keyof Tables)[];
const snapshotSql = "SELECT jsonb_build_object(" + names.map((name) =>
  `'${name}', COALESCE((SELECT jsonb_agg(t ORDER BY t.${name === "cv_profile_preferences" ? "slug" : "id"})
   FROM (SELECT ${columns[name]} FROM ${name}) t), '[]'::jsonb)`).join(",") + ") AS snapshot";

export async function ensureBackupTables() {
  await ensureProfileLibrary();
  await ensureRevisionsTable();
  await ensureApplicationTables();
  await db.query(`CREATE TABLE IF NOT EXISTS workspace_recovery (
    singleton BOOLEAN PRIMARY KEY CHECK (singleton),
    saved_at TIMESTAMPTZ NOT NULL, archive BYTEA NOT NULL
  )`);
}

async function snapshot(connection: Db) {
  const result = await connection.query<{ snapshot: Tables }>(snapshotSql);
  return result.rows[0].snapshot;
}

export async function exportWorkspace(preferences: Preferences) {
  return pack(await snapshot(db), preferences);
}

export async function recoveryDate() {
  const result = await db.query<{ saved_at: Date }>("SELECT saved_at FROM workspace_recovery WHERE singleton");
  return result.rows[0]?.saved_at ?? null;
}

async function recoveryFile(connection: Db) {
  const result = await connection.query<{ archive: Uint8Array }>("SELECT archive FROM workspace_recovery WHERE singleton");
  if (!result.rows.length) throw new BackupError("missing");
  return Buffer.from(result.rows[0].archive);
}

function fingerprint(current: Tables, file: Buffer) {
  return digest(digest(JSON.stringify(current)) + digest(file));
}

export async function previewWorkspace(file: Buffer | null): Promise<Preview> {
  const bytes = file ?? await recoveryFile(db);
  const archive = await unpack(bytes);
  const current = await snapshot(db);
  return {
    incoming: summarize(archive.tables), current: summarize(current),
    created: archive.created, version: archive.version, token: fingerprint(current, bytes),
  };
}

export async function restoreWorkspace(file: Buffer | null, token: string, preferences: Preferences) {
  if (!db.transaction) throw new Error("Transaction support required");
  const uploaded = file && await unpack(file);
  return db.transaction(async (connection) => {
    // Serialize replacements and keep edits made since preview from being silently lost.
    await connection.query(`LOCK TABLE ${names.join(", ")}, workspace_recovery IN SHARE ROW EXCLUSIVE MODE`);
    const current = await snapshot(connection);
    const bytes = file ?? await recoveryFile(connection);
    if (fingerprint(current, bytes) !== token) throw new BackupError("changed");
    const archive = uploaded ?? await unpack(bytes);
    const rollback = await pack(current, preferences);
    await connection.query(`INSERT INTO workspace_recovery (singleton, saved_at, archive)
      VALUES (true, now(), $1) ON CONFLICT (singleton)
      DO UPDATE SET saved_at = excluded.saved_at, archive = excluded.archive`, [rollback]);
    for (const name of [...names].reverse()) await connection.query("DELETE FROM " + name);
    for (const name of names) {
      if (!archive.tables[name].length) continue;
      await connection.query(`INSERT INTO ${name} (${columns[name]})
        SELECT ${columns[name]} FROM jsonb_populate_recordset(NULL::${name}, $1::jsonb)`,
        [JSON.stringify(archive.tables[name])]);
    }
    return archive.preferences;
  });
}

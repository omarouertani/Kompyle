import db from "@/lib/db";

let ready: Promise<void> | undefined;

/** Existing self-hosted databases do not rerun init.sql on startup. */
export function ensureProfileLibrary() {
  ready ??= (async () => {
    await db.query(`CREATE TABLE IF NOT EXISTS cv_profile_preferences (
      slug TEXT PRIMARY KEY,
      favorite BOOLEAN NOT NULL DEFAULT false,
      archived BOOLEAN NOT NULL DEFAULT false
    )`);
    await db.query("CREATE INDEX IF NOT EXISTS idx_cv_profiles_parent ON cv_profiles(parent_id)");
    await db.query(`DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conrelid = 'cv_profiles'::regclass
            AND conname = 'cv_profiles_parent_id_fkey' AND confdeltype <> 'c'
        ) THEN
          LOCK TABLE cv_profiles IN ACCESS EXCLUSIVE MODE;
          IF EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = 'cv_profiles'::regclass
              AND conname = 'cv_profiles_parent_id_fkey' AND confdeltype <> 'c'
          ) THEN
            ALTER TABLE cv_profiles DROP CONSTRAINT cv_profiles_parent_id_fkey;
            ALTER TABLE cv_profiles ADD CONSTRAINT cv_profiles_parent_id_fkey
              FOREIGN KEY (parent_id) REFERENCES cv_profiles(id) ON DELETE CASCADE;
          END IF;
        END IF;
      END $$`);
  })().catch((error) => {
    ready = undefined;
    throw error;
  });
  return ready;
}

// Legacy adaptations whose parent was deleted can still be opened and managed.
export const profileRoots = "(NOT is_adaptation OR parent_id IS NULL)";

export const profileMetadata = "id, slug, name, locale, template, cv_data #>> '{personalInfo,role}' AS role, cover_letter IS NOT NULL AS has_letter, is_adaptation, parent_id, created_at, updated_at";

/** Each copied document gets a new ID, and copies of adaptations point to copies of their parents. */
export const duplicateProfileSql = `
  WITH originals AS MATERIALIZED (
    SELECT cv.*, gen_random_uuid() AS copy_id
    FROM cv_profiles cv
    WHERE (cv.slug = $1 AND ${profileRoots})
       OR cv.parent_id IN (SELECT id FROM cv_profiles WHERE slug = $1 AND ${profileRoots})
  )
  INSERT INTO cv_profiles (id, slug, name, locale, template, cv_data, cover_letter, original_cv, is_adaptation, parent_id)
  SELECT cv.copy_id,
    CASE WHEN parent.copy_id IS NULL THEN $2 ELSE $2 || '-adapt-' || cv.copy_id END,
    CASE WHEN NOT cv.is_adaptation THEN $3
         WHEN parent.copy_id IS NULL THEN $3 ELSE cv.name END,
    cv.locale, cv.template, cv.cv_data, cv.cover_letter, cv.original_cv, cv.is_adaptation, parent.copy_id
  FROM originals cv LEFT JOIN originals parent ON parent.id = cv.parent_id
  RETURNING ${profileMetadata}
`;

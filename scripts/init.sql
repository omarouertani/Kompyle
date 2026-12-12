CREATE TABLE IF NOT EXISTS cv_profiles (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug       TEXT NOT NULL,
  name       TEXT NOT NULL,
  locale     TEXT NOT NULL DEFAULT 'fr',
  template   TEXT NOT NULL DEFAULT 'default',
  cv_data    JSONB NOT NULL,
  cover_letter JSONB,
  original_cv JSONB,
  is_adaptation BOOLEAN NOT NULL DEFAULT false,
  parent_id  UUID REFERENCES cv_profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(slug, locale)
);

-- Migration idempotente : la lettre de motivation appartient au profil (CV).
ALTER TABLE cv_profiles ADD COLUMN IF NOT EXISTS cover_letter JSONB;
-- Snapshot du CV original au moment de l'adaptation (pour un diff stable).
ALTER TABLE cv_profiles ADD COLUMN IF NOT EXISTS original_cv JSONB;
-- Normalise l'ancien identifiant de template "chaima" → "modern".
UPDATE cv_profiles SET template = 'modern' WHERE template = 'chaima';

CREATE INDEX IF NOT EXISTS idx_cv_profiles_slug ON cv_profiles(slug);
CREATE INDEX IF NOT EXISTS idx_cv_profiles_locale ON cv_profiles(locale);
CREATE INDEX IF NOT EXISTS idx_cv_profiles_gin ON cv_profiles USING GIN (cv_data);
CREATE INDEX IF NOT EXISTS idx_cv_profiles_parent ON cv_profiles(parent_id);

CREATE TABLE IF NOT EXISTS cv_profile_preferences (
  slug TEXT PRIMARY KEY,
  favorite BOOLEAN NOT NULL DEFAULT false,
  archived BOOLEAN NOT NULL DEFAULT false
);

-- Named revisions of one document (a profile row = profile + job version +
-- language). Distinct from job versions: they never appear in the version
-- list. Deleted with their document.
CREATE TABLE IF NOT EXISTS cv_revisions (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id UUID NOT NULL REFERENCES cv_profiles(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  template   TEXT NOT NULL DEFAULT 'default',
  cv_data    JSONB NOT NULL,
  auto       BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_cv_revisions_profile ON cv_revisions(profile_id, created_at DESC);

CREATE TABLE IF NOT EXISTS job_applications (
  id         UUID PRIMARY KEY,
  data       JSONB NOT NULL,
  audit      JSONB,
  history    JSONB NOT NULL DEFAULT '[]'::jsonb,
  revision   INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS job_application_submissions (
  id             UUID PRIMARY KEY,
  application_id UUID NOT NULL REFERENCES job_applications(id) ON DELETE CASCADE,
  sent_on        DATE NOT NULL,
  files          JSONB NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_application_submissions ON job_application_submissions(application_id, sent_on DESC);

-- Single recovery point replaced atomically with the workspace.
CREATE TABLE IF NOT EXISTS workspace_recovery (
  singleton BOOLEAN PRIMARY KEY CHECK (singleton),
  saved_at TIMESTAMPTZ NOT NULL,
  archive BYTEA NOT NULL
);

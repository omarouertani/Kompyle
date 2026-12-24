export const MAX_BACKUP_BYTES = 128 * 1024 * 1024;
export const counts = ["profiles", "documents", "letters", "revisions", "applications", "submissions", "files"] as const;
export type Counts = Record<typeof counts[number], number>;
export interface Preview {
  created: string;
  version: string;
  current: Counts;
  incoming: Counts;
  token: string;
}

export type Preferences = Record<string, string>;

// Explicit list only. Do not transfer credentials, provider consent, updater
// decisions, onboarding state or unrelated keys from the same browser origin.
const keys = new Set([
  "theme", "kompyle_ai_model", "kompyle_active_profile", "kompyle_document_visits_v1",
  "kompyle.ats.checkedVersions", "kompyle_ats_answers_v1", "kompyle.assistant.open", "kompyle_assistant_width",
  "kompyle_assistant_height", "kompyle_applications_list_width", "kompyle_library_list_width",
]);

export function portableKey(key: string) {
  return keys.has(key) || key.startsWith("kompyle_recent_document:");
}

export function readPreferences(storage: Storage): Preferences {
  const result: Preferences = {};
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key || !portableKey(key)) continue;
    const value = storage.getItem(key);
    if (value !== null) result[key] = value;
  }
  return result;
}

export function restorePreferences(storage: Storage, next: Preferences) {
  const previous = readPreferences(storage);
  const replace = (values: Preferences) => {
    for (const key of Object.keys(readPreferences(storage))) storage.removeItem(key);
    for (const [key, value] of Object.entries(values)) {
      if (portableKey(key)) storage.setItem(key, value);
    }
  };
  try { replace(next); }
  catch (error) { replace(previous); throw error; }
}

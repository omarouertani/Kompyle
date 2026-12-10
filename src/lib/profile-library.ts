import type { CVProfile } from "@/hooks/use-profile-manager";

export interface LibraryProfile {
  root: CVProfile;
  bases: CVProfile[];
  adaptations: CVProfile[];
  updatedAt: string;
}

export function groupLibrary(rows: CVProfile[]): LibraryProfile[] {
  const profiles = new Map<string, LibraryProfile>();
  const parents = new Map<string, LibraryProfile>();
  for (const row of rows) {
    if (row.is_adaptation && row.parent_id !== null) continue;
    let entry = profiles.get(row.slug);
    if (!entry) {
      entry = { root: row, bases: [], adaptations: [], updatedAt: "" };
      profiles.set(row.slug, entry);
    }
    if (!row.is_adaptation) entry.root = row;
    (row.is_adaptation ? entry.adaptations : entry.bases).push(row);
    parents.set(row.id, entry);
  }
  for (const row of rows) {
    if (!row.is_adaptation || !row.parent_id) continue;
    parents.get(row.parent_id)?.adaptations.push(row);
  }
  for (const entry of profiles.values()) {
    entry.updatedAt = [...entry.bases, ...entry.adaptations].reduce((latest, row) => {
      const timestamp = row.updated_at ?? row.created_at ?? "";
      return timestamp > latest ? timestamp : latest;
    }, "");
    entry.adaptations.sort((a, b) => (b.updated_at ?? "").localeCompare(a.updated_at ?? ""));
  }
  return [...profiles.values()];
}

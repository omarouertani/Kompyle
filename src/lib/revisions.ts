import type { CVData } from "@/types/cv";
import { fetchJson } from "@/lib/api-error";

/**
 * Named revisions of the open document (client side of `/api/cv-revisions`).
 * A revision belongs to one database row, that is one profile, job version and
 * CV language: switching any of them shows that document's own revisions.
 * Revisions are not job versions and never appear in the version list.
 */
export interface RevisionSummary {
  id: string;
  profile_id: string;
  name: string;
  template: string;
  /** Saved automatically (before a restore) rather than named by the user. */
  auto: boolean;
  created_at: string;
}

export interface Revision extends RevisionSummary {
  cv_data: CVData;
}

const JSON_HEADERS = { "Content-Type": "application/json" };

const isSummary = (v: unknown): v is RevisionSummary =>
  !!v && typeof v === "object" && typeof (v as RevisionSummary).id === "string" && typeof (v as RevisionSummary).name === "string";
const isSummaryList = (v: unknown): v is RevisionSummary[] => Array.isArray(v) && v.every(isSummary);
const isRevision = (v: unknown): v is Revision => isSummary(v) && !!(v as Revision).cv_data && typeof (v as Revision).cv_data === "object";

export const listRevisions = (profileId: string) =>
  fetchJson(`/api/cv-revisions?profile_id=${encodeURIComponent(profileId)}`, { method: "GET" }, isSummaryList);

export const getRevision = (id: string) => fetchJson(`/api/cv-revisions/${encodeURIComponent(id)}`, { method: "GET" }, isRevision);

export const createRevision = (input: { profileId: string; name: string; template: string; data: CVData; auto?: boolean }) =>
  fetchJson(
    "/api/cv-revisions",
    {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ profile_id: input.profileId, name: input.name, template: input.template, cv_data: input.data, auto: !!input.auto }),
    },
    isSummary,
  );

export const deleteRevision = (id: string) => fetchJson(`/api/cv-revisions/${encodeURIComponent(id)}`, { method: "DELETE" });

/**
 * Restore: the current state is saved first as an automatic revision (so the
 * restore can itself be undone later, even after a reload); nothing changes if
 * that save fails. Returns the revision to apply.
 */
export async function prepareRestore(input: {
  profileId: string;
  revisionId: string;
  current: CVData;
  template: string;
  backupName: (revisionName: string) => string;
}): Promise<Revision> {
  const revision = await getRevision(input.revisionId);
  if (revision.profile_id !== input.profileId) throw new Error("revision of another document");
  await createRevision({ profileId: input.profileId, name: input.backupName(revision.name), template: input.template, data: input.current, auto: true });
  return revision;
}

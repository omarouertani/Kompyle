import { isClosedApplication, type Application } from "./applications";
import type { CVProfile } from "@/hooks/use-profile-manager";
import { groupLibrary } from "./profile-library";

export const FILTERS = ["all", "preparing", "follow_ups", "interviews", "closed"] as const;
export type ApplicationFilter = typeof FILTERS[number];

export function matchesFilter(item: Application, filter: ApplicationFilter) {
  if (filter === "all") return true;
  if (filter === "closed") return isClosedApplication(item.stage);
  if (isClosedApplication(item.stage)) return false;
  if (filter === "follow_ups") return !!item.followUp;
  if (filter === "interviews") return item.stage === "interview" || !!item.interview;
  return item.stage === "preparing";
}

export function agenda(items: Application[], today: string) {
  return items.filter((item) => !isClosedApplication(item.stage)).flatMap((item) => {
    const events: { item: Application; kind: "followUp" | "interview"; date: string }[] = [];
    if (item.followUp) events.push({ item, kind: "followUp", date: item.followUp });
    if (item.interview >= today) events.push({ item, kind: "interview", date: item.interview });
    return events;
  }).sort((a, b) => a.date.localeCompare(b.date) || a.item.company.localeCompare(b.item.company));
}

export type Visit = { id: string; kind: "cv" | "letter"; at: number };
export type WorkspaceDocument = { row: CVProfile; kind: Visit["kind"]; profile: string; at?: number };

export function readVisits(raw: string | null): Visit[] {
  try {
    const list: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(list)) return [];
    return list.filter((v) => v && typeof v.id === "string" && ["cv", "letter"].includes(v.kind) &&
      Number.isFinite(v.at) && v.at > 0 && v.at < 8.64e15).slice(0, 30);
  } catch { return []; }
}

export function addVisit(visits: Visit[], visit: Visit) {
  return [visit, ...visits.filter((v) => v.id !== visit.id || v.kind !== visit.kind)].slice(0, 30);
}

export function workspaceDocuments(rows: CVProfile[], visits: Visit[]): WorkspaceDocument[] {
  const documents: WorkspaceDocument[] = [];
  for (const { root, bases, adaptations } of groupLibrary(rows)) {
    if (root.archived) continue;
    for (const row of [...bases, ...adaptations]) {
      const add = (kind: Visit["kind"]) => {
        const at = visits.find((visit) => visit.id === row.id && visit.kind === kind)?.at;
        documents.push({ row, kind, profile: root.name, at });
      };
      add("cv");
      if (row.has_letter) add("letter");
    }
  }
  return documents.sort((a, b) => (b.at ?? 0) - (a.at ?? 0) ||
    (b.row.updated_at ?? "").localeCompare(a.row.updated_at ?? ""));
}

export const searchKey = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export function matchesQuery(text: string, query: string) {
  const normalized = searchKey(text);
  return searchKey(query).trim().split(/\s+/).every((word) => normalized.includes(word));
}

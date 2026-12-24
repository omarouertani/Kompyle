import { v5 as uuidv5 } from "uuid";
import { z } from "zod";
import { cvRevision } from "@/lib/document-revision";
import type { CVData } from "@/types/cv";

export const APPLICATION_STAGES = ["preparing", "sent", "interview", "offer", "accepted", "rejected", "withdrawn"] as const;
export const MAX_APPLICATION_FILES = 5;
export const MAX_APPLICATION_FILE_BYTES = 5 * 1024 * 1024;
export const APPLICATION_FILE_TYPES = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain",
} as const;

export function applicationFileType(name: string) {
  const extension = name.split(".").at(-1)?.toLowerCase();
  return extension && Object.hasOwn(APPLICATION_FILE_TYPES, extension)
    ? APPLICATION_FILE_TYPES[extension as keyof typeof APPLICATION_FILE_TYPES]
    : null;
}

const localDateTime = z.union([z.literal(""), z.iso.datetime({ local: true }).refine((s) => !s.endsWith("Z"))]);
export const applicationFormSchema = z.object({
  title: z.string().trim().min(1).max(180),
  company: z.string().trim().min(1).max(180),
  url: z.string().trim().pipe(z.union([z.literal(""), z.url({ protocol: /^https?$/, normalize: true }).max(2048)])),
  posting: z.string().trim().max(60_000),
  stage: z.enum(APPLICATION_STAGES),
  contact: z.string().trim().max(300),
  notes: z.string().trim().max(12_000),
  followUp: z.union([z.literal(""), z.iso.date()]),
  interview: localDateTime,
  documentId: z.uuid().nullable(),
});

export const applicationAuditSchema = z.object({
  checkedAt: z.iso.datetime(),
  cvRevision: z.uuid(),
  score: z.number().min(0).max(100).nullable(),
  requirements: z.array(z.object({
    label: z.string().max(300),
    status: z.enum(["matched", "partial", "contextual", "missing", "unverified", "to_check"]),
    postingLine: z.string().max(800).nullable().optional(),
    evidence: z.array(z.string().max(500)).max(3).optional(),
  })).max(200),
});

export type ApplicationForm = z.infer<typeof applicationFormSchema>;
export type ApplicationStage = ApplicationForm["stage"];
export type ApplicationAudit = z.infer<typeof applicationAuditSchema>;
export interface ApplicationEvent {
  at: string;
  stage: ApplicationStage;
}
export interface Application extends ApplicationForm {
  id: string;
  createdAt: string;
  revision: number;
  audit: ApplicationAudit | null;
  history: ApplicationEvent[];
}
export interface Submission {
  id: string;
  sentOn: string;
  files: { name: string; size: number }[];
}
export interface RecentApplicationExport {
  id: string;
  applicationId: string;
  file: File;
  kind: "cv" | "letter";
}

export function newApplication(posting = "", documentId: string | null = null): ApplicationForm {
  return { ...postingFields(posting), url: "", posting, stage: "preparing", contact: "", notes: "", followUp: "", interview: "", documentId };
}

export function applicationCvRevision(cv: CVData) {
  // Normalize object order because PostgreSQL JSONB can reorder the original
  // keys between save and reload. Array order remains part of the revision.
  const normalized = JSON.stringify(JSON.parse(cvRevision(cv)), (_key, value: unknown) => {
    if (value === null || typeof value !== "object" || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b, "en")));
  });
  return uuidv5(normalized, uuidv5.URL);
}

export function isClosedApplication(stage: ApplicationStage) {
  return stage === "accepted" || stage === "rejected" || stage === "withdrawn";
}

// Only suggest explicitly labelled values. Never infer from arbitrary prose.
export function postingFields(posting: string) {
  const title = /^(?:poste|intitulé du poste|job title|position|role)[ \t]*[:：][ \t]*(.+)$/im.exec(posting)?.[1].trim() ?? "";
  const company = /^(?:entreprise|société|company|employer)[ \t]*[:：][ \t]*(.+)$/im.exec(posting)?.[1].trim() ?? "";
  return { title: title.slice(0, 180), company: company.slice(0, 180) };
}

import { createHash } from "node:crypto";
import { gzip, gunzip } from "node:zlib";
import { promisify } from "node:util";
import { z } from "zod";
import { resumeSchema } from "@/schemas/resumeSchema";
import { applicationFormSchema, applicationAuditSchema, applicationFileType, APPLICATION_STAGES,
  MAX_APPLICATION_FILES, MAX_APPLICATION_FILE_BYTES } from "@/lib/applications";
import { APP_VERSION } from "@/lib/release";
import { MAX_BACKUP_BYTES, portableKey, type Counts, type Preferences } from "./shared";

const compress = promisify(gzip);
const decompress = promisify(gunzip);
const magic = Buffer.from("KOMPYLE/1\n");
const timestamp = z.iso.datetime({ offset: true });
const uuid = z.uuid();
const cv = resumeSchema.extend({ projects: resumeSchema.shape.projects.optional() });
// Draft letters can contain empty strings and more paragraphs than AI output.
const letter = z.object({
  recipientName: z.string(), recipientCompany: z.string(), recipientAddress: z.string(), date: z.string(),
  subject: z.string(), salutation: z.string(), paragraphs: z.array(z.string()), signOff: z.string(),
});
const attachment = z.strictObject({
  name: z.string().max(240).refine((name) => !!applicationFileType(name)),
  size: z.number().int().positive().max(MAX_APPLICATION_FILE_BYTES),
  content: z.string().max(Math.ceil(MAX_APPLICATION_FILE_BYTES / 3) * 4),
}).refine(({ size, content }) => {
  const bytes = Buffer.from(content, "base64");
  return bytes.length === size && bytes.toString("base64") === content;
});
const tables = z.strictObject({
  cv_profiles: z.array(z.strictObject({
    id: uuid, slug: z.string().min(1), name: z.string(), locale: z.enum(["fr", "en"]), template: z.string(),
    cv_data: cv, cover_letter: letter.nullable(), original_cv: cv.nullable(),
    is_adaptation: z.boolean(), parent_id: uuid.nullable(), created_at: timestamp, updated_at: timestamp,
  })),
  cv_profile_preferences: z.array(z.strictObject({ slug: z.string(), favorite: z.boolean(), archived: z.boolean() })),
  cv_revisions: z.array(z.strictObject({
    id: uuid, profile_id: uuid, name: z.string(), template: z.string(), cv_data: cv, auto: z.boolean(), created_at: timestamp,
  })),
  job_applications: z.array(z.strictObject({
    id: uuid, data: applicationFormSchema, audit: applicationAuditSchema.nullable(),
    history: z.array(z.object({ at: timestamp, stage: z.enum(APPLICATION_STAGES) })),
    revision: z.number().int().positive(), created_at: timestamp,
  })),
  job_application_submissions: z.array(z.strictObject({
    id: uuid, application_id: uuid, sent_on: z.iso.date(), files: z.array(attachment).min(1).max(MAX_APPLICATION_FILES),
  })),
});
export const preferencesSchema = z.record(z.string().refine(portableKey), z.string()).refine((values) =>
  !values.theme || ["light", "dark", "system"].includes(values.theme));
const schema = z.strictObject({
  format: z.literal(1), version: z.string().regex(/^\d+\.\d+\.\d+$/), created: timestamp,
  preferences: preferencesSchema, tables,
});

export type Tables = z.infer<typeof tables>;
type Archive = z.infer<typeof schema>;
export class BackupError extends Error {
  constructor(public code: "invalid" | "incompatible" | "large" | "changed" | "missing" | "source") {
    super(code);
  }
}

export function digest(data: string | Uint8Array) {
  return createHash("sha256").update(data).digest("hex");
}

function validate(value: unknown, failure: "source" | "invalid"): asserts value is Archive {
  if (!schema.safeParse(value).success) throw new BackupError(failure);
  // Validate the original object without replacing it with Zod's parsed copy.
  // Layout extensions and user formatting must survive a round trip unchanged.
  const db = (value as Archive).tables;
  const profiles = new Map(db.cv_profiles.map((row) => [row.id, row]));
  const jobs = new Set(db.job_applications.map((row) => row.id));
  for (const rows of Object.values(db)) {
    const ids = rows.map((row) => "id" in row ? row.id : row.slug);
    if (new Set(ids).size !== ids.length) throw new BackupError(failure);
  }
  const slugs = new Set(db.cv_profiles.map((row) => JSON.stringify([row.slug, row.locale])));
  if (slugs.size !== profiles.size ||
    db.cv_profiles.some((row) => row.parent_id && (!row.is_adaptation || profiles.get(row.parent_id)?.parent_id !== null)) ||
    db.cv_revisions.some((row) => !profiles.has(row.profile_id)) ||
    db.job_application_submissions.some((row) => !jobs.has(row.application_id))) {
    throw new BackupError(failure);
  }
}

export function summarize(db: Tables): Counts {
  return {
    profiles: new Set(db.cv_profiles.filter((row) => !row.parent_id).map((row) => row.slug)).size,
    documents: db.cv_profiles.length,
    letters: db.cv_profiles.filter((row) => row.cover_letter).length,
    revisions: db.cv_revisions.length,
    applications: db.job_applications.length,
    submissions: db.job_application_submissions.length,
    files: db.job_application_submissions.reduce((total, row) => total + row.files.length, 0),
  };
}

export async function pack(tables: Tables, preferences: Preferences) {
  const archive = { format: 1, version: APP_VERSION, created: new Date().toISOString(), preferences, tables };
  validate(archive, "source");
  const raw = Buffer.from(JSON.stringify(archive));
  if (raw.length > MAX_BACKUP_BYTES) throw new BackupError("large");
  const compressed = await compress(raw);
  const bytes = Buffer.concat([magic, Buffer.from(digest(compressed), "hex"), compressed]);
  if (bytes.length > MAX_BACKUP_BYTES) throw new BackupError("large");
  return bytes;
}

export async function unpack(bytes: Buffer) {
  if (bytes.length > MAX_BACKUP_BYTES) throw new BackupError("large");
  if (!bytes.subarray(0, magic.length).equals(magic)) {
    throw new BackupError(bytes.subarray(0, 8).toString() === "KOMPYLE/" ? "incompatible" : "invalid");
  }
  const compressed = bytes.subarray(magic.length + 32);
  if (bytes.subarray(magic.length, magic.length + 32).toString("hex") !== digest(compressed)) throw new BackupError("invalid");
  let value: unknown;
  try {
    const raw = await decompress(compressed, { maxOutputLength: MAX_BACKUP_BYTES });
    value = JSON.parse(raw.toString("utf8"));
  } catch { throw new BackupError("invalid"); }
  validate(value, "invalid");
  return value;
}

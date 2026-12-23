import { z } from "zod";
import { modes, replySchema, settings, tones } from "./career-assistant";

const id = z.number().int().nonnegative();
const target = z.object({
  kind: z.enum(["summary", "experience", "project", "letter"]),
  row: id, bullet: id.optional(), owner: z.string().optional(), before: z.string().max(3000),
});
const turn = z.object({
  id, mode: z.enum(modes).optional(), prompt: z.string().max(10000), reply: replySchema, model: z.string(),
  targets: z.array(target).max(60),
  decisions: z.record(z.string(), z.enum(["accepted", "dismissed"])).optional(),
}).refine(t => !t.reply.suggestions?.some(s => !t.targets[s.index]));
const session = z.object({
  id, mode: z.enum(modes), option: z.string(), tone: z.enum(tones),
  // Keep translation text separate from the normal conversational draft.
  otherDraft: z.string().max(10000).optional(),
  draft: z.string().max(10000), turns: z.array(turn).max(24),
  attachCV: z.boolean(), attachJob: z.boolean(), includeHistory: z.boolean(),
}).refine(s => settings[s.mode].some(v => v === s.option));
export const archiveSchema = z.object({
  active: id, sessions: z.array(session).min(1).max(12),
}).refine(a => a.sessions.some(s => s.id === a.active) && new Set(a.sessions.map(s => s.id)).size === a.sessions.length);
export type Archive = z.infer<typeof archiveSchema>;
export type Session = Archive["sessions"][number];
export type Turn = Session["turns"][number];

// Keep only the passages referenced by a suggestion, never the entire CV.
export function compactTurn(t: Turn): Turn {
  const refs = t.reply.suggestions ?? [];
  return {
    id: t.id, mode: t.mode, model: t.model, prompt: t.prompt,
    targets: refs.map(s => t.targets[s.index]),
    reply: { answer: t.reply.answer, subject: t.reply.subject, ...(t.reply.truncated && { truncated: true }),
      suggestions: refs.map((s, index) => ({ ...s, index })) },
  };
}

let connection: Promise<IDBDatabase> | undefined;
function database() {
  if (!connection) {
    connection = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("kompyle-chats", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("versions");
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); connection = undefined; };
        resolve(db);
      };
    });
    connection.catch(() => { connection = undefined; });
  }
  return connection;
}

export async function readChats(key: string): Promise<Archive | null> {
  const db = await database();
  const value = await new Promise<unknown>((resolve, reject) => {
    const request = db.transaction("versions").objectStore("versions").get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return value === undefined ? null : archiveSchema.parse(value);
}

// First save moves sample chats to the new row in the same transaction.
export async function writeChats(key: string, data: Archive | null, previous?: string) {
  const db = await database();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction("versions", "readwrite");
    const store = tx.objectStore("versions");
    if (data) store.put(data, key);
    else store.delete(key);
    if (previous && previous !== key) store.delete(previous);
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
}

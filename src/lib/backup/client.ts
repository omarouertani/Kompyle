import { readPreferences, type Preview, type Preferences } from "./shared";

export class TransferError extends Error {}

async function request(action: string, body?: FormData, signal?: AbortSignal) {
  const result = await fetch("/api/workspace-backup", {
    method: "POST", headers: { "x-kompyle-backup": action }, body, signal, cache: "no-store",
  });
  if (!result.ok) {
    const error = await result.json().catch(() => null);
    throw new TransferError(error?.error ?? (result.status === 413 ? "large" : "storage"));
  }
  return result;
}

function payload() {
  const form = new FormData();
  let prefs: Preferences = {};
  try { prefs = readPreferences(localStorage); } catch { /* Storage may be disabled. */ }
  form.set("preferences", JSON.stringify(prefs));
  return form;
}

function source(archive: Blob | null) {
  const form = payload();
  if (archive) form.set("archive", archive, "backup.kompyle");
  else form.set("recovery", "true");
  return form;
}

export async function getRecovery(signal: AbortSignal): Promise<string | null> {
  const response = await request("status", undefined, signal);
  return (await response.json()).date;
}

export async function downloadBackup() {
  const response = await request("export", payload());
  return response.arrayBuffer();
}

export async function previewBackup(archive: Blob | null): Promise<Preview> {
  const response = await request("preview", source(archive));
  return response.json();
}

export async function applyBackup(archive: Blob | null, token: string): Promise<Preferences> {
  const form = source(archive);
  form.set("token", token);
  const response = await request("restore", form);
  return (await response.json()).preferences;
}

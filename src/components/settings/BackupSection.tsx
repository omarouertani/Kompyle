"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { Download, History, Lock, Upload } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { downloadFile } from "@/lib/download-file";
import { applyBackup, downloadBackup, getRecovery, previewBackup, TransferError } from "@/lib/backup/client";
import { decryptBackup, encryptBackup, isEncrypted } from "@/lib/backup/password";
import { counts, MAX_BACKUP_BYTES, restorePreferences, type Preview } from "@/lib/backup/shared";

type Candidate = { archive: Blob | null; preview: Preview; name: string };
type Task = "exporting" | "checking" | "restoring";

/** Date of the last backup downloaded from this device. Not part of backups (see PREFERENCE keys). */
const LAST_BACKUP_KEY = "kompyle_last_backup";
const STALE_BACKUP_DAYS = 30;
const LAST_BACKUP_EVENT = "kompyle:last-backup";
const subscribeLastBackup = (notify: () => void) => {
  window.addEventListener("storage", notify);
  window.addEventListener(LAST_BACKUP_EVENT, notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener(LAST_BACKUP_EVENT, notify);
  };
};
const readLastBackup = () => { try { return localStorage.getItem(LAST_BACKUP_KEY); } catch { return null; } };

export function BackupSection({ save, blocked }: { save: () => Promise<boolean>; blocked: boolean }) {
  const t = useTranslations("Backup");
  const locale = useLocale();
  const chooser = useRef<HTMLInputElement>(null);
  const [recovery, setRecovery] = useState<string | null>(null);
  const [protect, setProtect] = useState(false);
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [locked, setLocked] = useState<File | null>(null);
  const [passphrase, setPassphrase] = useState("");
  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const [busy, setBusy] = useState<Task | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const date = (iso: string) => new Date(iso).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
  const format = useFormatter();
  // undefined on the server: the line appears once the browser value is known.
  const lastBackup = useSyncExternalStore(subscribeLastBackup, readLastBackup, () => undefined);
  const [staleBefore] = useState(() => Date.now() - STALE_BACKUP_DAYS * 86_400_000);
  const lastBackupDate = lastBackup ? new Date(lastBackup) : null;
  const staleBackup = !lastBackupDate || lastBackupDate.getTime() < staleBefore;

  useEffect(() => {
    const controller = new AbortController();
    void getRecovery(controller.signal).then(setRecovery).catch(() => {
      if (!controller.signal.aborted) setError(t("storage"));
    });
    return () => controller.abort();
  }, [t]);

  const run = async (task: Task, operation: () => Promise<void>) => {
    if (busy || blocked) return;
    const focused = document.activeElement;
    setBusy(task);
    setError("");
    setNotice("");
    try {
      if (!(await save())) throw new TransferError("unsaved");
      await operation();
    } catch (err) {
      const code = err instanceof TransferError && t.has(err.message) ? err.message : "storage";
      setError(t(code));
      if (task === "restoring") setCandidate(null);
    } finally {
      setBusy(null);
      // A disabled fieldset drops keyboard focus while the request runs.
      requestAnimationFrame(() => {
        if (document.activeElement === document.body && focused instanceof HTMLElement && focused.isConnected) {
          focused.focus({ preventScroll: true });
        }
      });
    }
  };

  const exportFile = () => run("exporting", async () => {
    if (protect && !globalThis.crypto?.subtle) throw new TransferError("secure");
    if (protect && (password.length < 8 || password !== repeat)) throw new TransferError("mismatch");
    const bytes = await downloadBackup();
    const blob = protect ? await encryptBackup(bytes, password) : new Blob([bytes], { type: "application/octet-stream" });
    const stamp = new Date().toISOString().slice(0, 19).replaceAll(":", "-");
    downloadFile(blob, "Kompyle-" + stamp + ".kompyle");
    try { localStorage.setItem(LAST_BACKUP_KEY, new Date().toISOString()); } catch { /* Not remembered on this device. */ }
    window.dispatchEvent(new Event(LAST_BACKUP_EVENT));
    setPassword("");
    setRepeat("");
    setNotice(t("requested"));
  });

  const inspect = (file: File | null, secret?: string) => run("checking", async () => {
    if (file && file.size > MAX_BACKUP_BYTES + 128) throw new TransferError("large");
    let archive: Blob | null = file;
    if (file && isEncrypted(new Uint8Array(await file.slice(0, 32).arrayBuffer()))) {
      if (!globalThis.crypto?.subtle) throw new TransferError("secure");
      if (!secret) { setLocked(file); return; }
      try {
        archive = new Blob([await decryptBackup(new Uint8Array(await file.arrayBuffer()), secret)]);
      } catch { throw new TransferError("wrong"); }
    }
    const preview = await previewBackup(archive);
    setLocked(null);
    setPassphrase("");
    setCandidate({ archive, preview, name: file?.name ?? t("recovery") });
  });

  const restore = () => run("restoring", async () => {
    if (!candidate) return;
    const preferences = await applyBackup(candidate.archive, candidate.preview.token);
    let message = "done";
    try { restorePreferences(localStorage, preferences); }
    catch { message = "partial"; }
    try { sessionStorage.setItem("kompyle_restore_result", message); }
    catch { /* The workspace is already committed. */ }
    window.location.reload();
  });

  const disabled = !!busy || blocked;
  const preview = candidate?.preview;
  return (
    <div className="space-y-4">
      <fieldset disabled={disabled} className="space-y-3 rounded-xl border border-divider bg-panel p-4">
        <h4 data-setting="export" tabIndex={-1} className="flex scroll-my-6 items-center gap-2 text-sm font-semibold"><Download size={16} />{t("export")}</h4>
        {lastBackup !== undefined && <p role="status" className={staleBackup ? "text-xs font-medium text-warning" : "text-xs text-muted-foreground"}>
          {lastBackupDate
            ? <span title={date(lastBackupDate.toISOString())}>{t("last_backup", { when: format.relativeTime(lastBackupDate) })}</span>
            : t("never_backed_up")}
        </p>}
        <p className="text-xs leading-relaxed text-muted-foreground">{t("includes")}</p>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={protect} className="accent-primary" onChange={(event) => {
            setProtect(event.target.checked);
            setPassword("");
            setRepeat("");
          }} />
          {t("protect")}
        </label>
        {protect && <div className="grid gap-2 sm:grid-cols-2">
          <Input type="password" autoComplete="new-password" aria-label={t("password")} placeholder={t("password")}
            value={password} onChange={(event) => setPassword(event.target.value)} />
          <Input type="password" autoComplete="new-password" aria-label={t("repeat")} placeholder={t("repeat")}
            value={repeat} onChange={(event) => setRepeat(event.target.value)} />
        </div>}
        <p className="text-xs text-muted-foreground">{t(protect ? "no_reset" : "plain")}</p>
        <Button type="button" size="sm" onClick={exportFile}><Download />{t(busy === "exporting" ? "exporting" : "download")}</Button>
      </fieldset>

      <fieldset disabled={disabled} className="space-y-3 rounded-xl border border-divider p-4">
        <h4 data-setting="restore" tabIndex={-1} className="flex scroll-my-6 items-center gap-2 text-sm font-semibold"><Upload size={16} />{t("restore")}</h4>
        <p className="text-xs leading-relaxed text-muted-foreground">{t("inspect")}</p>
        <input ref={chooser} type="file" hidden accept=".kompyle" onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) {
            setLocked(null);
            setPassphrase("");
            void inspect(file);
          }
        }} />
        <Button variant="outline" size="sm" onClick={() => chooser.current?.click()}><Upload />{t("choose")}</Button>
        {locked && <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); void inspect(locked, passphrase); }}>
          <label className="block text-sm"><span className="block truncate">{locked.name}</span>
            <Input className="mt-2" type="password" autoComplete="off" placeholder={t("unlock")} aria-label={t("unlock")}
              value={passphrase} onChange={(event) => setPassphrase(event.target.value)} />
          </label>
          <Button type="submit" size="sm" disabled={!passphrase}><Lock />{t("preview")}</Button>
        </form>}
        {recovery && <div className="space-y-2 border-t border-divider pt-3">
          <p className="text-xs text-muted-foreground">{t("previous", { date: date(recovery) })}</p>
          <Button size="sm" variant="outline" onClick={() => void inspect(null)}><History />{t("recovery")}</Button>
        </div>}
      </fieldset>
      {(busy || blocked || notice) && <p role="status" className="text-sm text-muted-foreground">{busy ? t(busy) : blocked ? t("blocked") : notice}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

      <AlertDialog open={!!candidate} onOpenChange={(open) => { if (!open && !busy) setCandidate(null); }}>
        {candidate && preview && (
          <AlertDialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto">
            <AlertDialogTitle>{t("review")}</AlertDialogTitle>
            <div className="min-w-0 text-xs text-muted-foreground">
              <p className="truncate font-medium text-foreground">{candidate.name}</p>
              {date(preview.created)} · Kompyle {preview.version}
            </div>
            <table className="w-full text-left text-sm tabular-nums">
              <thead><tr className="text-xs text-muted-foreground">
                <th className="py-2">{t("contents")}</th><th className="text-right">{t("now")}</th><th className="text-right">{t("after")}</th>
              </tr></thead>
              <tbody>{counts.map((key) => <tr className="border-t border-divider" key={key}>
                <th scope="row" className="py-1.5 font-normal">{t(key)}</th>
                <td className="text-right text-muted-foreground">{preview.current[key]}</td>
                <td className="text-right font-semibold">{preview.incoming[key]}</td>
              </tr>)}</tbody>
            </table>
            <AlertDialogDescription>{t("warning")}</AlertDialogDescription>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={!!busy}>{t("cancel")}</AlertDialogCancel>
              <Button variant="destructive" disabled={disabled} onClick={restore}>{t(busy ? "restoring" : "confirm")}</Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        )}
      </AlertDialog>
    </div>
  );
}

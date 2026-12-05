"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import type { CVData } from "@/types/cv";
import { useDismiss } from "@/hooks/use-dismiss";
import { History, RotateCcw, Trash2, Loader2 } from "@/components/icons";
import { createRevision, deleteRevision, listRevisions, prepareRestore, type RevisionSummary } from "@/lib/revisions";
import { cn } from "@/lib/utils";

interface RevisionsMenuProps {
  /** Row of the open document (profile + job version + language); null until it is saved once. */
  documentId: string | null;
  /** Saves now and answers the row id (creates the row of a new document). */
  savedDocumentId: () => Promise<string | null>;
  data: CVData;
  template: string;
  /** Version and language the revisions belong to, shown in the menu. */
  scopeLabel: string;
  onRestore: (data: CVData, template: string) => void;
  disabled?: boolean;
  className?: string;
}

/**
 * Named revisions of the open CV: save the current state under a name, then
 * restore it later. Each profile, job version and language keeps its own
 * list. Restoring first saves the current state as an automatic revision, and
 * the restore itself is one Undo step.
 */
export function RevisionsMenu({ documentId, savedDocumentId, data, template, scopeLabel, onRestore, disabled, className }: RevisionsMenuProps) {
  const t = useTranslations("Revisions");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<RevisionSummary[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<{ top: number; left: number } | null>(null);
  useDismiss(open, () => setOpen(false), ref, panelRef);

  // The command row clips its overflow: the panel is drawn in a portal, under the button.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const r = triggerRef.current?.getBoundingClientRect();
      if (r) setAnchor({ top: r.bottom + 6, left: Math.max(8, Math.min(r.right - 320, window.innerWidth - 328)) });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open]);

  const refresh = useCallback(async (id: string | null) => {
    try {
      const rows = id ? await listRevisions(id) : [];
      setLoadError(false);
      setItems(rows);
    } catch {
      setLoadError(true);
    }
  }, []);

  // Another document (profile, version or language) → its own list
  // (adjusted during render, as React recommends for derived resets).
  const [shownFor, setShownFor] = useState<{ id: string | null; open: boolean }>({ id: documentId, open });
  if (shownFor.id !== documentId || shownFor.open !== open) {
    setShownFor({ id: documentId, open });
    setItems(null);
    setLoadError(false);
    setConfirmDelete(null);
  }
  useEffect(() => {
    if (!open) return;
    let live = true;
    (documentId ? listRevisions(documentId) : Promise.resolve([]))
      .then((rows) => live && (setLoadError(false), setItems(rows)))
      .catch(() => live && setLoadError(true));
    return () => {
      live = false;
    };
  }, [documentId, open]);

  const formatDate = (iso: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));

  const save = async () => {
    setBusy("save");
    try {
      const id = await savedDocumentId();
      if (!id) {
        toast.error(t("needs_saved"));
        return;
      }
      const label = name.trim() || t("default_name", { date: formatDate(new Date().toISOString()) });
      await createRevision({ profileId: id, name: label, template, data });
      setName("");
      toast.success(t("saved", { name: label }));
      await refresh(id);
    } catch {
      toast.error(t("save_failed"));
    } finally {
      setBusy(null);
    }
  };

  const restore = async (rev: RevisionSummary) => {
    setBusy(rev.id);
    try {
      const id = await savedDocumentId();
      if (!id || id !== rev.profile_id) throw new Error("document changed");
      const full = await prepareRestore({
        profileId: id,
        revisionId: rev.id,
        current: data,
        template,
        backupName: (n) => t("backup_name", { name: n }),
      });
      onRestore(full.cv_data, full.template);
      toast.success(t("restored", { name: rev.name }), { description: t("restored_hint") });
      setOpen(false);
      triggerRef.current?.focus();
    } catch {
      toast.error(t("restore_failed"));
    } finally {
      setBusy(null);
    }
  };

  const remove = async (rev: RevisionSummary) => {
    setBusy(rev.id);
    try {
      await deleteRevision(rev.id);
      setConfirmDelete(null);
      await refresh(rev.profile_id);
    } catch {
      toast.error(t("delete_failed"));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div ref={ref} className={cn("relative shrink-0", className)}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        disabled={disabled}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={t("button_title")}
        className={cn(
          "inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40",
          open && "bg-selected text-foreground",
        )}
      >
        <History size={14} />
        <span className="@max-5xl:sr-only">{t("button")}</span>
      </button>

      {open && anchor && createPortal(
        <div ref={panelRef} role="dialog" aria-label={t("title")} style={{ top: anchor.top, left: anchor.left }} className="fixed z-50 flex w-80 flex-col gap-3 popover-surface motion-pop p-3">
          <div>
            <p className="text-sm font-semibold text-foreground">{t("title")}</p>
            <p className="text-[11px] text-muted-foreground">{t("scope", { scope: scopeLabel })}</p>
          </div>

          <form
            className="flex gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={80}
              placeholder={t("name_placeholder")}
              aria-label={t("name_label")}
              className="h-8 min-w-0 flex-1 rounded-md border border-border/70 bg-background px-2 text-xs text-foreground outline-none focus:border-primary/40 focus:ring-2 focus:ring-primary/30"
            />
            <button
              type="submit"
              disabled={busy !== null}
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md bg-primary px-2.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {busy === "save" && <Loader2 size={12} className="animate-spin" />}
              {t("save")}
            </button>
          </form>

          <div className="max-h-72 overflow-y-auto scrollbar-thin">
            {loadError ? (
              <p role="alert" className="text-[11px] text-destructive">
                {t("load_failed")}{" "}
                <button type="button" className="underline" onClick={() => void refresh(documentId)}>
                  {t("retry")}
                </button>
              </p>
            ) : items === null ? (
              <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <Loader2 size={12} className="animate-spin" /> {t("loading")}
              </p>
            ) : items.length === 0 ? (
              <p className="text-[11px] leading-snug text-muted-foreground">{t("empty")}</p>
            ) : (
              <ul className="flex flex-col gap-1" aria-label={t("list_label")}>
                {items.map((rev) => (
                  <li key={rev.id} className="group flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted/60">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-foreground" title={rev.name}>{rev.name}</p>
                      <p className="text-[10px] text-muted-foreground">
                        {formatDate(rev.created_at)}
                        {rev.auto && <span className="ml-1.5 rounded bg-muted px-1 py-px">{t("auto_badge")}</span>}
                      </p>
                    </div>
                    {confirmDelete === rev.id ? (
                      <span className="flex shrink-0 items-center gap-1">
                        <button type="button" disabled={busy !== null} onClick={() => void remove(rev)} className="rounded px-1.5 py-0.5 text-[10px] font-semibold text-destructive hover:bg-destructive/10">
                          {t("delete_confirm")}
                        </button>
                        <button type="button" onClick={() => setConfirmDelete(null)} className="rounded px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-muted">
                          {t("cancel")}
                        </button>
                      </span>
                    ) : (
                      <span className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          disabled={busy !== null}
                          onClick={() => void restore(rev)}
                          title={t("restore_hint")}
                          aria-label={t("restore_named", { name: rev.name })}
                          className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-[10px] font-semibold text-foreground hover:bg-primary/10 disabled:opacity-40"
                        >
                          {busy === rev.id ? <Loader2 size={11} className="animate-spin" /> : <RotateCcw size={11} />}
                          {t("restore")}
                        </button>
                        <button
                          type="button"
                          disabled={busy !== null}
                          onClick={() => setConfirmDelete(rev.id)}
                          title={t("delete")}
                          aria-label={t("delete_named", { name: rev.name })}
                          className="flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-40"
                        >
                          <Trash2 size={11} />
                        </button>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}

"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Check, ChevronDown, FileText, Mail, RotateCcw, X } from "@/components/icons";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { WorkspaceDocument } from "@/lib/workspace";

type Props = {
  documents: WorkspaceDocument[];
  id: string | null;
  kind: "cv" | "letter" | null;
  open: (doc: WorkspaceDocument) => Promise<boolean>;
  home: () => void;
  save: () => Promise<boolean>;
  busy: boolean;
  dirty: boolean;
};

const tabKey = (doc: WorkspaceDocument) => doc.kind + "-" + doc.row.id;

/** Tabs are references to saved rows. Only the active editor owns a live draft.
 * Closing a tab hides that visit, never the document or its revision history. */
export function DocumentTabs({ documents, id, kind, open, home, save, busy, dirty }: Props) {
  const t = useTranslations("Workspace");
  const [closed, setClosed] = useState<Record<string, number>>({});
  const [switching, setSwitching] = useState(false);
  const active = kind + "-" + id;
  const current = documents.find(doc => tabKey(doc) === active);
  const focusAfterChange = useRef(false);
  const selectedTab = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    selectedTab.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active]);
  useLayoutEffect(() => {
    if (switching || !focusAfterChange.current) return;
    focusAfterChange.current = false;
    const target = selectedTab.current?.querySelector("button") ?? document.getElementById("workspace-tab-" + kind);
    if (document.activeElement === document.body) target?.focus({ preventScroll: true });
  }, [switching, kind, closed]);
  // Limit the visit window before removing closed tabs. Closing one should not
  // reveal an older visit that wasn't open in this workspace.
  const recent = documents.filter(doc => doc.at || doc === current).slice(0, 6);
  if (current && !recent.includes(current)) recent[recent.length - 1] = current;
  const isClosed = (doc: WorkspaceDocument) => doc !== current && (closed[tabKey(doc)] ?? -1) >= (doc.at ?? 0);
  const candidates = recent.filter(doc => !isClosed(doc));
  const lastClosed = documents.filter(isClosed).sort((a, b) => closed[tabKey(b)] - closed[tabKey(a)])[0];
  // Visits update the sidebar's recency order. Keep existing tabs under the pointer.
  const [order, setOrder] = useState<string[]>([]);
  const keys = candidates.map(tabKey);
  const next = [...order.filter(key => keys.includes(key)), ...keys.filter(key => !order.includes(key))];
  if (next.length !== order.length || next.some((key, index) => order[index] !== key)) setOrder(next);
  if (!current || (candidates.length < 2 && !lastClosed)) return null;
  const tabs = next.map(key => candidates.find(doc => tabKey(doc) === key)!);

  const nameOf = (doc: WorkspaceDocument) => [
    t("view_" + doc.kind), doc.row.name, doc.row.locale.toUpperCase(),
    doc.profile !== doc.row.name ? doc.profile : null,
    doc === current && dirty ? t("tab_unsaved") : null,
  ].filter(Boolean).join(" · ");

  const choose = async (doc: WorkspaceDocument, close: boolean) => {
    if (busy || switching) return;
    const key = tabKey(doc);
    const hide = () => setClosed(old => ({ ...old, [key]: Math.max(doc.at ?? 0, Date.now()) }));
    if (!close && key === active) return;
    focusAfterChange.current = true;
    if (close && key !== active) return hide();
    const index = tabs.indexOf(doc);
    const target = close ? tabs[index + 1] ?? tabs[index - 1] : doc;
    setSwitching(true);
    try {
      if (!(await save())) return;
      if (target && !(await open(target))) return;
      if (!target) home();
      if (close) hide();
    } finally {
      setSwitching(false);
    }
  };

  return (
    <nav aria-label={t("document_tabs")} className="flex min-w-0 shrink-0 items-center gap-1 border-b border-divider bg-chrome px-2">
      <div
        onKeyDown={event => {
          if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
          const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("[data-document-button]"));
          const index = buttons.indexOf(event.target as HTMLButtonElement);
          if (index < 0) return;
          const key = event.key;
          if (!["Home", "End", "ArrowLeft", "ArrowRight"].includes(key)) return;
          event.preventDefault();
          event.stopPropagation();
          const next = key === "Home" ? 0 : key === "End" ? buttons.length - 1 :
            (index + (key === "ArrowLeft" ? -1 : 1) + buttons.length) % buttons.length;
          buttons[next].focus();
        }}
        className="flex min-w-0 flex-1 gap-1 overflow-x-auto pt-1 scrollbar-thin">
        {tabs.map(doc => {
          const Icon = doc.kind === "cv" ? FileText : Mail;
          const label = nameOf(doc);
          const selected = tabKey(doc) === active;
          return (
            <div key={tabKey(doc)} ref={selected ? selectedTab : null} data-current={selected} className="group flex shrink-0 transition-colors duration-150 items-center rounded-t-lg border-b-2 border-transparent pr-1 text-muted-foreground hover:bg-surface-hover data-[current=true]:border-primary data-[current=true]:bg-workspace data-[current=true]:text-foreground">
              <button type="button" data-document-button="" className="flex h-8 items-center gap-2 px-2 text-[13px] font-medium"
                aria-current={selected ? "page" : undefined} disabled={busy || switching}
                title={label} aria-label={label} onClick={() => void choose(doc, false)}>
                {selected && dirty
                  ? <span className="mx-[3px] size-2 rounded-full bg-primary" aria-hidden />
                  : <Icon size={14} />}
                <span className="max-w-40 truncate">{doc.row.name}</span>
                <span className="text-xs text-muted-foreground">{doc.row.locale.toUpperCase()}</span>
              </button>
              <button type="button" className="mr-0.5 grid size-6 place-items-center rounded-md text-muted-foreground transition-colors duration-150 hover:bg-surface-active hover:text-foreground"
                aria-label={t("close_tab", { name: label })} title={t("close_tab", { name: label })}
                disabled={busy || switching} onClick={() => void choose(doc, true)}>
                <X size={13} />
              </button>
            </div>
          );
        })}
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger disabled={busy || switching} aria-label={t("tab_menu")} title={t("tab_menu")}
          className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-surface-hover hover:text-foreground data-popup-open:bg-surface-active">
          <ChevronDown size={15} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-80">
          <DropdownMenuLabel>{t("document_tabs")}</DropdownMenuLabel>
          {tabs.map(doc => {
            const Icon = doc.kind === "cv" ? FileText : Mail;
            const label = nameOf(doc);
            return (
              <DropdownMenuItem key={tabKey(doc)} title={label} onClick={() => void choose(doc, false)}>
                <Icon />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{doc.row.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {[t("view_" + doc.kind), doc.row.locale.toUpperCase(), doc.profile, doc === current && dirty && t("tab_unsaved")].filter(Boolean).join(" · ")}
                  </span>
                </span>
                {doc === current && <Check className="text-primary" />}
              </DropdownMenuItem>
            );
          })}
          {lastClosed && <>
            <DropdownMenuSeparator />
            <DropdownMenuItem title={nameOf(lastClosed)} onClick={() => void choose(lastClosed, false)}>
              <RotateCcw />
              <span className="min-w-0">
                <span className="block">{t("reopen_tab")}</span>
                <span className="block truncate text-xs text-muted-foreground">{nameOf(lastClosed)}</span>
              </span>
            </DropdownMenuItem>
          </>}
        </DropdownMenuContent>
      </DropdownMenu>
    </nav>
  );
}

"use client";

import { TemplateThumbnail } from "@/components/cv/TemplateThumbnail";
import { SidebarPanel, useSidebarHost } from "@/components/workspace/Sidebar";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Archive, ArrowLeft, Briefcase, Copy, FileText, FileUp, FolderOpen, Mail, MoreHorizontal, PenLine, Plus, Search, SlidersHorizontal, Star, Trash2, UsersRound, X } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useContextMenu, type ContextAction } from "@/components/ui/context-menu";
import { Field, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Skeleton } from "@/components/ui/skeleton";
import { PaneDivider, usePaneSize } from "@/components/ui/pane-divider";
import { moveListFocus } from "@/components/ui/roving-list";
import { matchesQuery } from "@/lib/workspace";
import type { CVProfile, useProfileManager } from "@/hooks/use-profile-manager";
import type { Application } from "@/lib/applications";
import { fetchJson, toApiError } from "@/lib/api-error";
import { CV_LANGS, isCVLang } from "@/lib/cv-i18n";
import { groupLibrary } from "@/lib/profile-library";
import { useErrorText } from "@/hooks/use-error-text";
import { cn } from "@/lib/utils";
import type { CVLang } from "@/types/cv";
import { stripMarkup } from "@/utils/strip-html";

type Manager = Pick<ReturnType<typeof useProfileManager>,
  "libraryRows" | "selectedProfile" | "currentProfileId" | "initialLoading" | "libraryError" |
  "retryLibrary" | "createProfile" | "duplicateProfile" | "renameProfile" | "renameVersion" |
  "resumeDocument" | "setProfilePreferences" | "addProfileLanguage" | "deleteProfile">;

interface Props {
  createOnOpen?: boolean;
  manager: Manager;
  applications: Application[];
  refreshApplications: () => Promise<void>;
  onLinkApplication: (application: Application, documentId: string) => Promise<unknown>;
  onOpenApplication: (application: Application) => void;
  onOpenDocument: (id: string, kind?: "cv" | "letter") => Promise<boolean>;
  onDocumentReady: () => void;
  onClose: () => void;
  onImport: () => void;
}

type Filter = "active" | "favorites" | "archived";
type NameForm = { kind: "create" } | { kind: "duplicate" | "profile" | "version"; target: CVProfile };
type LinkedApplication = Pick<Application, "id" | "title" | "company">;

export function ProfileLibrary({ createOnOpen, manager, applications, refreshApplications, onLinkApplication,
  onOpenApplication, onOpenDocument, onDocumentReady, onClose, onImport }: Props) {
  const t = useTranslations("ProfileLibrary");
  const tw = useTranslations("Workspace");
  const locale = useLocale();
  const format = useFormatter();
  const describeError = useErrorText();
  const title = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const detailTitle = useRef<HTMLHeadingElement>(null);
  const sidebar = useSidebarHost("library");
  const listPane = usePaneSize("kompyle_library_list_width", 310, 253, 460);
  const groups = useMemo(() => groupLibrary(manager.libraryRows), [manager.libraryRows]);
  const [filter, setFilter] = useState<Filter>("active");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"recent" | "name">("recent");
  const [selected, setSelected] = useState(manager.selectedProfile);
  const [mobileDetail, setMobileDetail] = useState(false);
  const [form, setForm] = useState<NameForm | null>(createOnOpen ? { kind: "create" } : null);
  const [linkTarget, setLinkTarget] = useState<CVProfile | null>(null);
  const [linkId, setLinkId] = useState("");
  const [applicationsUnavailable, setApplicationsUnavailable] = useState(false);
  const [deletion, setDeletion] = useState<{ root: CVProfile; documents: CVProfile[]; links: LinkedApplication[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!createOnOpen) title.current?.focus();
    void refreshApplications().catch(() => setApplicationsUnavailable(true));
  }, [createOnOpen, refreshApplications]);

  const linksByDocument = useMemo(() => {
    const links = new Map<string, Application[]>();
    for (const application of applications) {
      if (!application.documentId) continue;
      const existing = links.get(application.documentId);
      if (existing) existing.push(application);
      else links.set(application.documentId, [application]);
    }
    return links;
  }, [applications]);

  // Match terms within one CV and one linked application. Never narrow the
  // management payload (especially deletion) to just the matching versions.
  const term = query.trim();
  const matches = useMemo(() => {
    const hits = new Map<string, string>();
    if (!term) return hits;
    for (const { root, bases, adaptations } of groups) {
      for (const row of [...bases, ...adaptations]) {
        const language = t(isCVLang(row.locale) ? row.locale : "other_language");
        const role = stripMarkup(row.role ?? "");
        const name = stripMarkup(row.name);
        const text = [root.name, name, role, row.locale, language].join(" ");
        if (matchesQuery(text, term)) {
          hits.set(row.id, row.is_adaptation ? name : role || language);
          continue;
        }
        const linked = linksByDocument.get(row.id)?.find(item =>
          matchesQuery([text, item.title, item.company].join(" "), term));
        if (linked) hits.set(row.id, [linked.company, linked.title].join(" · "));
      }
    }
    return hits;
  }, [groups, linksByDocument, term, t]);
  const visible = groups.filter(({ root, bases, adaptations }) => {
    if (filter === "archived" ? !root.archived : root.archived) return false;
    if (filter === "favorites" && !root.favorite) return false;
    return !term || [...bases, ...adaptations].some(row => matches.has(row.id));
  }).sort((a, b) => sort === "name"
    ? a.root.name.localeCompare(b.root.name, locale)
    : b.updatedAt.localeCompare(a.updatedAt) || a.root.name.localeCompare(b.root.name, locale));
  const detail = visible.find(({ root }) => root.slug === selected) ?? visible[0];
  const documentRows = detail ? [...detail.bases, ...detail.adaptations] : [];
  const recentId = detail && manager.resumeDocument(detail.root.slug);
  const resume = documentRows.find((row) => row.id === recentId) ?? detail?.bases.find((row) => row.locale === locale)
    ?? detail?.bases[0] ?? detail?.adaptations[0];

  const run = async (action: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (failure) {
      setError(describeError(toApiError(failure)).message);
    } finally {
      setBusy(false);
    }
  };

  const changeFilter = (next: Filter) => {
    setFilter(next);
    setMobileDetail(false);
  };

  const clearSearch = () => {
    setQuery("");
    setMobileDetail(false);
    search.current?.focus();
  };

  const returnToList = () => {
    setMobileDetail(false);
    requestAnimationFrame(() => list.current?.querySelector<HTMLButtonElement>("[data-list-row][aria-current=true]")?.focus());
  };

  const open = (row: CVProfile, kind: "cv" | "letter" = "cv") => run(async () => {
    if (!(await onOpenDocument(row.id, kind))) setError(t("document_missing"));
  });

  // Right click / Menu key on a row: the detail panel's "Actions" menu, for that CV.
  const { bind: bindMenu, element: menuElement } = useContextMenu();
  const menuFor = (group: Pick<(typeof visible)[number], "root" | "bases" | "adaptations">) => bindMenu((): ContextAction[] => {
    const { root, bases, adaptations } = group;
    const recent = manager.resumeDocument(root.slug);
    const target = [...bases, ...adaptations].find((row) => row.id === recent) ?? bases.find((row) => row.locale === locale) ?? bases[0] ?? adaptations[0];
    const act = (fn: () => void) => () => { setSelected(root.slug); setError(""); fn(); };
    return [
      ...(target ? [{ label: t("resume"), icon: FolderOpen, disabled: busy, onSelect: () => void open(target) }] : []),
      { label: t("rename"), icon: PenLine, disabled: busy, separator: !!target, onSelect: act(() => setForm({ kind: "profile", target: root })) },
      { label: t("duplicate"), icon: Copy, disabled: busy, onSelect: act(() => setForm({ kind: "duplicate", target: root })) },
      { label: t(root.favorite ? "unfavorite" : "favorite"), icon: Star, disabled: busy, onSelect: () => void run(() => manager.setProfilePreferences(root.slug, { favorite: !root.favorite })) },
      { label: t(root.archived ? "restore" : "archive"), icon: Archive, disabled: busy, onSelect: () => void run(() => manager.setProfilePreferences(root.slug, { archived: !root.archived })) },
      { label: t("delete"), icon: Trash2, danger: true, separator: true, disabled: busy, onSelect: () => void requestDeletion(root) },
    ];
  });

  const nameSubmit = (name: string, language: CVLang) => run(async () => {
    if (!form) return;
    switch (form.kind) {
      case "create": {
        const created = await manager.createProfile(name, { language });
        if ("error" in created) throw created.error;
        onDocumentReady();
        break;
      }
      case "duplicate":
        await manager.duplicateProfile(form.target.slug, name);
        onDocumentReady();
        break;
      case "profile":
        await manager.renameProfile(form.target.slug, name);
        break;
      case "version":
        await manager.renameVersion(form.target.id, name);
        break;
    }
    setForm(null);
  });

  const requestDeletion = (root: CVProfile) => run(async () => {
    const links = await fetchJson<LinkedApplication[]>(
      "/api/cv-profiles?deletionImpact&slug=" + encodeURIComponent(root.slug), { method: "GET" },
    );
    const target = groups.find((group) => group.root.slug === root.slug);
    setDeletion({ root, documents: target ? [...target.bases, ...target.adaptations] : [], links });
  });

  const documentLabel = (row: CVProfile) => row.is_adaptation
    ? stripMarkup(row.name)
    : t("base_language", { language: t(isCVLang(row.locale) ? row.locale : "other_language") });

  const versionLabel = (row: CVProfile) => row.is_adaptation
    ? [documentLabel(row), row.locale.toUpperCase()].join(" · ")
    : documentLabel(row);
  const modified = (row: CVProfile) => {
    const value = row.updated_at ?? row.created_at;
    if (!value || !Number.isFinite(Date.parse(value))) return null;
    return <time dateTime={value} title={format.dateTime(new Date(value), { dateStyle: "long", timeStyle: "short" })}>
      {t("modified_on", { date: format.dateTime(new Date(value), { dateStyle: "medium" }) })}
    </time>;
  };

  const documentItems = (row: CVProfile, adapted: boolean) => {
    const linked = linksByDocument.get(row.id) ?? [];
    const label = documentLabel(row);
    const current = manager.currentProfileId === row.id;
    return (
      <li key={row.id} className={cn("flex flex-wrap items-center gap-3 px-3 py-3 first:rounded-t-lg last:rounded-b-lg",
        current && "bg-selected/50")}>
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-selected text-muted-foreground" aria-hidden>
          {adapted ? <Briefcase size={15} /> : <FileText size={15} />}
        </span>
        <div className="min-w-0 flex-[1_1_160px]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium [overflow-wrap:anywhere]">{label}</span>
            {adapted && isCVLang(row.locale) && <Badge variant="secondary">{row.locale.toUpperCase()}</Badge>}
            {matches.has(row.id) && <Badge variant="secondary">{t("match")}</Badge>}
            {current && <Badge variant="outline" className="text-primary">{t("open_now")}</Badge>}
          </div>
          <div className="mt-0.5 text-xs text-muted-foreground">{modified(row)}</div>
          {linked.map((application) => (
            <Button key={application.id} variant="link" size="sm" className="block h-auto max-w-full truncate px-0 py-1"
              onClick={() => onOpenApplication(application)} title={t("open_application")}>
              {application.title} · {application.company}
            </Button>
          ))}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-1">
          {resume?.id !== row.id && <Button variant="outline" size="sm" onClick={() => open(row)} disabled={busy}
            aria-label={t("open_named", { name: versionLabel(row) })}>{t("open")}</Button>}
          {row.has_letter && <Button variant="ghost" size="sm" onClick={() => open(row, "letter")} disabled={busy}
            aria-label={t("open_letter", { name: versionLabel(row) })} title={t("open_letter", { name: versionLabel(row) })}>
            <Mail />{tw("view_letter")}
          </Button>}
          {adapted && <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" disabled={busy}
              title={t("actions")} aria-label={t("version_actions", { name: versionLabel(row) })}><MoreHorizontal /></Button>} />
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => { setForm({ kind: "version", target: row }); setError(""); }}>
                <PenLine />{t("rename")}
              </DropdownMenuItem>
              {applications.some(entry => entry.documentId !== row.id) &&
                <DropdownMenuItem onClick={() => { setLinkTarget(row); setLinkId(""); setError(""); }}>
                  <Briefcase />{t("link_application")}
                </DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>}
        </div>
      </li>
    );
  };

  return (
    <section aria-labelledby="profile-library-title" className="workspace-frame absolute inset-0 z-40 flex min-h-0 bg-workspace"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.defaultPrevented || deletion) return;
        event.preventDefault();
        if (form || linkTarget) { setForm(null); setLinkTarget(null); setError(""); }
        else onClose();
      }}>
      <div className="@container flex min-h-0 w-full flex-col overflow-hidden bg-workspace">
        <header className="flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-divider bg-chrome px-2 py-1.5 sm:px-3">
          <div className="flex min-w-0 items-center gap-2">
            <Button variant="ghost" size="sm" onClick={onClose}><ArrowLeft data-icon="inline-start" />{t("back")}</Button>
            <h1 id="profile-library-title" ref={title} tabIndex={-1} className="truncate text-xl font-semibold tracking-tight outline-none">{t("title")}</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={onImport} disabled={busy}><FileUp data-icon="inline-start" />{t("import")}</Button>
            <Button size="sm" onClick={() => { setForm({ kind: "create" }); setError(""); }} disabled={busy}><Plus data-icon="inline-start" />{t("create")}</Button>
          </div>
        </header>

        {error && <p role="alert" className="border-b border-divider px-4 py-2 text-sm text-destructive">{error}</p>}
        {form && <ProfileNameForm key={form.kind + ("target" in form ? form.target.id : "")}
          form={form} busy={busy} locale={isCVLang(locale) ? locale : "fr"} onSubmit={nameSubmit}
          onCancel={() => { setForm(null); setError(""); }} />}
        {linkTarget && (
          <form className="flex flex-wrap items-end gap-2 border-b border-divider bg-panel px-4 py-3" onSubmit={(event) => {
            event.preventDefault();
            const application = applications.find((entry) => entry.id === linkId);
            if (application) void run(async () => {
              await onLinkApplication(application, linkTarget.id);
              toast.success(t("linked"));
              setLinkTarget(null);
            });
          }}>
            <Field className="min-w-48 flex-1">
              <FieldLabel htmlFor="profile-application-link">{t("application_choice", { name: stripMarkup(linkTarget.name) })}</FieldLabel>
              <Select value={linkId || null} disabled={busy} onValueChange={value => setLinkId(value ?? "")}>
                <SelectTrigger id="profile-application-link" autoFocus className="w-full">
                  <SelectValue placeholder={t("choose_application")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {applications.filter(entry => entry.documentId !== linkTarget.id).map(entry => (
                      <SelectItem key={entry.id} value={entry.id} label={entry.title + " · " + entry.company}>
                        {entry.title} · {entry.company}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              {applications.some((entry) => entry.id === linkId && entry.documentId) &&
                <p className="text-xs text-muted-foreground">{t("replace_application_document")}</p>}
            </Field>
            <Button type="submit" size="sm" disabled={!linkId || busy}>{t("link")}</Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setLinkTarget(null)} disabled={busy}>{t("cancel")}</Button>
          </form>
        )}

        {manager.libraryError && (
          <div role="alert" className="flex items-center justify-between gap-2 border-b border-divider px-4 py-2 text-sm">
            {describeError(manager.libraryError).message}
            <Button variant="outline" size="sm" onClick={manager.retryLibrary}>{t("retry")}</Button>
          </div>
        )}
        <div data-docked={!!sidebar || undefined} className="workspace-list-split grid min-h-0 flex-1" style={{ "--list-width": `${listPane.size}px` } as React.CSSProperties}>
          <SidebarPanel host={sidebar} width={listPane.size} title={t("profile_list")}>
          <aside id="profile-library-list" aria-label={t("profile_list")} className={cn("min-h-0 min-w-0 flex-col bg-chrome @3xl:flex", !sidebar && mobileDetail && detail ? "hidden" : "flex")}>
            <div className="flex flex-col gap-2 border-b border-divider p-3">
              <div className="relative">
                <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input ref={search} className="bg-elevated px-9 [&::-webkit-search-cancel-button]:hidden" type="search"
                  aria-label={t("search")} placeholder={t("search_hint")} title={t("search")} value={query}
                  onChange={event => setQuery(event.target.value)}
                  onKeyDown={event => {
                    if (event.nativeEvent.isComposing) return;
                    if (event.key === "Escape" && query) {
                      event.preventDefault();
                      event.stopPropagation();
                      clearSearch();
                    } else if (event.key === "ArrowDown" && !event.altKey && !event.ctrlKey && !event.metaKey) {
                      const first = list.current?.querySelector<HTMLButtonElement>("[data-list-row]");
                      if (first) {
                        event.preventDefault();
                        first.focus();
                      }
                    }
                  }} />
                {query && <button type="button" aria-label={t("clear_search")} title={t("clear_search")}
                  className="absolute right-1 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-muted-foreground hover:bg-surface-hover hover:text-foreground"
                  onClick={clearSearch}>
                  <X size={14} />
                </button>}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <SegmentedControl value={filter} onChange={changeFilter} aria-label={t("filter")}
                  options={(["active", "favorites", "archived"] as const).map((value) => ({ value, label: t(value) }))} />
                <DropdownMenu>
                  <DropdownMenuTrigger render={<Button size="icon-sm" variant="ghost" aria-label={t("sort")} title={t("sort")}><SlidersHorizontal /></Button>} />
                  <DropdownMenuContent align="end">
                    {(["recent", "name"] as const).map((value) => (
                      <DropdownMenuItem key={value} onClick={() => setSort(value)}>{t(value === "recent" ? "sort_recent" : "sort_name")}{sort === value && " ✓"}</DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
            {applicationsUnavailable && <div role="alert" className="px-4 pt-3 text-xs text-muted-foreground">
              <p>{t("applications_unavailable")}</p>
              <Button size="sm" variant="link" className="px-0" disabled={busy}
                onClick={() => void run(async () => { await refreshApplications(); setApplicationsUnavailable(false); })}>
                {t("retry")}
              </Button>
            </div>}
            {term && !manager.initialLoading && visible.length > 0 &&
              <p role="status" className="px-4 pt-2 text-xs text-muted-foreground">{t("result_count", { count: visible.length })}</p>}
            {manager.initialLoading ? (
              <div className="flex flex-col gap-2 p-3"><Skeleton className="h-12 w-full" /><Skeleton className="h-12 w-full" /></div>
            ) : visible.length === 0 ? (
              <p role="status" className="p-4 text-sm text-muted-foreground">{t(query.trim() ? "no_matches" : filter === "active" ? "empty" : "empty_filter")}</p>
            ) : (
              <ul ref={list} onKeyDown={moveListFocus} className="scrollbar-thin overflow-y-auto p-2">
                {visible.map(({ root, bases, adaptations, updatedAt }) => {
                  const hit = term && [...bases, ...adaptations].find(row => matches.has(row.id));
                  return (
                    <li key={root.slug}>
                      <button type="button" data-list-row tabIndex={root.slug === detail?.root.slug ? 0 : -1} aria-current={root.slug === detail?.root.slug || undefined}
                        {...menuFor({ root, bases, adaptations })}
                        onKeyDown={(event) => {
                          if (event.key !== "F2" || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || busy) return;
                          event.preventDefault();
                          setSelected(root.slug);
                          setError("");
                          setForm({ kind: "profile", target: root });
                        }}
                        onClick={(event) => {
                          const narrow = !sidebar && (event.currentTarget.closest(".workspace-list-split")?.clientWidth ?? 0) < 768;
                          setSelected(root.slug);
                          setMobileDetail(true);
                          if (narrow) requestAnimationFrame(() => detailTitle.current?.focus());
                        }}
                        className={cn("flex w-full flex-col gap-1 rounded-xl px-3 py-2.5 text-left",
                          root.slug === detail?.root.slug ? "bg-selected" : "hover:bg-muted")}>
                        <span className="flex w-full items-center gap-2 text-sm font-semibold">
                          <span className="min-w-0 flex-1 truncate">{root.name}</span>
                          {root.slug === manager.selectedProfile && <span className="text-xs font-medium text-primary">{t("open_now")}</span>}
                          {root.favorite && <Star size={14} className="shrink-0 fill-current text-primary" aria-label={t("favorite_label")} />}
                        </span>
                        {hit && <span className="block w-full truncate text-xs text-primary" title={matches.get(hit.id)}>
                          {hit.locale.toUpperCase()} · {matches.get(hit.id)}
                        </span>}
                        <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                          {bases.map((base) => <span key={base.id}>{base.locale.toUpperCase()}</span>)}
                          <span>{t("adaptation_count", { count: adaptations.length })}</span>
                          {updatedAt && <time dateTime={updatedAt}>{format.dateTime(new Date(updatedAt), { dateStyle: "medium" })}</time>}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </aside>
          </SidebarPanel>
          <PaneDivider pane={listPane} label={tw("resize_list")} controls="profile-library-list" fraction={0.5} className="hidden @3xl:flex lg:flex" />

          {detail && <div className={cn("scrollbar-thin min-w-0 overflow-y-auto p-4 sm:p-6", sidebar || mobileDetail ? "block" : "hidden @3xl:block")}
            onKeyDown={(event) => {
              if (event.key === "Escape" && !event.defaultPrevented && mobileDetail && !form && !linkTarget && !deletion &&
                (event.currentTarget.parentElement?.clientWidth ?? 768) < 768) {
                event.preventDefault();
                returnToList();
              }
            }}>
            <Button variant="ghost" size="sm" className="mb-2 @3xl:hidden lg:hidden" onClick={returnToList}><ArrowLeft data-icon="inline-start" />{t("profile_list")}</Button>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 ref={detailTitle} tabIndex={-1} className="text-xl font-semibold tracking-tight outline-none [overflow-wrap:anywhere]">{detail.root.name}</h2>
                {detail.root.is_adaptation && <p className="mt-1 text-sm text-muted-foreground">{t("recovered")}</p>}
                {detail.root.archived && <Badge className="mt-2" variant="secondary">{t("archived_label")}</Badge>}
              </div>
              <div className="flex flex-wrap gap-2">
                <DropdownMenu>
                  <DropdownMenuTrigger render={<Button size="sm" variant="outline" disabled={busy}>{t("actions")}</Button>} />
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => { setForm({ kind: "profile", target: detail.root }); setError(""); }}>{t("rename")}</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => { setForm({ kind: "duplicate", target: detail.root }); setError(""); }}><Copy />{t("duplicate")}</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => void run(() => manager.setProfilePreferences(detail.root.slug, { favorite: !detail.root.favorite }))}>
                      {t(detail.root.favorite ? "unfavorite" : "favorite")}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => void run(() => manager.setProfilePreferences(detail.root.slug, { archived: !detail.root.archived }))}>
                      {t(detail.root.archived ? "restore" : "archive")}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem className="text-destructive" onClick={() => void requestDeletion(detail.root)}>{t("delete")}</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
            {resume && (
              <div className="mt-4 flex flex-wrap items-center gap-4 rounded-xl border border-divider bg-panel p-4">
                <div aria-hidden className="h-20 w-14 shrink-0 overflow-hidden rounded-sm border border-divider bg-white shadow-sm">
                  <TemplateThumbnail templateId={resume.template} documentLabel={resume.name} className="h-full w-full" />
                </div>
                <div className="min-w-0 flex-[1_1_160px]">
                  <p className="text-xs text-muted-foreground">{t("resume_target")}</p>
                  <p className="mt-1 text-base font-semibold [overflow-wrap:anywhere]">{versionLabel(resume)}</p>
                  {resume.role && <p className="mt-0.5 truncate text-sm text-muted-foreground">{stripMarkup(resume.role)}</p>}
                </div>
                <Button size="sm" disabled={busy} onClick={() => open(resume)}
                  aria-label={t("resume_named", { name: versionLabel(resume) })}><FolderOpen />{t("resume")}</Button>
              </div>
            )}
            {detail.bases.length > 0 && (
              <section className="mt-6">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">{t("bases")}</h3>
                  {CV_LANGS.filter((language) => detail.bases.every((row) => row.locale !== language)).map((language) => (
                    <Button key={language} variant="ghost" size="sm" disabled={busy} onClick={() => void run(async () => {
                      await manager.addProfileLanguage(detail.root, language);
                      onDocumentReady();
                    })}><Plus data-icon="inline-start" />{t("add_language", { language: t(language) })}</Button>
                  ))}
                </div>
                <ul className="divide-y divide-divider rounded-lg border border-divider bg-panel">{detail.bases.map((row) => documentItems(row, false))}</ul>
              </section>
            )}
            <section className="mt-6">
              <h3 className="mb-2 text-sm font-semibold">{t("adaptations")}</h3>
              {detail.adaptations.length > 0
                ? <ul className="divide-y divide-divider rounded-lg border border-divider bg-panel">{detail.adaptations.map((row) => documentItems(row, true))}</ul>
                : <p className="text-sm text-muted-foreground">{t("no_adaptations")}</p>}
            </section>
          </div>}
          {!detail && !manager.initialLoading && (
            <div className="hidden flex-col items-center justify-center gap-2 p-6 text-center text-muted-foreground @3xl:flex lg:flex">
              {term ? <Search size={23} aria-hidden /> : <UsersRound size={23} aria-hidden />}
              <p className="max-w-sm text-sm">{t(term ? "search_help" : filter === "active" ? "empty" : "empty_filter")}</p>
              {term ? <Button size="sm" variant="outline" onClick={clearSearch}>{t("clear_search")}</Button>
                : filter !== "active" && <Button size="sm" variant="outline" onClick={() => changeFilter("active")}>{t("active")}</Button>}
            </div>
          )}
        </div>
      </div>
      {menuElement}
      <ConfirmDialog open={!!deletion} onOpenChange={(next) => { if (!next) setDeletion(null); }} destructive
        title={t("delete_title")} cancelLabel={t("cancel")} confirmLabel={t("delete")}
        description={deletion && <>
          {t("delete_description", { name: deletion.root.name })}
          <span className="mt-1 block max-h-24 overflow-auto">
            {deletion.documents.map((row) => <span className="block" key={row.id}>{documentLabel(row)}</span>)}
          </span>
          {deletion.links.length > 0 && <span className="mt-2 block">
            {t("delete_links", { count: deletion.links.length })}
            <span className="mt-1 block max-h-36 overflow-auto">
              {deletion.links.map((entry) => <span className="block" key={entry.id}>{entry.title} · {entry.company}</span>)}
            </span>
          </span>}
        </>}
        onConfirm={() => {
          if (!deletion) return;
          const { root } = deletion;
          setDeletion(null);
          void run(async () => {
            await manager.deleteProfile(root.slug);
            setMobileDetail(false);
            toast.success(t("deleted"));
          });
        }} />
    </section>
  );
}

function ProfileNameForm({ form, locale, busy, onSubmit, onCancel }: {
  form: NameForm;
  locale: CVLang;
  busy: boolean;
  onSubmit: (name: string, language: CVLang) => void;
  onCancel: () => void;
}) {
  const t = useTranslations("ProfileLibrary");
  const id = useId();
  const [name, setName] = useState(form.kind === "create" ? "" : form.kind === "duplicate" ? t("copy_name", { name: form.target.name }) : form.target.name);
  const [language, setLanguage] = useState(locale);
  return (
    // noValidate: no browser bubble in the browser's language; the submit button stays disabled until a name exists.
    <form noValidate className="flex flex-wrap items-end gap-2 border-b border-divider bg-panel px-4 py-3" onSubmit={(event) => {
      event.preventDefault();
      if (name.trim() && !busy) onSubmit(name.trim(), language);
    }}>
      <Field className="min-w-48 flex-1">
        <FieldLabel htmlFor={id}>{t(form.kind === "version" ? "adaptation_name" : "profile_name")}</FieldLabel>
        <Input id={id} autoFocus value={name} onChange={(event) => setName(event.target.value)} disabled={busy} aria-required />
      </Field>
      {form.kind === "create" && <Field className="w-40">
        <FieldLabel htmlFor={id + "-language"}>{t("document_language")}</FieldLabel>
        <Select value={language} disabled={busy} onValueChange={value => { if (isCVLang(value)) setLanguage(value); }}>
          <SelectTrigger id={id + "-language"} className="w-full"><SelectValue>{t(language)}</SelectValue></SelectTrigger>
          <SelectContent>
            <SelectGroup>{CV_LANGS.map(lang => <SelectItem value={lang} key={lang}>{t(lang)}</SelectItem>)}</SelectGroup>
          </SelectContent>
        </Select>
      </Field>}
      <Button type="submit" size="sm" disabled={busy || !name.trim()}>{t(form.kind === "create" ? "create" : form.kind === "duplicate" ? "duplicate" : "save")}</Button>
      <Button type="button" size="sm" variant="ghost" onClick={onCancel} disabled={busy}>{t("cancel")}</Button>
    </form>
  );
}

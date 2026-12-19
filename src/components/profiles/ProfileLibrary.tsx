"use client";

import { SidebarPanel, useSidebarHost } from "@/components/workspace/Sidebar";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Archive, ArrowLeft, Briefcase, Copy, FileText, FileUp, FolderOpen, PenLine, Plus, Search, SlidersHorizontal, Star, Trash2, UsersRound } from "@/components/icons";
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
import { searchKey } from "@/lib/workspace";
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
  onOpenDocument: (id: string) => Promise<boolean>;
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

  const visible = groups.filter(({ root, bases, adaptations }) => {
    if (filter === "archived" ? !root.archived : root.archived) return false;
    if (filter === "favorites" && !root.favorite) return false;
    const searchable = [root.name, ...bases.map((row) => stripMarkup(row.role ?? "")),
      ...adaptations.map((row) => row.name)];
    return searchable.some((value) => searchKey(value).includes(searchKey(query.trim())));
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

  const returnToList = () => {
    setMobileDetail(false);
    requestAnimationFrame(() => list.current?.querySelector<HTMLButtonElement>("[data-list-row][aria-current=true]")?.focus());
  };

  const open = (row: CVProfile) => run(async () => {
    if (!(await onOpenDocument(row.id))) setError(t("document_missing"));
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

  const documentItems = (row: CVProfile, adapted: boolean) => {
    const linked = applications.filter((application) => application.documentId === row.id);
    const label = documentLabel(row);
    return (
      <li key={row.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5 sm:flex-nowrap">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-selected text-muted-foreground" aria-hidden>
          {adapted ? <Briefcase size={15} /> : <FileText size={15} />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="break-words text-sm font-medium">{label}</span>
            {adapted && isCVLang(row.locale) && <Badge variant="secondary">{row.locale.toUpperCase()}</Badge>}
            {manager.currentProfileId === row.id && <Badge variant="outline">{t("open_now")}</Badge>}
          </div>
          {linked.map((application) => (
            <Button key={application.id} variant="link" size="sm" className="block h-auto max-w-full truncate px-0 py-1"
              onClick={() => onOpenApplication(application)} title={t("open_application")}>
              {application.title} · {application.company}
            </Button>
          ))}
        </div>
        <Button variant="outline" size="sm" onClick={() => open(row)} disabled={busy}>{t("open")}</Button>
        {adapted && <Button variant="ghost" size="sm" disabled={busy} onClick={() => { setForm({ kind: "version", target: row }); setError(""); }}>{t("rename")}</Button>}
        {adapted && applications.length > 0 && <Button variant="ghost" size="sm" disabled={busy}
          onClick={() => { setLinkTarget(row); setLinkId(""); setError(""); }}>{t("link_application")}</Button>}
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
            <h1 id="profile-library-title" ref={title} tabIndex={-1} className="truncate text-sm font-semibold outline-none">{t("title")}</h1>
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
                <Search size={15} className="pointer-events-none absolute left-3 top-3 text-muted-foreground" aria-hidden />
                <Input className="bg-elevated pl-9" type="search" aria-label={t("search")} placeholder={t("search")} value={query} onChange={(event) => setQuery(event.target.value)} />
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
            {manager.initialLoading ? (
              <div className="flex flex-col gap-2 p-3"><Skeleton className="h-12 w-full" /><Skeleton className="h-12 w-full" /></div>
            ) : visible.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">{t(query.trim() ? "no_matches" : filter === "active" ? "empty" : "empty_filter")}</p>
            ) : (
              <ul ref={list} onKeyDown={moveListFocus} className="scrollbar-thin overflow-y-auto p-2">
                {visible.map(({ root, bases, adaptations, updatedAt }) => (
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
                        {root.favorite && <Badge variant="outline">{t("favorite_label")}</Badge>}
                      </span>
                      <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                        {bases.map((base) => <span key={base.id}>{base.locale.toUpperCase()}</span>)}
                        <span>{t("adaptation_count", { count: adaptations.length })}</span>
                        {updatedAt && <time dateTime={updatedAt}>{format.dateTime(new Date(updatedAt), { dateStyle: "medium" })}</time>}
                      </span>
                    </button>
                  </li>
                ))}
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
                <h2 ref={detailTitle} tabIndex={-1} className="break-words text-xl font-semibold outline-none">{detail.root.name}</h2>
                {detail.root.is_adaptation && <p className="mt-1 text-sm text-muted-foreground">{t("recovered")}</p>}
                {detail.root.archived && <Badge className="mt-2" variant="secondary">{t("archived_label")}</Badge>}
              </div>
              <div className="flex flex-wrap gap-2">
                {resume && <Button size="sm" disabled={busy} onClick={() => open(resume)}>{t("resume")}</Button>}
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
              {applicationsUnavailable && <p className="mb-2 text-xs text-muted-foreground">{t("applications_unavailable")}</p>}
              {detail.adaptations.length > 0
                ? <ul className="divide-y divide-divider rounded-lg border border-divider bg-panel">{detail.adaptations.map((row) => documentItems(row, true))}</ul>
                : <p className="text-sm text-muted-foreground">{t("no_adaptations")}</p>}
            </section>
          </div>}
          {!detail && !manager.initialLoading && (
            <div className="hidden flex-col items-center justify-center gap-2 p-6 text-center text-muted-foreground @3xl:flex lg:flex">
              <UsersRound size={23} aria-hidden />
              <p className="text-sm">{t("select_profile")}</p>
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

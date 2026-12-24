"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import type { CVLang, CoverLetterData } from "@/types/cv";
import { usePathname, useRouter } from "@/i18n/routing";
import { cvLanguage, detectCVLanguage, isCVLang } from "@/lib/cv-i18n";
import { useTranslations, useLocale } from "next-intl";
import { Dashboard, type WorkspaceActions } from "@/components/workspace/Dashboard";
import { CommandPalette } from "@/components/workspace/CommandPalette";
import { useWorkspaceDocuments } from "@/hooks/use-workspace-documents";
import type { ApplicationFilter } from "@/lib/workspace";
import { SidebarProvider, SidebarSlot } from "@/components/workspace/Sidebar";
import Header, { type DocumentView } from "@/components/Header";
import { useWorkspacePreference } from "@/lib/workspace-preferences";
import { DocumentTabs } from "@/components/workspace/DocumentTabs";
import { FocusMode } from "@/components/workspace/FocusMode";
import { PaneDivider, usePaneSize } from "@/components/ui/pane-divider";
import {
  CloudOff,
  FileText,
  Mail,
  RotateCcw,
  ShieldCheck,
  BotMessageSquare, ChevronLeft, ChevronRight, Maximize2,
  FileUp,
} from "@/components/icons";
import { ATSChecker } from "@/components/cv/ats/ATSChecker";
import { useATSCheckedVersions } from "@/hooks/use-ats-checked-versions";

import { Spinner } from "@/components/ui/motion";
import { stripHtml } from "@/utils/strip-html";
import { Button } from "@/components/ui/button";
import { MessageAction, MessageChip } from "@/components/ai-elements/message";
import { AssistantPanel, type ChatItem, type SubmitOutcome } from "@/components/ai/AssistantPanel";
import type { AIRequestSnapshot } from "@/lib/ai-action";
import { OperationStatus, type OperationState } from "@/components/ui/operation-status";
import { useProfileManager } from "@/hooks/use-profile-manager";
import { useAIProviderConfig } from "@/hooks/use-ai-provider-config";
import { useApiKeys } from "@/hooks/use-api-keys";
import { identityOf, useAISubmission, type AIReply } from "@/hooks/use-ai-submission";
import { toast } from "sonner";
import { TranslationOffer } from "@/components/cv/import/TranslationOffer";
import { CVImportView, type ImportTarget } from "@/components/cv/import/CVImportView";
import { ShortcutsDialog } from "@/components/settings/ShortcutsSection";
import { OnboardingTour, requestTour } from "@/components/OnboardingTour";
import { ProfileLibrary } from "@/components/profiles/ProfileLibrary";
import { SettingsView, type SettingsSection } from "@/components/settings/SettingsDialog";
import { takeLaunchIntent } from "@/lib/launch-intent";
import { getShortcutPlatform, OPEN_EXPORT_EVENT, useShortcutPlatform, useShortcuts } from "@/lib/shortcuts";
import { shortcutAria, shortcutKeys } from "@/lib/shortcut-bindings";
import { getDesktop } from "@/lib/desktop";
import { DesktopUpdateBanner } from "@/components/DesktopUpdateBanner";
import { desktopUpdates } from "@/hooks/use-desktop-update";
import { applyImportedCV, isSampleCV } from "@/lib/cv-import/apply";
import type { ImportedCV } from "@/lib/cv-import/schema";
import { sameDocument } from "@/lib/document-history";
import { markUndoableChange } from "@/lib/undoable-change";
import { DEFAULT_TEMPLATE, isCollectionTemplate } from "@/lib/cv-templates";
import { addListEntry } from "@/lib/section-entry";
import { emptyCV } from "@/lib/cv-layout";
import { cvForAiPrompt } from "@/lib/cv-payload";
import { useErrorText } from "@/hooks/use-error-text";
import { ErrorDetails } from "@/components/ui/error-details";
import { fetchJson, toApiError, ApiError } from "@/lib/api-error";
import { v4 as uuidv4 } from "uuid";
import { useApplications } from "@/hooks/use-applications";
import { ApplicationAlerts } from "@/components/applications/ApplicationAlerts";
import { ApplicationsView, type ApplicationView, type NewApplicationDraft } from "@/components/applications/ApplicationsView";
import { applicationCvRevision, applicationFileType, MAX_APPLICATION_FILE_BYTES, newApplication,
  type Application, type ApplicationAudit, type RecentApplicationExport } from "@/lib/applications";

/** The library could not be read at startup: nothing is invented (no sample), Retry reads it again. */
function LibraryLoadError({ error, onRetry }: { error: ApiError; onRetry: () => void }) {
  const t = useTranslations("Errors");
  const describe = useErrorText();
  const e = describe(error);
  return (
    <div role="alert" className="flex h-full items-center justify-center p-6">
      <div className="flex max-w-md flex-col items-center gap-3 text-center">
        <CloudOff size={22} className="text-muted-foreground" aria-hidden />
        <h2 className="text-sm font-semibold text-foreground">{t("library_title")}</h2>
        <p className="text-xs leading-relaxed text-muted-foreground text-pretty">{e.message}</p>
        <p className="text-xs leading-relaxed text-muted-foreground text-pretty">{t("library_hint")}</p>
        <Button size="sm" className="h-8 gap-1.5 text-xs" onClick={onRetry} autoFocus>
          <RotateCcw size={14} />
          {t("library_retry")}
        </Button>
        <ErrorDetails lines={e.details} className="w-full text-left" />
      </div>
    </div>
  );
}

const CVPreview = dynamic(() => import("@/components/cv/CVPreview"), {
  ssr: false,
  loading: () => <LoadingSpinner type="cv" />,
});

const CoverLetterPreview = dynamic(() => import("@/components/cv/CoverLetterPreview"), {
  ssr: false,
  loading: () => <LoadingSpinner type="letter" />,
});

function LoadingSpinner({ type }: { type: "cv" | "letter" }) {
  const t = useTranslations("Loading");
  return (
    <div role="status" className="flex h-full items-center justify-center gap-2 text-muted-foreground">
      <Spinner size={14} className="text-primary" />
      <p className="text-xs font-medium">{t(type)}</p>
    </div>
  );
}

type RightTab = DocumentView;

function snapshotStamp() {
  return { id: uuidv4(), createdAt: Date.now() };
}

/** Assistant dock preference. A fresh install starts with the dock closed; an
 *  existing choice (or the former sidebar cookie) is honoured. */
const ASSISTANT_PREF = "kompyle.assistant.open";
function readAssistantPref(): boolean {
  try {
    const stored = window.localStorage.getItem(ASSISTANT_PREF);
    if (stored !== null) return stored === "1";
  } catch {}
  const cookie = document.cookie.split("; ").find((c) => c.startsWith("sidebar_state="));
  return cookie ? cookie.split("=")[1] === "true" : false;
}
function writeAssistantPref(open: boolean) {
  try {
    window.localStorage.setItem(ASSISTANT_PREF, open ? "1" : "0");
  } catch {}
}

/** Lettre de départ (avant toute génération IA), dans la langue de l'UI. */
function useInitialCoverLetter(): CoverLetterData {
  const t = useTranslations("LetterTemplate");
  const locale = useLocale();
  return {
    recipientName: "",
    recipientCompany: "",
    recipientAddress: "",
    date: new Date().toLocaleDateString(locale === "fr" ? "fr-FR" : "en-US", { year: "numeric", month: "long", day: "numeric" }),
    subject: t("subject"),
    salutation: t("salutation"),
    paragraphs: [t("paragraph_1"), t("paragraph_2")],
    signOff: t("sign_off"),
  };
}

export default function AdaptPage() {
  const t = useTranslations("LeftPanel");
  const tr = useTranslations("RightPanel");
  const th = useTranslations("Home");
  const tb = useTranslations("Backup");
  useEffect(() => {
    try {
      const result = sessionStorage.getItem("kompyle_restore_result");
      sessionStorage.removeItem("kompyle_restore_result");
      if (result === "done") toast.success(tb("done"));
      if (result === "partial") toast.warning(tb("partial"));
    } catch { /* Storage may be disabled. */ }
  }, [tb]);
  const tp = useTranslations("Profiles");
  const tw = useTranslations("Workspace");
  const tOp = useTranslations("Operation");
  const tc = useTranslations("AIChat");
  const tcp = useTranslations("Composer");
  const ti = useTranslations("CVImport");
  const tDesktop = useTranslations("Desktop");
  const tUpdate = useTranslations("DesktopUpdate");
  const tErrors = useTranslations("Errors");
  const ta = useTranslations("Applications");
  const describeError = useErrorText();
  const locale = useLocale();

  const [applicationList, setApplicationList] = useState<{ filter: ApplicationFilter; view: ApplicationView; key: number }>({ filter: "all", view: "board", key: 0 });
  const trackingView = applicationList.view;
  const [preferredTracking, rememberTracking] = useWorkspacePreference("application_view", "board");
  const defaultTracking = preferredTracking === "list" ? "list" : "board";
  type Visit = { tab: RightTab; tracking?: ApplicationView };
  const [history, setHistory] = useState<{ views: Visit[]; index: number }>({ views: [{ tab: "home" }], index: 0 });
  const activeRightTab = history.views[history.index].tab;
  const setActiveRightTab = (tab: RightTab, view = trackingView) => setHistory(old => {
    const tracking = tab === "applications" ? view : undefined;
    const current = old.views[old.index];
    if (current.tab === tab && current.tracking === tracking) return old;
    const views = [...old.views.slice(0, old.index + 1), { tab, tracking }].slice(-50);
    return { views, index: views.length - 1 };
  });
  const railWidth = usePaneSize("kompyle_navigation_width", 232, 204, 320);
  const [focusMode, setFocusMode] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [commandsOpen, setCommandsOpen] = useState(false);
  const [createOnOpen, setCreateOnOpen] = useState(false);
  const [tourActive, setTourActive] = useState(false);
  const onHome = activeRightTab === "home";
  const documentView = !onHome && activeRightTab !== "applications";
  const applications = useApplications(!documentView || commandsOpen);
  const [selectedApplicationId, setSelectedApplicationId] = useState<string | null>(null);
  const [workingApplicationId, setWorkingApplicationId] = useState<string | null>(null);
  const [applicationDraft, setApplicationDraft] = useState<NewApplicationDraft | null>(null);
  const [recentApplicationExports, setRecentApplicationExports] = useState<RecentApplicationExport[]>([]);
  const [postingKey, setPostingKey] = useState(0);
  /** Incremented to bring the ATS posting field into focus. */
  const [atsTriggerKey, setAtsTriggerKey] = useState(0);
  /** The active job posting, kept per CV profile (attached context of the assistant). */
  const [jobByProfile, setJobByProfile] = useState<Record<string, string>>({});
  /** Incremented to run the ATS audit of the selected version (explicit action). */
  const [atsRunKey, setAtsRunKey] = useState(0);
  /** Incremented after an adaptation: the CV composer switches to "Edit". */
  const [editAfterKey, setEditAfterKey] = useState(0);
  /** Fil de la conversation avec l'IA (demandes figées et réponses liées). */
  const [thread, setThread] = useState<ChatItem[]>([]);
  /** Assistant dock (trailing). Closed until the stored preference is read. */
  const [prepareInterview, setPrepareInterview] = useState(false);
  const [assistantOpen, setAssistantOpenState] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const assistantWidth = usePaneSize("kompyle_assistant_width", 396, 300, 580);
  const platform = useShortcutPlatform();
  const assistantButtonRef = useRef<HTMLButtonElement>(null);
  const dockRef = useRef<HTMLElement>(null);
  const documentRef = useRef<HTMLElement>(null);
  /** Element focused before Import/Settings opened: focus returns there. */
  const returnFocusRef = useRef<HTMLElement | null>(null);
  /** Settings window (title-bar gear, Ctrl+,) and the section it shows. */
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>("general");
  /** Import view, and a file dropped on the window. */
  const [importedSource, setImportedSource] = useState<{ cv: ImportedCV; slug: string; pageCount?: number; assistantSourceKey?: string } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importFile, setImportFile] = useState<File[] | null>(null);
  const [fileDragOver, setFileDragOver] = useState(false);
  const dragDepth = useRef(0);

  const profile = useProfileManager(locale);
  const documents = useWorkspaceDocuments(profile.libraryRows,
    tourActive || profile.profilesLoading ? null : profile.currentProfileId, activeRightTab);
  const initialCoverLetter = useInitialCoverLetter();
  const router = useRouter();
  const pathname = usePathname();

  // Scope assistant replies to the document, including versions of a profile.
  const [chatKey, setChatKey] = useState(profile.documentKey);
  // An adaptation started in the assistant keeps its active conversation.
  // Explicit navigation still mounts a fresh workspace for the destination.
  const [workspaceKey, setWorkspaceKey] = useState(0);
  if (!sameDocument(chatKey, profile.documentKey)) {
    setWorkspaceKey(key => key + 1);
    setChatKey(profile.documentKey);
    setThread([]);
  }
  const [threadOwner, setThreadOwner] = useState(profile.selectedProfile);
  if (threadOwner !== profile.selectedProfile) {
    setThreadOwner(profile.selectedProfile);
    if (chatKey.startsWith("draft:") && profile.documentKey.startsWith("row:") && sameDocument(chatKey, profile.documentKey)) {
      if (jobByProfile[threadOwner]) {
        const next = { ...jobByProfile, [profile.selectedProfile]: jobByProfile[threadOwner] };
        delete next[threadOwner];
        setJobByProfile(next);
      }
    } else setThread([]);
  }

  const jobDescription = jobByProfile[profile.selectedProfile] ?? "";
  const setJobDescription = (value: string) => setJobByProfile((m) => ({ ...m, [profile.selectedProfile]: value }));

  /** Updates the answer bound to one request (never another document's entry). */
  const updateReply = useCallback((snapshotId: string, patch: Partial<AIReply>) => {
    setThread((prev) => prev.map((m) => (m.role === "assistant" && m.snapshotId === snapshotId ? { ...m, reply: { ...m.reply, ...patch } } : m)));
  }, []);

  /** Which document the last AI operation is about (its status follows it). */
  const [opTarget, setOpTarget] = useState<"cv" | "letter">("cv");
  if (profile.loadingType && profile.loadingType !== opTarget) setOpTarget(profile.loadingType);

  // Stored dock preference (read after mount: the server has no storage).
  useEffect(() => {
    const timer = window.setTimeout(() => setAssistantOpenState(readAssistantPref()), 0);
    return () => window.clearTimeout(timer);
  }, []);

  const focusAssistantInput = useCallback(() => {
    const inputs = dockRef.current?.querySelectorAll<HTMLTextAreaElement>("textarea:not(:disabled)");
    const visible = Array.from(inputs ?? []).filter(node => node.getClientRects().length);
    (visible.find(node => node.hasAttribute("data-chat")) ?? visible[0])?.focus();
  }, []);

  /** Opens/closes the Assistant. Focus moves into the dock on open and back to
   *  its toggle on close. `persist` = false for temporary openings (tour). */
  const setAssistantOpen = useCallback((open: boolean, persist = true) => {
    setAssistantOpenState(open);
    setExpanded(open && window.matchMedia("(max-width: 720px)").matches);
    if (persist) writeAssistantPref(open);
    requestAnimationFrame(() => {
      if (open) focusAssistantInput();
      else assistantButtonRef.current?.focus();
    });
  }, [focusAssistantInput]);
  const toggleAssistant = () => setAssistantOpen(!assistantOpen);
  const handleAssistantCommand = () => {
    if (focusMode) { setFocusMode(false); setAssistantOpen(true); return; }
    if (importOpen || settingsOpen || libraryOpen || !documentView) {
      goToRightTab(documentView ? activeRightTab : "cv");
      setAssistantOpen(true);
    } else {
      toggleAssistant();
    }
  };

  /** Shows a document view; closes Import/Settings if one covers the document. */
  const goToRightTab = (tab: RightTab, index?: number, view = trackingView) => {
    setCommandsOpen(false);
    setFocusMode(false);
    if (tab === "applications" && view !== trackingView) {
      setApplicationList(previous => ({ ...previous, view }));
      setSelectedApplicationId(null);
    }
    if (index === undefined) setActiveRightTab(tab, view);
    else setHistory({ ...history, index });
    if ((tab === "applications" || tab === "ats") && assistantOpen) setAssistantOpen(false, false);
    if (importOpen) closeImport();
    if (settingsOpen) closeSettings();
    if (libraryOpen) closeLibrary();
  };

  // Calendar, statistics and filtered links are temporary destinations.
  // Only an explicit choice of list or board changes the sidebar default.
  const setTrackingView = (view?: ApplicationView) => {
    if (view === "list" || view === "board") rememberTracking(view);
    goToRightTab("applications", undefined, view ?? defaultTracking);
  };

  const profileList = profile.profiles.filter((row) => !row.archived || row.slug === profile.selectedProfile);

  const rememberFocus = () => {
    if (!importOpen && !settingsOpen && !libraryOpen) returnFocusRef.current = document.activeElement as HTMLElement | null;
  };
  const restoreFocus = () => {
    const el = returnFocusRef.current;
    returnFocusRef.current = null;
    requestAnimationFrame(() => {
      if (el?.getClientRects().length) el.focus();
      else documentRef.current?.focus();
    });
  };

  const openSettings = (section: SettingsSection = settingsSection) => {
    rememberFocus();
    setLibraryOpen(false);
    setSettingsSection(section);
    setSettingsOpen(true);
  };
  /** Back from Settings: to Import if it is open underneath, else to the document. */
  const closeSettings = () => {
    setSettingsOpen(false);
    if (!importOpen) restoreFocus();
    else requestAnimationFrame(() => document.getElementById("import-title")?.focus());
  };

  const closeLibrary = () => {
    setLibraryOpen(false);
    if (importOpen) requestAnimationFrame(() => document.getElementById("import-title")?.focus());
    else restoreFocus();
  };

  const showLibrary = (create: boolean) => {
    setCreateOnOpen(create);
    rememberFocus();
    setSettingsOpen(false);
    setLibraryOpen(true);
  };

  const openLibrary = () => showLibrary(false);

  const showLibraryDocument = () => {
    goToRightTab("cv");
  };

  /** The tour shows the document view (the Assistant is left as it is), then
   *  gives the user back the tab they were on. */
  const prepareTour = () => {
    const previousTab = activeRightTab;
    setTourActive(true);
    if (libraryOpen) closeLibrary();
    if (importOpen) closeImport();
    if (settingsOpen) setSettingsOpen(false);
    setActiveRightTab("cv");
    return () => {
      setTourActive(false);
      if (previousTab !== "cv") setActiveRightTab(previousTab);
    };
  };

  const openImport = (file: File[] | null = null) => {
    setImportedSource(null);
    rememberFocus();
    setLibraryOpen(false);
    setImportFile(file);
    setImportOpen(true);
  };
  const openTranslation = () => {
    rememberFocus();
    setImportedSource({
      assistantSourceKey: profile.documentKey,
      slug: profile.selectedProfile,
      cv: { ...profile.currentCV, language: cvLanguage(profile.currentCV) },
    });
    setImportOpen(true);
  };
  const closeImport = () => {
    setImportedSource(null);
    setImportOpen(false);
    setImportFile(null);
    if (!settingsOpen) restoreFocus();
  };

  // Opened from the installer's "Add my AI key" choice (desktop app).
  useEffect(() => {
    if (!takeLaunchIntent("ai-keys")) return;
    const timer = window.setTimeout(() => {
      setSettingsSection("ai");
      setSettingsOpen(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  // Desktop app: an export has been saved → offer to show it in its folder.
  useEffect(() => {
    const desktop = getDesktop();
    if (!desktop) return;
    // Completion is announced only when the shell confirms the file was written.
    const offDone = desktop.onDownloadDone(({ path, filename }) => {
      toast.success(tDesktop("exported", { filename }), {
        action: { label: tDesktop("show_in_folder"), onClick: () => void desktop.showInFolder(path) },
      });
    });
    const offFailed = desktop.onDownloadFailed?.(({ filename, state }) => {
      if (state === "cancelled") toast(tDesktop("export_cancelled", { filename }));
      else toast.error(tDesktop("export_interrupted", { filename }), { description: tDesktop("export_interrupted_hint") });
    });
    return () => {
      offDone();
      offFailed?.();
    };
  }, [tDesktop]);

  // The library could not be refreshed while a CV is open: it is kept, the list may be outdated.
  useEffect(() => {
    if (!profile.libraryError || !profile.documentReady) return;
    toast.error(tErrors("library_refresh_failed"), {
      id: "library-refresh", duration: Infinity,
      description: describeError(profile.libraryError).message,
      action: { label: tErrors("library_retry"), onClick: profile.retryLibrary },
    });
  }, [profile.libraryError, profile.documentReady, profile.retryLibrary, tErrors, describeError]);

  // Opened from the installer's "Import my CV" choice (desktop app).
  useEffect(() => {
    if (profile.initialLoading || !takeLaunchIntent("import")) return;
    const timer = window.setTimeout(() => {
      setImportFile(null);
      setImportOpen(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [profile.initialLoading]);

  /** Bascule l'interface dans la langue `lang` (le profil actif est rechargé
   *  dans cette langue). Le toast éventuel est réaffiché après la bascule. */
  /** Save before changing the interface locale and reopening the same document. */
  const switchLanguageSafely = async (lang: string) => {
    if (!(await profile.saveNow())) {
      toast.error(tErrors("language_blocked"), {
        id: "language-blocked", duration: Infinity,
        description: profile.saveError ? describeError(profile.saveError).message : undefined,
        action: { label: tp("retry_save"), onClick: profile.handleSave },
      });
      return;
    }
    router.replace(pathname, { locale: lang });
  };

  /** Imports only the source language, with the selected template and theme. */
  const handleImportApply = async (imported: ImportedCV, target: ImportTarget, pageCount?: number): Promise<true | string> => {
    const language: CVLang = isCVLang(imported.language) ? imported.language : detectCVLanguage(imported);
    const template = profile.selectedTemplate;

    if (target.mode === "new" || !profile.mainProfileId) {
      const name = target.mode === "new" ? target.profileName : stripHtml(imported.personalInfo.name).trim() || ti("default_profile_name");
      const newTemplate = isCollectionTemplate(template) ? template : DEFAULT_TEMPLATE;
      const base = emptyCV(newTemplate);
      const theme = profile.currentCV.layout?.theme;
      if (newTemplate === template && base.layout && theme) base.layout = { ...base.layout, theme };
      const data = { ...applyImportedCV(base, imported, pageCount), language };
      const created = await profile.createProfile(name, { template: newTemplate, cv: data, language });
      if ("error" in created) return ti("apply_new_error") + " " + describeError(created.error).message;
      setActiveRightTab("cv");
      closeImport();
      toast.success(ti("toast_new_success", { name }));
      return true;
    }

    const data = { ...applyImportedCV(profile.currentCV, imported, pageCount), language };
    if (language !== cvLanguage(profile.currentCV)) {
      if (!(await profile.saveNow())) return ti("apply_replace_error") + " " + tErrors("save_pending_first");
      try {
        await profile.saveImportedLanguage(profile.selectedProfile, language, data, template);
      } catch (error) {
        return ti("apply_replace_error") + " " + describeError(toApiError(error)).message;
      }
      setActiveRightTab("cv");
      closeImport();
      toast.success(ti("toast_applied"));
      return true;
    }


    const previousCV = profile.currentCV;
    const previousLetter = profile.coverLetterData;
    const documentKey = profile.documentKey;
    profile.updateCV(markUndoableChange(data), documentKey);
    // La lettre reprend le modèle vierge : elle utilise le nom et le contact importés.
    profile.setCoverLetterData(null);
    setActiveRightTab("cv");
    closeImport();
    toast.success(ti("toast_applied"), {
      description: ti("toast_applied_hint", { shortcut: shortcutKeys("undo", getShortcutPlatform()).join("+") }),
      duration: 10_000,
      action: {
        label: ti("undo"),
        onClick: () => {
          if (profile.updateCV(previousCV, documentKey)) {
            profile.setCoverLetterData(previousLetter);
          }
        },
      },
    });
    return true;
  };

  /** Glisser-déposer d'un fichier sur l'aperçu : ouvre l'import (lecture locale). */
  const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes("Files");
  const fileDropHandlers = {
    onDragEnter: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth.current++;
      setFileDragOver(true);
    },
    onDragOver: (e: React.DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setFileDragOver(false);
    },
    // Capture phase: the import view stops the drop from bubbling (it reads the
    // file itself), yet dragenter still bubbles here. Without this reset the
    // overlay stays on and shows over the canvas once the import view closes.
    onDropCapture: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      dragDepth.current = 0;
      setFileDragOver(false);
    },
    onDrop: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      const files = Array.from(e.dataTransfer.files);
      if (files.length) openImport(files);
    },
  };
  // Keyboard shortcuts (list and keys: src/lib/shortcuts.ts, shown in Settings).
  const layerOpen = importOpen || settingsOpen || libraryOpen;
  const canFocus = (activeRightTab === "cv" || activeRightTab === "letter") && !layerOpen && !tourActive && !expanded;
  const focused = canFocus && focusMode;
  const dockVisible = assistantOpen && !layerOpen && documentView && !focused;
  const toggleFocus = () => {
    setFocusMode(previous => !previous);
    documentRef.current?.focus({ preventScroll: true });
  };
  const toggleCommands = () => {
    if (commandsOpen) setCommandsOpen(false);
    else if (!layerOpen && !tourActive && !document.querySelector('[role="alertdialog"], [role="dialog"]')) setCommandsOpen(true);
  };
  const exportDocument = () => {
    goToRightTab(activeRightTab === "letter" ? "letter" : "cv");
    window.setTimeout(() => window.dispatchEvent(new Event(OPEN_EXPORT_EVENT)), 0);
  };
  useShortcuts({
    commands: toggleCommands,
    viewHome: () => goToRightTab("home"),
    // Always: the focused field may hold keystrokes not committed yet, and a
    // save in flight is queued behind (never skipped, never overtaken).
    save: () => profile.handleSave(),
    import: () => openImport(),
    export: exportDocument,
    settings: () => openSettings(),
    togglePanel: handleAssistantCommand,
    focusMode: canFocus && !commandsOpen && !shortcutsOpen ? () => {
      if (!document.querySelector('[aria-modal="true"], [role="menu"]')) toggleFocus();
    } : undefined,
    cyclePanes: () => {
      if (libraryOpen || importOpen || settingsOpen) return;
      if (dockVisible && !dockRef.current?.contains(document.activeElement)) {
        focusAssistantInput();
      } else {
        documentRef.current?.focus();
      }
    },
    shortcuts: () => { if (!tourActive) setShortcutsOpen(true); },
    tour: requestTour,
    library: openLibrary,
    viewCV: () => goToRightTab("cv"),
    viewLetter: () => goToRightTab("letter"),
    viewATS: () => goToRightTab("ats"),
    viewApplications: () => setTrackingView(),
    applicationsView: view => setTrackingView(view),
    // N: new application, only from the Applications view (as its "New" button).
    newApplication: activeRightTab === "applications" && !libraryOpen && !importOpen && !settingsOpen && !applicationDraft
      ? () => setApplicationDraft({ id: uuidv4(), fields: newApplication("", profile.currentProfileId), audit: null })
      : undefined,
  }, () => setCommandsOpen(false));

  const aiConfig = useAIProviderConfig();
  const apiKeys = useApiKeys();
  const atsChecked = useATSCheckedVersions();

  // ID de la version de CV affichée (CV principal ou adaptation sélectionnée).
  const currentCvVersionId = profile.currentProfileId ?? profile.mainProfileId ?? null;
  const applicationDocumentId = profile.currentProfileId;
  const workingApplication = applications.items.find((item) => item.id === workingApplicationId);
  const selectedApplication = applications.items.find((item) => item.id === selectedApplicationId);
  const linkedId = selectedApplication?.documentId;
  const auditId = activeRightTab === "applications" && selectedApplication?.audit ? linkedId : null;
  const remoteId = auditId !== profile.currentProfileId ? auditId : null;
  const [remoteRevision, setRemoteRevision] = useState<{ id: string; revision: string } | null>(null);
  useEffect(() => {
    if (!remoteId) return;
    const controller = new AbortController();
    void fetchJson("/api/cv-profiles/" + encodeURIComponent(remoteId) + "?revision", { signal: controller.signal },
      (v): v is { revision: string } => !!v && typeof (v as { revision: string }).revision === "string")
      .then(({ revision }) => {
        if (!controller.signal.aborted) setRemoteRevision({ id: remoteId, revision });
      }).catch(() => { if (!controller.signal.aborted) setRemoteRevision(null); });
    return () => controller.abort();
  }, [remoteId, profile.libraryRows]);
  const revision = remoteId ? (remoteRevision?.id === remoteId ? remoteRevision.revision : null)
    : auditId ? applicationCvRevision(profile.currentCV) : null;
  const documentRevisions = auditId && revision ? { [auditId]: revision } : {};

  const openApplicationDocument = async (item: Application, target: "cv" | "letter" | "ats" | "interview", run?: boolean) => {
    const slug = item.documentId ? await profile.openLinkedDocument(item.documentId) : profile.selectedProfile;
    if (slug === false) {
      toast.error(ta("document_missing"));
      return false;
    }
    setWorkingApplicationId(item.id);
    setJobByProfile((old) => ({ ...old, [slug]: item.posting }));
    setPostingKey((n) => n + 1);
    goToRightTab(target === "interview" ? "cv" : target);
    if (target === "interview") {
      setPrepareInterview(true);
      setAssistantOpen(true);
    }
    if (run) setAtsRunKey((n) => n + 1);
    return true;
  };

  const saveApplicationFromAts = (posting: string, audit: ApplicationAudit | null) => {
    const item = workingApplication?.posting === posting ? workingApplication :
      applications.items.find((entry) => entry.posting === posting && entry.documentId === applicationDocumentId);
    if (item) {
      setSelectedApplicationId(item.id);
      if (audit && item.documentId === applicationDocumentId) {
        void applications.saveAudit(item, audit).catch(() => toast.error(ta("audit_save_failed")));
      }
    } else {
      setApplicationDraft({ id: uuidv4(), fields: newApplication(posting, applicationDocumentId), audit });
    }
    goToRightTab("applications");
  };

  const recordApplicationAudit = (posting: string, audit: ApplicationAudit) => {
    if (!workingApplication || workingApplication.posting !== posting || workingApplication.documentId !== applicationDocumentId) return;
    void applications.saveAudit(workingApplication, audit).catch(() => toast.error(ta("audit_save_failed")));
  };

  const rememberApplicationExport = (kind: RecentApplicationExport["kind"]) => {
    if (!workingApplication || workingApplication.documentId !== applicationDocumentId) return undefined;
    const applicationId = workingApplication.id;
    return (file: File) => {
      if (!file.size || file.size > MAX_APPLICATION_FILE_BYTES || !applicationFileType(file.name)) return;
      setRecentApplicationExports((entries) => [{ id: uuidv4(), applicationId, file, kind }, ...entries].slice(0, 12));
    };
  };

  // « Prénom Nom — Titre · nom-de-version » : ce que l'utilisateur reconnaît
  // dans le sélecteur de versions et le menu de profil, pas un identifiant DB.
  const cvDisplayName = (() => {
    const pi = profile.currentCV.personalInfo;
    // Les champs CV peuvent porter du HTML inline (style appliqué sur le canvas) :
    // on le retire ici car ce libellé s'affiche en texte brut (sélecteur, ATS, menu).
    const fullName = stripHtml(pi.name || "").trim() || tp("active_label");
    const role = stripHtml(pi.role || "").trim();
    const isAdaptation = !!profile.currentProfileId && profile.currentProfileId !== profile.mainProfileId;
    const versionName = isAdaptation
      ? stripHtml(profile.versions.find((v) => v.id === profile.currentProfileId)?.name || "")
      : tr("tab_cv");
    const head = role ? `${fullName} — ${role}` : fullName;
    return versionName ? `${head} · ${versionName}` : head;
  })();
  const versionTitle = profile.isAdapted
    ? stripHtml(profile.libraryRows.find((row) => row.id === profile.currentProfileId)?.name ?? "")
    : "";
  const windowTitle = versionTitle || profileList.find((row) => row.slug === profile.selectedProfile)?.name || "";
  useEffect(() => {
    getDesktop()?.setDocumentTitle?.(windowTitle, locale);
  }, [windowTitle, locale]);

  const retrySnapshotRef = useRef<(s: AIRequestSnapshot) => void>(() => {});
  const { run: runAI, cancel: aiCancel, conflict, dismissConflict } = useAISubmission({
    selectedProfile: profile.selectedProfile,
    currentProfileId: profile.currentProfileId,
    currentCV: profile.currentCV,
    coverLetterData: profile.coverLetterData,
    applyAdaptation: (cv) => profile.applyAdaptation(cv, workingApplication?.posting === jobDescription ? `${workingApplication.title} · ${workingApplication.company}` : undefined, setChatKey),
    // Same request again (instruction, document, scope and posting as sent).
    onRetry: (s) => retrySnapshotRef.current(s),
    onOpenKeys: () => openSettings("ai"),
    setCurrentCV: profile.setCurrentCV,
    setCoverLetterData: profile.setCoverLetterData,
    setStatus: profile.setStatus,
    setStatusMessage: profile.setStatusMessage,
    setStatusDetails: profile.setStatusDetails,
    setLoadingType: profile.setLoadingType,
    onReply: updateReply,
    t,
  });
  const isLoading = profile.status === "loading";
  const aiIdentity = identityOf(profile.selectedProfile, profile.currentProfileId);

  /** Reveals the assistant (no focus move: the user may be typing elsewhere). */
  const revealAssistant = () => {
    setFocusMode(false);
    if (importOpen) closeImport();
    if (settingsOpen) setSettingsOpen(false);
    if (libraryOpen) closeLibrary();
    if (!assistantOpen) setAssistantOpenState(true);
  };

  /** Sends one frozen request: the conversation entry and the request share the snapshot. */
  const submitSnapshot = async (snapshot: AIRequestSnapshot): Promise<SubmitOutcome> => {
    const pendingText =
      snapshot.kind === "adapt-cv" ? t("status_loading_cv")
        : snapshot.kind === "generate-letter" ? t("status_loading_letter")
          : snapshot.kind === "refine-cv" ? t("status_loading_refine_cv")
            : snapshot.kind === "refine-letter" ? t("status_loading_refine_letter")
              : tcp("reply_ats_started");
    setThread((prev) => [
      ...prev,
      { id: `u-${snapshot.id}`, role: "user", snapshot },
      {
        id: `a-${snapshot.id}`,
        role: "assistant",
        snapshotId: snapshot.id,
        document: snapshot.document,
        reply: { status: snapshot.kind === "ats-check" ? "success" : "pending", text: pendingText },
      },
    ]);
    if (snapshot.kind === "ats-check") {
      // The existing ATS workflow audits the selected version against this posting.
      setActiveRightTab("ats");
      setAtsRunKey((k) => k + 1);
      return "ok";
    }
    const ok = await runAI(snapshot);
    if (ok && snapshot.kind === "adapt-cv") setEditAfterKey((k) => k + 1);
    return ok ? "ok" : "failed";
  };

  // Kept current after each render: the recovery action of a failed reply
  // resubmits the same snapshot (new id) with today's handlers.
  useEffect(() => {
    retrySnapshotRef.current = (s: AIRequestSnapshot) => {
      if (isLoading) return;
      revealAssistant();
      void submitSnapshot({ ...s, ...snapshotStamp() });
    };
  });

  /** Snapshot for an action started outside the composer (reply actions, cross-document shortcuts). */
  const quickSnapshot = (kind: "generate-letter" | "adapt-cv"): AIRequestSnapshot => ({
    ...snapshotStamp(),
    kind,
    label: kind === "adapt-cv" ? "adapt_cv" : "draft_letter",
    document: kind === "adapt-cv" ? "cv" : "letter",
    identity: aiIdentity,
    profile: profile.selectedProfile,
    versionId: currentCvVersionId,
    versionLabel: cvDisplayName,
    cvScope: null,
    letterScope: null,
    scopeLabel: kind === "adapt-cv" ? tcp("scope_new_version") : profile.coverLetterData ? tcp("scope_replace_letter") : tcp("scope_new_letter"),
    instruction: null,
    job: jobDescription.trim(),
    content: JSON.stringify(cvForAiPrompt(profile.currentCV), null, 2),
    provider: aiConfig.provider,
    model: aiConfig.model,
    cv: profile.currentCV,
    letter: profile.coverLetterData,
  });
  const startFromElsewhere = (kind: "generate-letter" | "adapt-cv") => {
    if (jobDescription.trim().length < 20 || isLoading) return;
    revealAssistant();
    void submitSnapshot(quickSnapshot(kind));
  };

  /** Actions proposées sous une réponse réussie de l'assistant. */
  const replyActions = (item: Extract<ChatItem, { role: "assistant" }>) =>
    item.document === "letter" ? (
      <MessageAction icon={<Mail />} label={tc("action_view_letter")} onClick={() => goToRightTab("letter")} />
    ) : item.document === "ats" ? (
      <MessageAction icon={<ShieldCheck />} label={tc("action_check_ats")} onClick={() => goToRightTab("ats")} />
    ) : (
      <>
        <MessageAction icon={<FileText />} label={tc("action_view_cv")} onClick={() => goToRightTab("cv")} />
        <MessageAction
          icon={<ShieldCheck />}
          label={tc("action_check_ats")}
          onClick={() => {
            goToRightTab("ats");
            setAtsTriggerKey((k) => k + 1);
          }}
        />
        {jobDescription.trim().length >= 20 && (
          <MessageChip icon={<Mail />} disabled={isLoading} onClick={() => startFromElsewhere("generate-letter")}>
            {tcp("secondary_letter")}
          </MessageChip>
        )}
      </>
    );

  const renderAIPanel = () => (
    <AssistantPanel
      document={activeRightTab === "applications" || activeRightTab === "home" ? "cv" : activeRightTab}
      cv={profile.currentCV}
      letter={profile.coverLetterData}
      profile={profile.selectedProfile}
      versionId={currentCvVersionId}
      identity={aiIdentity}
      prepareInterview={prepareInterview}
      onInterviewReady={() => setPrepareInterview(false)}
      chatKey={String(workspaceKey)}
      storageKey={profile.documentKey.startsWith("draft:") && !profile.isAdapted
        ? "sample:" + cvLanguage(profile.currentCV) : profile.documentKey}
      versionLabel={cvDisplayName}
      jobDescription={jobDescription}
      onJobDescriptionChange={setJobDescription}
      provider={aiConfig.provider}
      model={aiConfig.model}
      onModelChange={aiConfig.selectModel}
      apiKey={apiKeys.keys[aiConfig.provider]}
      expanded={expanded}
      onExpand={() => setExpanded(v => !v)}
      onEditCV={next => profile.setCurrentCV(markUndoableChange(next))}
      onEditLetter={next => profile.setCoverLetterData(next)}
      onTranslate={openTranslation}
      keyMissing={!apiKeys.keys[aiConfig.provider]}
      onOpenKeys={() => openSettings("ai")}
      busy={isLoading}
      thread={thread}
      onRemoveRequests={ids => setThread(list => list.filter(item => !ids.includes(item.role === "user" ? item.snapshot.id : item.snapshotId)))}
      onSubmit={submitSnapshot}
      onCancel={aiCancel}
      replyActions={replyActions}
      editAfterKey={editAfterKey}
      onHide={() => setAssistantOpen(false)}
    />
  );

  // Operation status of the documents (CV / letter), derived from the real
  // request state: running, success, failure, cancellation, held result.
  const keyMissing = !apiKeys.keys[aiConfig.provider];
  const opState: OperationState | null =
    profile.status === "loading"
      ? { phase: "running", label: profile.statusMessage }
      : profile.status === "success"
        ? { phase: "success", label: profile.statusMessage }
        : profile.status === "cancelled"
          ? { phase: "cancelled", label: profile.statusMessage, detail: tOp("cancelled_detail") }
          : profile.status === "error"
            ? { phase: "error", label: profile.statusMessage, detail: conflict ? tOp("conflict_detail") : undefined }
            : null;
  const dismissStatus = () => {
    if (conflict) dismissConflict();
    profile.setStatus("idle");
  };
  const operationStatus = (
    <OperationStatus
      state={opState}
      // A strip under the command row while there is something to say; the
      // live region stays mounted (empty, zero height) the rest of the time.
      className={opState ? "min-h-9 border-b border-border-subtle bg-chrome px-3 py-1" : "h-0 overflow-hidden"}
      onCancel={aiCancel}
      cancelLabel={t("btn_cancel")}
      onDismiss={dismissStatus}
      dismissLabel={tOp("dismiss")}
      actions={
        conflict ? (
          <>
            <Button size="sm" className="h-7 shrink-0 px-2.5 text-xs" onClick={() => { conflict.apply(); dismissConflict(); }}>
              {tOp("apply_anyway")}
            </Button>
            <Button variant="ghost" size="sm" className="h-7 shrink-0 px-2 text-xs" onClick={dismissStatus}>
              {tOp("keep_edits")}
            </Button>
          </>
        ) : profile.status === "error" && keyMissing ? (
          <Button variant="outline" size="sm" className="h-7 shrink-0 px-2.5 text-xs" onClick={() => openSettings("ai")}>
            {tw("open_ai_keys")}
          </Button>
        ) : null
      }
    />
  );

  const openWorkspaceDocument = async (id: string, kind: "cv" | "letter" = "cv") => {
    const linked = applications.items.filter((item) => item.documentId === id);
    if (linked.length === 1) return openApplicationDocument(linked[0], kind);
    if (await profile.openLinkedDocument(id) === false) return false;
    setWorkingApplicationId(null);
    goToRightTab(kind);
    return true;
  };

  const workspaceActions: WorkspaceActions = {
    view: goToRightTab,
    library: openLibrary,
    create: () => showLibrary(true),
    importCV: () => openImport(),
    newApplication: () => {
      setApplicationDraft({ id: uuidv4(), fields: newApplication("", applicationDocumentId), audit: null });
      goToRightTab("applications");
    },
    applications: (filter, id, view) => {
      const target = view ?? (filter === "all" ? defaultTracking : "list");
      goToRightTab("applications", undefined, target);
      setApplicationList(old => ({ filter, view: target, key: old.key + 1 }));
      setSelectedApplicationId(id ?? null);
    },
    open: ({ row, kind }) => void openWorkspaceDocument(row.id, kind),
    commands: toggleCommands,
    settings: () => openSettings(),
    assistant: handleAssistantCommand,
    backup: () => openSettings("data"),
    exportDocument,
  };

  /** "Restart and update": never while an AI operation or an import is running
   *  (the main process then saves the edits before it quits). */
  const installUpdate = () => {
    const updates = desktopUpdates();
    if (!updates) return;
    if (profile.loadingType || importOpen) {
      toast.error(tUpdate("error_busy"));
      return;
    }
    void updates.install();
  };
  /** No document could be opened (library unreadable at startup). */
  const libraryBlocked = !profile.documentReady && !!profile.libraryError && !profile.initialLoading;
  const sidebarOwner = settingsOpen ? "settings" : libraryOpen ? "library" : importOpen ? "import" : activeRightTab;

  return (
    // A file dropped anywhere on the window opens the import (desktop-first).
    <SidebarProvider owner={sidebarOwner}>
    <FocusMode.Provider value={{ active: focused, leave: () => setFocusMode(false), assist: handleAssistantCommand }}>
    <div data-desktop-workspace data-focus-mode={focused || undefined} style={{ "--rail-width": railWidth.size + "px" } as React.CSSProperties} className="relative flex h-dvh flex-col overflow-hidden bg-chrome font-sans text-foreground" {...fileDropHandlers}>
      {!layerOpen && !(expanded && dockVisible) && (
        <a href="#workspace-main" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-[110] focus:rounded-md focus:bg-panel focus:p-3">
          {tw("skip_content")}
        </a>
      )}
      <Header
        onCommands={toggleCommands}
        historyControls={<div className="hidden gap-0.5 lg:flex">
          {([-1, 1] as const).map(step => {
            const index = history.index + step;
            const Icon = step < 0 ? ChevronLeft : ChevronRight;
            const label = tw(step < 0 ? "previous_view" : "next_view");
            return <Button key={step} variant="ghost" size="icon-xs" disabled={!history.views[index] || tourActive || !!applicationDraft}
              aria-label={label} title={label} onClick={() => goToRightTab(history.views[index].tab, index, history.views[index].tracking)}><Icon size={15} /></Button>;
          })}
        </div>}
        trackingView={trackingView}
        recentDocuments={documents}
        openRecent={workspaceActions.open}
        openTracking={setTrackingView}
        assistant={<>
          {canFocus && <Button size="icon-xs" variant="ghost" aria-pressed={focused} aria-keyshortcuts={shortcutAria("focusMode", platform)}
            title={tw(focused ? "leave_focus_mode" : "focus_mode") + " (" + shortcutKeys("focusMode", platform).join("+") + ")"} aria-label={tw("focus_mode")}
            onClick={toggleFocus}><Maximize2 size={15} /></Button>}
          <button
            ref={assistantButtonRef}
            type="button"
            disabled={layerOpen || tourActive || commandsOpen || !!applicationDraft}
            className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-1.5 text-[13px] font-medium text-muted-foreground hover:bg-surface-hover hover:text-foreground aria-expanded:bg-selected aria-expanded:text-primary disabled:opacity-50"
            onClick={handleAssistantCommand}
            aria-label={tw("assistant")}
            aria-expanded={dockVisible}
            aria-controls="assistant-dock"
            aria-keyshortcuts={shortcutAria("togglePanel", platform)}
            data-tour="assistant-toggle"
            title={`${tw(dockVisible ? "assistant_hide" : "assistant_show")} (${shortcutKeys("togglePanel", platform).join("+")})`}
          >
            <BotMessageSquare size={16} strokeWidth={1.8} />
            <span className="hidden xl:inline">{tw("assistant")}</span>
          </button>
        </>}
        alerts={<ApplicationAlerts items={applications.items} disabled={layerOpen || tourActive || commandsOpen || !!applicationDraft}
          onOpen={id => workspaceActions.applications("all", id)} />}
        commandsDisabled={layerOpen || tourActive}
        profiles={profileList}
        selectedSlug={profile.selectedProfile}
        documentTitle={versionTitle}
        documentSaved={!!profile.currentProfileId}
        profilesLoading={profile.initialLoading}
        onSelectProfile={(slug) => { profile.handleProfileChange(slug); goToRightTab("cv"); }}
        onManageProfiles={openLibrary}
        documentLanguages={profile.libraryRows.filter((row) => row.slug === profile.selectedProfile && !row.is_adaptation).map((row) => row.locale).filter(isCVLang)}
        currentDocumentLanguage={cvLanguage(profile.currentCV)}
        onDocumentLanguageChange={(language) => { profile.openProfileLanguage(profile.selectedProfile, language); goToRightTab("cv"); }}
        onImport={() => openImport()}
        onShortcuts={() => setShortcutsOpen(true)}
        onOpenSettings={() => (settingsOpen ? closeSettings() : openSettings())}
        saveStatus={profile.saveStatus}
        hasUnsavedChanges={profile.hasUnsavedChanges}
        onSave={profile.handleSave}
        saveErrorText={
          profile.saveError
            ? `${profile.saveOtherFailed ? `${tErrors("save_other_failed")} ` : ""}${describeError(profile.saveError).message}`
            : null
        }
        view={activeRightTab}
        onViewChange={goToRightTab}
        viewCovered={layerOpen}
        onOpenUpdates={() => openSettings("updates")}
      />

      {/* Desktop update notice: its own row under the title bar, never over the document */}
      {commandsOpen && (
        <CommandPalette onTracking={setTrackingView} focused={focused} onToggleFocus={canFocus ? toggleFocus : undefined} actions={workspaceActions} documents={documents} store={applications}
          onClose={() => setCommandsOpen(false)} onSettings={openSettings} onTranslate={openTranslation}
          documentReady={profile.documentReady && !profile.initialLoading && !libraryBlocked}
          onAddEntry={section => {
            profile.updateCV(markUndoableChange(addListEntry(profile.currentCV, section)), profile.documentKey);
            goToRightTab("cv");
          }}
        />
      )}
      <DesktopUpdateBanner onOpenUpdates={() => openSettings("updates")} onInstall={installUpdate} />

      {/* Guided tour: first launch, then the title bar's help button */}
      <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
      <OnboardingTour ready={!profile.initialLoading} prepare={prepareTour} />

      <SidebarSlot />
      <PaneDivider pane={railWidth} label={tw("resize_navigation")} controls="workspace-nav" className="navigation-divider" />
      <div className="workspace-body @container/workspace relative isolate min-h-0 min-w-0 flex-1">
        <div className="editor-split flex h-full min-h-0 min-w-0"
          style={{ "--assistant-width": `${assistantWidth.size}px` } as React.CSSProperties}>
        {/* The document: inert while Import or Settings covers it (its scroll,
            selection and inputs are kept: nothing is unmounted). */}
        <main id="workspace-main" ref={documentRef} tabIndex={-1} className="workspace-frame relative flex min-h-0 min-w-0 flex-1 flex-col bg-workspace" inert={layerOpen || (expanded && dockVisible) || undefined}>
          <div id="workspace-panel-home" inert={activeRightTab !== "home"} role="region" aria-labelledby="workspace-tab-home" className={onHome ? "min-h-0 flex-1 overflow-y-auto" : "hidden"}>
            {onHome && <Dashboard documents={documents} store={applications} actions={workspaceActions} loading={profile.initialLoading}
              libraryError={libraryBlocked && profile.libraryError ? <LibraryLoadError error={profile.libraryError} onRetry={profile.retryLibrary} /> : null} />}
          </div>
          {documentView && libraryBlocked && profile.libraryError && <LibraryLoadError error={profile.libraryError} onRetry={profile.retryLibrary} />}
          {!libraryBlocked && activeRightTab === "cv" && profile.initialLoading && <LoadingSpinner type="cv" />}
          <div className={canFocus && !focused && !libraryBlocked && !profile.initialLoading ? "contents" : "hidden"}>
            <DocumentTabs documents={documents} id={profile.currentProfileId}
              kind={activeRightTab === "cv" || activeRightTab === "letter" ? activeRightTab : null}
              busy={isLoading} dirty={profile.hasUnsavedChanges} save={async () => {
                if (await profile.saveNow()) return true;
                toast.error(tw("tab_save_failed"), {
                  id: "tab-save-failed",
                  action: { label: tw("retry_tab_save"), onClick: () => { void profile.saveNow(); } },
                });
                return false;
              }} open={doc => openWorkspaceDocument(doc.row.id, doc.kind)}
              home={() => goToRightTab("home")} />
          </div>
          <div id="workspace-panel-cv" inert={activeRightTab !== "cv"} role="region" aria-labelledby="workspace-tab-cv"
            className={!libraryBlocked && activeRightTab === "cv" && !profile.initialLoading ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
          {!libraryBlocked && activeRightTab === "cv" && !profile.initialLoading && (
              <CVPreview
                onReplaceAssistant={dockVisible ? () => setAssistantOpen(false) : undefined}
                data={profile.currentCV}
                onChange={(next, docKey) => void profile.updateCV(next, docKey)}
                documentKey={profile.documentKey}
                onExport={rememberApplicationExport("cv")}
                originalData={profile.isAdapted ? profile.originalCV : null}
                template={profile.selectedTemplate}
                onTemplateChange={profile.changeTemplate}
                isAdapting={profile.loadingType === "cv"}
                versions={profile.versions}
                mainProfileId={profile.mainProfileId}
                currentProfileId={profile.currentProfileId}
                onVersionChange={profile.selectVersion}
                onDeleteVersion={profile.deleteVersion}
                onOpenATS={() => {
                  goToRightTab("ats");
                  setAtsTriggerKey((k) => k + 1);
                }}
                atsButtonShine={!atsChecked.isChecked(currentCvVersionId)}
                onTranslate={profile.currentCV.origin === "import" ? openTranslation : undefined}
                onImportSample={isSampleCV(profile.currentCV) ? () => openImport() : undefined}
                statusSlot={operationStatus}
                revisions={{ savedDocumentId: profile.savedDocumentId, onRestore: profile.restoreRevision }}
              />
          )}
          </div>

          <div id="workspace-panel-letter" inert={activeRightTab !== "letter"} role="region" aria-labelledby="workspace-tab-letter"
            className={!libraryBlocked && activeRightTab === "letter" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
          {!libraryBlocked && activeRightTab === "letter" && (
            <CoverLetterPreview
              data={profile.coverLetterData || initialCoverLetter}
              onExport={rememberApplicationExport("letter")}
              personalInfo={profile.currentCV.personalInfo}
              theme={profile.currentCV.layout?.theme}
              isAdapting={profile.loadingType === "letter"}
              onChange={profile.setCoverLetterData}
              statusSlot={operationStatus}
            />
          )}
          </div>

          <div id="workspace-panel-ats" inert={activeRightTab !== "ats"} role="region" aria-labelledby="workspace-tab-ats" className={activeRightTab === "ats" && !libraryBlocked ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
            <ATSChecker
              active={activeRightTab === "ats"}
              cvData={profile.currentCV}
              template={profile.selectedTemplate}
              cvDisplayName={cvDisplayName}
              cvVersionId={currentCvVersionId}
              jobDescription={jobDescription}
              triggerKey={atsTriggerKey}
              runKey={atsRunKey}
              postingKey={postingKey}
              onWriteLetter={posting => { setJobDescription(posting); goToRightTab("letter"); }}
              onSaveApplication={saveApplicationFromAts}
              onApplicationAudit={recordApplicationAudit}
              onChecked={atsChecked.markChecked}
              onEditCV={(cv) => profile.setCurrentCV(markUndoableChange(cv))}
              onApplyRefinedCV={(cv, destination) => {
                // Default: a new adapted version, the original is kept (same as the
                // Assistant). "replace" is the user's explicit choice: undoable edit.
                if (destination === "replace") profile.setCurrentCV(markUndoableChange(cv));
                else void profile.applyAdaptation(cv, workingApplication?.posting === jobDescription ? `${workingApplication.title} · ${workingApplication.company}` : undefined);
                setActiveRightTab("cv");
              }}
              onOpenKeys={() => openSettings("ai")}
            />
          </div>
          <div id="workspace-panel-applications" inert={activeRightTab !== "applications"} role="region" aria-labelledby="workspace-tab-applications" className={activeRightTab === "applications" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
            <ApplicationsView onOpenATS={() => goToRightTab("ats")} key={applicationList.key} initialFilter={applicationList.filter} view={trackingView} setView={setTrackingView}
              active={activeRightTab === "applications"}
              store={applications}
              selectedId={selectedApplicationId}
              onSelect={setSelectedApplicationId}
              draft={applicationDraft}
              onDraft={setApplicationDraft}
              onCreated={(item) => { setSelectedApplicationId(item.id); setWorkingApplicationId(item.id); }}
              currentDocumentId={applicationDocumentId}
              currentDocumentName={cvDisplayName}
              documentRevisions={documentRevisions}
              onOpenDocument={openApplicationDocument}
              recentExports={recentApplicationExports}
            />
          </div>
        </main>

        {dockVisible && !expanded && <>
          <PaneDivider pane={assistantWidth} label={tw("resize_assistant")} controls="assistant-dock" edge="end" fraction={0.45} className="editor-divider-inline" />
        </>}
        {/* Assistant: hidden, never unmounted, so the
            conversation and the draft in the composer are kept. */}
        <aside
          id="assistant-dock"
          ref={dockRef}
          aria-label={tw("assistant")}
          hidden={!dockVisible}
          data-expanded={expanded || undefined}
          className="editor-assistant min-w-0 overflow-hidden bg-chrome"
          style={expanded ? { position: "absolute", inset: 0, zIndex: 30, width: "100%", height: "100%" } : undefined}
          onKeyDown={(event) => {
            if (event.key === "Escape" && !event.defaultPrevented) {
              event.preventDefault();
              if (expanded) setExpanded(false);
              else setAssistantOpen(false);
            }
          }}
        >
          <div className="flex min-h-0 w-full max-w-2xl flex-1 flex-col">{renderAIPanel()}</div>
        </aside>
        </div>

        {/* Import: a temporary workspace view (stays mounted under Settings so
            the draft survives a detour to add an API key). */}
        {importOpen && (
          <div className="workspace-frame absolute inset-0 z-40" inert={settingsOpen || libraryOpen || undefined}>
            {importedSource ? (
              <TranslationOffer fromAssistant={!!importedSource.assistantSourceKey} source={importedSource.cv} provider={aiConfig.provider} model={aiConfig.model}
                apiKey={apiKeys.keys[aiConfig.provider]} onSettings={() => openSettings("ai")} onClose={closeImport}
                separateProfile={profile.libraryRows.some((row) => row.slug === importedSource.slug && !row.is_adaptation && row.locale !== importedSource.cv.language)}
                onSave={async (cv, target) => {
                  if (!(await profile.saveNow())) throw new ApiError("storage_unavailable");
                  const language: CVLang = importedSource.cv.language === "fr" ? "en" : "fr";
                  const template = profile.selectedTemplate;
                  const base = importedSource.assistantSourceKey ? importedSource.cv : emptyCV(template);
                  const data = { ...applyImportedCV(base, cv, importedSource.pageCount), language };
                  if (target.mode === "new") {
                    const result = await profile.createProfile(target.profileName, { template, cv: data, language });
                    if ("error" in result) throw result.error;
                  } else {
                    const slug = importedSource.assistantSourceKey
                      ? await profile.translationProfile(importedSource.assistantSourceKey)
                      : importedSource.slug;
                    await profile.saveImportedLanguage(slug, language, data, template, true);
                  }
                  toast.success(ti("translation_saved"));
                  closeImport();
                }}
              />
            ) : <CVImportView
              backLabel={onHome ? th("back") : activeRightTab === "applications" ? ta("back_to_list") : tw("back_to_document")}
              onClose={closeImport}
              initialFile={importFile}
              ai={{ provider: aiConfig.provider, model: aiConfig.model, apiKey: apiKeys.keys[aiConfig.provider] }}
              onSettings={() => openSettings("ai")}
              canCreateProfile={!!profile.mainProfileId}
              onApply={handleImportApply}
            />}
          </div>
        )}

        {settingsOpen && (
          <SettingsView
            saveWorkspace={profile.saveNow}
            backupBlocked={isLoading || importOpen || profile.initialLoading || !!applicationDraft}
            onClose={closeSettings}
            backLabel={importOpen ? tw("back_to_import") : onHome ? th("back") : tw("back_to_document")}
            section={settingsSection}
            onSectionChange={setSettingsSection}
            onOpenLibrary={openLibrary}
            onSwitchLanguage={(next) => void switchLanguageSafely(next)}
            onReplayTour={() => {
              setSettingsOpen(false);
              requestTour();
            }}
            onInstallUpdate={installUpdate}
          />
        )}

        {libraryOpen && (
          <ProfileLibrary createOnOpen={createOnOpen} manager={profile} applications={applications.items} refreshApplications={applications.refresh}
            onLinkApplication={(item, documentId) => applications.update(item, { ...item, documentId })}
            onOpenApplication={(item) => workspaceActions.applications("all", item.id)}
            onOpenDocument={openWorkspaceDocument}
            onDocumentReady={showLibraryDocument} onClose={closeLibrary} onImport={() => openImport()} />
        )}

        {fileDragOver && !importOpen && (
          <div className="pointer-events-none absolute inset-3 z-50 flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-primary bg-workspace/95 text-center">
            <FileUp size={24} className="text-primary" />
            <p className="text-sm font-semibold text-foreground">{ti("drop_overlay")}</p>
            <p className="text-xs text-muted-foreground">{ti("drop_formats")}</p>
          </div>
        )}
      </div>
    </div>
    </FocusMode.Provider>
    </SidebarProvider>
  );
}

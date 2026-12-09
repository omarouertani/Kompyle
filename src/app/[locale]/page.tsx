"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import type { CVData, CVLang, CoverLetterData } from "@/types/cv";
import { usePathname, useRouter } from "@/i18n/routing";
import { detectCVLanguage, isCVLang, otherLang } from "@/lib/cv-i18n";
import { requestCVTranslation, setPendingToast, takePendingToast } from "@/lib/cv-import/translate-client";
import { useTranslations, useLocale } from "next-intl";
import Header, { type DocumentView } from "@/components/Header";
import {
  CloudOff,
  FileText,
  Mail,
  RotateCcw,
  ShieldCheck,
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
import { rememberActiveProfile, useProfileManager } from "@/hooks/use-profile-manager";
import { useAIProviderConfig } from "@/hooks/use-ai-provider-config";
import { useApiKeys } from "@/hooks/use-api-keys";
import { identityOf, useAISubmission, type AIReply } from "@/hooks/use-ai-submission";
import { toast } from "sonner";
import { CVImportView, type ImportTarget } from "@/components/cv/import/CVImportView";
import { OnboardingTour, requestTour } from "@/components/OnboardingTour";
import { SettingsView, type SettingsProfile, type SettingsSection } from "@/components/settings/SettingsDialog";
import { takeLaunchIntent } from "@/lib/launch-intent";
import { OPEN_EXPORT_EVENT, useShortcuts } from "@/lib/shortcuts";
import { getDesktop } from "@/lib/desktop";
import { DesktopUpdateBanner } from "@/components/DesktopUpdateBanner";
import { desktopUpdates } from "@/hooks/use-desktop-update";
import { applyImportedCV, isSampleCV } from "@/lib/cv-import/apply";
import type { ImportedCV } from "@/lib/cv-import/schema";
import { markUndoableChange } from "@/lib/undoable-change";
import { DEFAULT_TEMPLATE, isCollectionTemplate } from "@/lib/cv-templates";
import { mockCV } from "@/lib/mock-cv";
import { cvForAiPrompt } from "@/lib/cv-payload";
import { useErrorText } from "@/hooks/use-error-text";
import { ErrorDetails } from "@/components/ui/error-details";
import type { ApiError } from "@/lib/api-error";
import { v4 as uuidv4 } from "uuid";
import { useApplications } from "@/hooks/use-applications";
import { ApplicationsView, type NewApplicationDraft } from "@/components/applications/ApplicationsView";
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

  const [activeRightTab, setActiveRightTab] = useState<RightTab>("cv");
  const applications = useApplications();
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
  const [assistantOpen, setAssistantOpenState] = useState(false);
  const assistantButtonRef = useRef<HTMLButtonElement>(null);
  const dockRef = useRef<HTMLElement>(null);
  /** Element focused before Import/Settings opened: focus returns there. */
  const returnFocusRef = useRef<HTMLElement | null>(null);
  /** Settings window (title-bar gear, Ctrl+,) and the section it shows. */
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>("general");
  /** Import view, and a file dropped on the window. */
  const [importOpen, setImportOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [fileDragOver, setFileDragOver] = useState(false);
  const dragDepth = useRef(0);

  const profile = useProfileManager(locale, t);
  const initialCoverLetter = useInitialCoverLetter();
  const router = useRouter();
  const pathname = usePathname();

  // Le fil appartient à UN profil : on le vide quand on change de profil (pas de
  // version : une adaptation crée une version et la conversation continue).
  // Remis à zéro pendant le rendu quand la clé change, plutôt que dans un effet.
  const [threadOwner, setThreadOwner] = useState(profile.selectedProfile);
  if (threadOwner !== profile.selectedProfile) {
    setThreadOwner(profile.selectedProfile);
    setThread([]);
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

  /** Opens/closes the Assistant. Focus moves into the dock on open and back to
   *  its toggle on close. `persist` = false for temporary openings (tour). */
  const setAssistantOpen = useCallback((open: boolean, persist = true) => {
    setAssistantOpenState(open);
    if (persist) writeAssistantPref(open);
    requestAnimationFrame(() => {
      if (open) dockRef.current?.querySelector<HTMLTextAreaElement>("textarea")?.focus();
      else assistantButtonRef.current?.focus();
    });
  }, []);
  const toggleAssistant = () => setAssistantOpen(!assistantOpen);

  /** Shows a document view; closes Import/Settings if one covers the document. */
  const goToRightTab = (tab: RightTab) => {
    setActiveRightTab(tab);
    if (tab === "applications" && assistantOpen) setAssistantOpen(false, false);
    if (importOpen) closeImport();
    if (settingsOpen) closeSettings();
  };

  /** CV profiles (one entry per profile, whatever its languages and versions). */
  const profileList: SettingsProfile[] = [...new Map(profile.profiles.map((p) => [p.slug, p])).values()].map((p) => ({
    id: p.id,
    slug: p.slug,
    name: p.name,
  }));

  const rememberFocus = () => {
    if (!importOpen && !settingsOpen) returnFocusRef.current = document.activeElement as HTMLElement | null;
  };
  const restoreFocus = () => {
    const el = returnFocusRef.current;
    returnFocusRef.current = null;
    requestAnimationFrame(() => {
      if (el && el.isConnected) el.focus();
    });
  };

  const openSettings = (section: SettingsSection = settingsSection) => {
    rememberFocus();
    setSettingsSection(section);
    setSettingsOpen(true);
  };
  /** Back from Settings: to Import if it is open underneath, else to the document. */
  const closeSettings = () => {
    setSettingsOpen(false);
    if (!importOpen) restoreFocus();
    else requestAnimationFrame(() => document.getElementById("import-title")?.focus());
  };

  const createProfileFromSettings = async (name: string) => {
    const created = await profile.createProfile(name);
    if ("error" in created) {
      // Nothing was created and the open CV is unchanged.
      toast.error(tp("create_error"), { description: describeError(created.error).message });
      return;
    }
    // Le CV se remplit directement sur le canvas de l'aperçu.
    setActiveRightTab("cv");
  };

  /** The tour shows the document view (the Assistant is left as it is), then
   *  gives the user back the tab they were on. */
  const prepareTour = () => {
    const previousTab = activeRightTab;
    if (importOpen) closeImport();
    if (settingsOpen) setSettingsOpen(false);
    setActiveRightTab("cv");
    return () => {
      if (previousTab !== "cv") setActiveRightTab(previousTab);
    };
  };

  const openImport = (file: File | null = null) => {
    rememberFocus();
    setImportFile(file);
    setImportOpen(true);
  };
  const closeImport = () => {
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
      id: "library-refresh",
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
  const switchAppLanguage = (lang: CVLang, message: string, description?: string) => {
    setPendingToast(message, description);
    router.replace(pathname, { locale: lang });
  };

  /** Language button: pending edits are saved first (the profile is reloaded in the other language). */
  const switchLanguageSafely = async (lang: string) => {
    if (profile.hasUnsavedChanges && !(await profile.flushPending())) {
      toast.error(tErrors("language_blocked"), {
        id: "language-blocked",
        description: profile.saveError ? describeError(profile.saveError).message : undefined,
        action: { label: tp("retry_save"), onClick: profile.handleSave },
      });
      return;
    }
    router.replace(pathname, { locale: lang });
  };

  // Toast laissé par une bascule de langue (import d'un CV dans l'autre langue).
  useEffect(() => {
    const pending = takePendingToast();
    if (pending) toast.success(pending.message, { description: pending.description });
  }, []);

  /** Applique un CV importé. Sa langue est détectée ; la version dans l'autre
   *  langue est générée par l'IA, et les DEUX versions sont enregistrées dans le
   *  profil (une ligne par langue) : sélectionner FR/EN dans l'app affiche la
   *  bonne. Si le CV n'est pas dans la langue de l'app, l'app bascule dans sa
   *  langue. Mode « replace » : remplace TOUT le contenu du CV courant (annulable
   *  par Ctrl+Z / le toast quand la langue ne change pas) ; « new » : nouveau profil. */
  const handleImportApply = async (imported: ImportedCV, target: ImportTarget, pageCount?: number): Promise<true | string> => {
    const uiLang: CVLang = isCVLang(locale) ? locale : "fr";
    const lang: CVLang = isCVLang(imported.language) ? imported.language : detectCVLanguage(imported);
    const other = otherLang(lang);
    const otherName = ti(`lang_${other}`);
    const template = profile.selectedTemplate;
    const aiDeps = { provider: aiConfig.provider, model: aiConfig.model, apiKey: apiKeys.keys[aiConfig.provider] };

    // Optional step: the version in the other language. Its failure never blocks the import.
    // Without an AI key (import without AI) it is skipped and only explained.
    const canTranslate = !!aiDeps.apiKey?.trim();
    const loadingId = canTranslate ? toast.loading(ti("toast_translating", { lang: otherName })) : undefined;
    const translation = await requestCVTranslation({ ...imported, language: lang }, other, aiDeps);
    if (loadingId !== undefined) toast.dismiss(loadingId);
    const translationMissing = ti(canTranslate ? "toast_translate_failed" : "toast_translate_needs_key", { lang: otherName });
    const translated = translation.ok ? translation.cv : null;

    /** Targeted recovery: generates and writes ONLY the missing language. */
    const retryTranslation = async (slug: string, base: CVData) => {
      const id = toast.loading(ti("toast_translating", { lang: otherName }));
      const again = await requestCVTranslation({ ...imported, language: lang }, other, aiDeps);
      toast.dismiss(id);
      if (!again.ok) return offerTranslationRetry(slug, base, again.error);
      const res = await profile.saveLocaleVersions(slug, { [other]: { ...applyImportedCV(base, again.cv, pageCount), language: other } }, template);
      if (res.ok) toast.success(ti("toast_translate_done", { lang: otherName }));
      else toast.error(ti("toast_translate_save_failed", { lang: otherName }), { description: res.error ? describeError(res.error).message : undefined });
    };
    const offerTranslationRetry = (slug: string, base: CVData, error: ApiError) => {
      if (!canTranslate) {
        toast.info(translationMissing, { id: "import-translation" });
        return;
      }
      toast.warning(ti("toast_translate_failed", { lang: otherName }), {
        id: "import-translation",
        description: describeError(error).message,
        duration: 20_000,
        action: { label: ti("translate_retry", { lang: otherName }), onClick: () => void retryTranslation(slug, base) },
      });
    };

    const sources: Partial<Record<CVLang, ImportedCV>> = { [lang]: imported, ...(translated ? { [other]: translated } : {}) };
    const build = (base: CVData): Partial<Record<CVLang, CVData>> => {
      const out: Partial<Record<CVLang, CVData>> = {};
      for (const [l, cv] of Object.entries(sources) as [CVLang, ImportedCV][]) {
        out[l] = { ...applyImportedCV(base, cv, pageCount), language: l };
      }
      return out;
    };
    const switchedHint = lang !== uiLang ? ti("toast_lang_switched", { lang: ti(`lang_${lang}`) }) : undefined;

    // Nouveau profil (ou aucun profil enregistré à remplacer) : une ligne par langue.
    if (target.mode === "new" || !profile.selectedProfile) {
      const name = target.mode === "new" ? target.profileName : stripHtml(imported.personalInfo.name).trim() || ti("default_profile_name");
      const newTemplate = isCollectionTemplate(template) ? template : DEFAULT_TEMPLATE;
      const sample = mockCV(newTemplate, lang);
      const base: CVData = {
        ...sample,
        layout: sample.layout && { ...sample.layout, theme: newTemplate === template ? profile.currentCV.layout?.theme ?? sample.layout.theme : sample.layout.theme },
      };
      const created = await profile.createProfile(name, newTemplate, build(base));
      if ("error" in created) {
        // Nothing was created (all languages or none): the review stays open with
        // the chosen destination; the current CV is never replaced instead.
        return `${ti("apply_new_error")} ${describeError(created.error).message}`;
      }
      setActiveRightTab("cv");
      const message = ti("toast_new_success", { name });
      if (lang !== uiLang) {
        switchAppLanguage(lang, message, translation.ok ? switchedHint : translationMissing);
      } else {
        toast.success(message);
        if (!translation.ok) offerTranslationRetry(created.slug, base, translation.error);
      }
      return true;
    }

    const slug = profile.selectedProfile;
    const versions = build(profile.currentCV);

    if (lang !== uiLang) {
      // L'app bascule dans la langue du CV : les versions sont enregistrées AVANT
      // la bascule (la page est rechargée dans l'autre langue). Pending edits of
      // the open CV are saved first, so no older save lands after these writes.
      if (!(await profile.flushPending())) return `${ti("apply_replace_error")} ${tErrors("save_pending_first")}`;
      const res = await profile.saveLocaleVersions(slug, versions, template);
      if (!res.done.includes(lang)) {
        // The CV's own language could not be written: nothing to switch to.
        return `${ti("apply_replace_error")} ${res.error ? describeError(res.error).message : ""}`.trim();
      }
      rememberActiveProfile(slug);
      // The original language is saved; a missing translation is said, not hidden.
      const hint = res.ok && translation.ok ? switchedHint : translationMissing;
      switchAppLanguage(lang, ti("toast_applied"), hint);
      return true;
    }

    // Même langue que l'app : la version traduite est enregistrée en arrière-plan.
    if (versions[other]) {
      void profile.saveLocaleVersions(slug, { [other]: versions[other] }, template).then((res) => {
        if (!res.ok) {
          toast.warning(ti("toast_translate_save_failed", { lang: otherName }), {
            id: "import-translation",
            description: res.error ? describeError(res.error).message : undefined,
            duration: 20_000,
            action: {
              label: ti("translate_save_retry"),
              onClick: () =>
                void profile.saveLocaleVersions(slug, { [other]: versions[other]! }, template).then((r) => {
                  if (r.ok) toast.success(ti("toast_translate_done", { lang: otherName }));
                  else toast.error(ti("toast_translate_save_failed", { lang: otherName }));
                }),
            },
          });
        }
      });
    } else if (!translation.ok) {
      offerTranslationRetry(slug, profile.currentCV, translation.error);
    }
    const previousCV = profile.currentCV;
    const previousLetter = profile.coverLetterData;
    profile.setCurrentCV(markUndoableChange(versions[lang] ?? { ...applyImportedCV(previousCV, imported, pageCount), language: lang }));
    // La lettre reprend le modèle vierge : elle utilise le nom et le contact importés.
    profile.setCoverLetterData(null);
    setActiveRightTab("cv");
    toast.success(ti("toast_applied"), {
      description: ti("toast_applied_hint"),
      duration: 10_000,
      action: {
        label: ti("undo"),
        onClick: () => {
          profile.setCurrentCV(previousCV);
          profile.setCoverLetterData(previousLetter);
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
      const file = e.dataTransfer.files?.[0];
      if (file) openImport(file);
    },
  };
  // Keyboard shortcuts (list and keys: src/lib/shortcuts.ts, shown in Settings).
  useShortcuts({
    // Always: the focused field may hold keystrokes not committed yet, and a
    // save in flight is queued behind (never skipped, never overtaken).
    save: () => profile.handleSave(),
    import: () => openImport(),
    export: () => {
      if (activeRightTab !== "cv" && activeRightTab !== "letter") setActiveRightTab("cv");
      // The export menu of the visible document opens itself (DownloadMenu).
      window.setTimeout(() => window.dispatchEvent(new Event(OPEN_EXPORT_EVENT)), 0);
    },
    settings: () => openSettings(),
    togglePanel: () => setAssistantOpen(!assistantOpen),
    tour: requestTour,
  });

  const aiConfig = useAIProviderConfig();
  const apiKeys = useApiKeys();
  const atsChecked = useATSCheckedVersions();

  // ID de la version de CV affichée (CV principal ou adaptation sélectionnée).
  const currentCvVersionId = profile.currentProfileId ?? profile.mainProfileId ?? null;
  const applicationDocumentId = profile.currentProfileId;
  const workingApplication = applications.items.find((item) => item.id === workingApplicationId);
  const selectedApplication = applications.items.find((item) => item.id === selectedApplicationId);
  const linkedId = selectedApplication?.documentId;
  const linkedData = linkedId && selectedApplication?.audit && activeRightTab === "applications" ? profile.linkedDocumentData(linkedId) : null;
  const documentRevisions = linkedId && linkedData ? { [linkedId]: applicationCvRevision(linkedData) } : {};

  const openApplicationDocument = (item: Application, target: "cv" | "letter" | "ats", run?: boolean) => {
    const slug = item.documentId ? profile.openLinkedDocument(item.documentId) : profile.selectedProfile;
    if (slug === false) {
      toast.error(ta("document_missing"));
      return;
    }
    setWorkingApplicationId(item.id);
    setJobByProfile((old) => ({ ...old, [slug]: item.posting }));
    setPostingKey((n) => n + 1);
    goToRightTab(target);
    if (run) setAtsRunKey((n) => n + 1);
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

  const retrySnapshotRef = useRef<(s: AIRequestSnapshot) => void>(() => {});
  const { run: runAI, cancel: aiCancel, conflict, dismissConflict } = useAISubmission({
    apiKey: apiKeys.keys[aiConfig.provider],
    locale,
    selectedProfile: profile.selectedProfile,
    currentProfileId: profile.currentProfileId,
    currentCV: profile.currentCV,
    coverLetterData: profile.coverLetterData,
    selectedTemplate: profile.selectedTemplate,
    applyAdaptation: profile.applyAdaptation,
    flushPending: profile.flushPending,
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
    if (importOpen) closeImport();
    if (settingsOpen) setSettingsOpen(false);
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
      document={activeRightTab === "applications" ? "cv" : activeRightTab}
      cv={profile.currentCV}
      letter={profile.coverLetterData}
      profile={profile.selectedProfile}
      versionId={currentCvVersionId}
      identity={aiIdentity}
      versionLabel={cvDisplayName}
      jobDescription={jobDescription}
      onJobDescriptionChange={setJobDescription}
      provider={aiConfig.provider}
      model={aiConfig.model}
      onModelChange={aiConfig.selectModel}
      keyMissing={!apiKeys.keys[aiConfig.provider]}
      onOpenKeys={() => openSettings("ai")}
      busy={isLoading}
      thread={thread}
      onClearThread={() => setThread([])}
      onSubmit={submitSnapshot}
      onCancel={aiCancel}
      onOpenImport={() => openImport()}
      replyActions={replyActions}
      onSecondary={startFromElsewhere}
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
      className={opState ? "min-h-9 border-b border-divider bg-panel px-3 py-1" : "h-0 overflow-hidden"}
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

  const layerOpen = importOpen || settingsOpen;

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
  const dockVisible = assistantOpen && !layerOpen && activeRightTab !== "applications";

  return (
    // A file dropped anywhere on the window opens the import (desktop-first).
    <div className="relative flex h-dvh flex-col overflow-hidden bg-chrome font-sans text-foreground" {...fileDropHandlers}>
      <Header
        profiles={profileList}
        selectedSlug={profile.selectedProfile}
        profilesLoading={profile.initialLoading}
        onSelectProfile={profile.handleProfileChange}
        onManageProfiles={() => openSettings("profiles")}
        onImport={() => openImport()}
        onOpenSettings={() => (settingsOpen ? closeSettings() : openSettings())}
        saveStatus={profile.saveStatus}
        hasUnsavedChanges={profile.hasUnsavedChanges}
        onSave={profile.handleSave}
        saveErrorText={
          profile.saveError
            ? `${profile.saveOtherFailed ? `${tErrors("save_other_failed")} ` : ""}${describeError(profile.saveError).message}`
            : null
        }
        onSwitchLanguage={(next) => void switchLanguageSafely(next)}
        view={activeRightTab}
        onViewChange={goToRightTab}
        viewCovered={layerOpen}
        assistantOpen={dockVisible}
        onToggleAssistant={() => {
          if (layerOpen) {
            if (importOpen) closeImport();
            if (settingsOpen) setSettingsOpen(false);
            setAssistantOpen(true);
          } else if (activeRightTab === "applications") {
            goToRightTab("cv");
            setAssistantOpen(true);
          } else toggleAssistant();
        }}
        assistantButtonRef={assistantButtonRef}
        onOpenUpdates={() => openSettings("updates")}
      />

      {/* Desktop update notice: its own row under the title bar, never over the document */}
      <DesktopUpdateBanner onOpenUpdates={() => openSettings("updates")} onInstall={installUpdate} />

      {/* Guided tour: first launch, then the title bar's help button */}
      <OnboardingTour ready={!profile.initialLoading} prepare={prepareTour} />

      <div className="@container/workspace relative isolate flex min-h-0 min-w-0 flex-1">
        {/* The document: inert while Import or Settings covers it (its scroll,
            selection and inputs are kept: nothing is unmounted). */}
        <main className={`relative flex min-w-0 flex-1 flex-col bg-workspace ${dockVisible ? "@max-6xl/workspace:invisible" : ""}`} inert={layerOpen || undefined}>
          {activeRightTab !== "applications" && libraryBlocked && profile.libraryError && <LibraryLoadError error={profile.libraryError} onRetry={profile.retryLibrary} />}
          {!libraryBlocked && activeRightTab === "cv" && profile.initialLoading && <LoadingSpinner type="cv" />}
          {!libraryBlocked && activeRightTab === "cv" && !profile.initialLoading && (
            <div className="flex min-h-0 flex-1 flex-col">
              <CVPreview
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
                onImportSample={isSampleCV(profile.currentCV) ? () => openImport() : undefined}
                statusSlot={operationStatus}
                revisions={{ savedDocumentId: profile.savedDocumentId, onRestore: profile.restoreRevision }}
              />
            </div>
          )}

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

          <div className={activeRightTab === "ats" && !libraryBlocked ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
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
              onSaveApplication={saveApplicationFromAts}
              onApplicationAudit={recordApplicationAudit}
              onChecked={atsChecked.markChecked}
              onApplyRefinedCV={(cv) => {
                // The adaptation from the ATS replaces the current CV and shows it.
                profile.setCurrentCV(markUndoableChange(cv));
                setActiveRightTab("cv");
              }}
              onOpenKeys={() => openSettings("ai")}
            />
          </div>
          <div className={activeRightTab === "applications" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
            <ApplicationsView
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

        {/* Assistant: optional trailing dock. Hidden, never unmounted, so the
            conversation and the draft in the composer are kept. */}
        <aside
          id="assistant-dock"
          ref={dockRef}
          aria-label={tw("assistant")}
          hidden={!dockVisible}
          className="absolute inset-0 z-20 flex min-w-0 flex-col items-center overflow-clip bg-panel @6xl/workspace:static @6xl/workspace:w-80 @6xl/workspace:shrink-0 @6xl/workspace:border-l @6xl/workspace:border-divider @7xl/workspace:w-[360px]"
        >
          <div className="flex min-h-0 w-full max-w-2xl flex-1 flex-col">{renderAIPanel()}</div>
        </aside>

        {/* Import: a temporary workspace view (stays mounted under Settings so
            the draft survives a detour to add an API key). */}
        {importOpen && (
          <div className="absolute inset-0 z-40" inert={settingsOpen || undefined}>
            <CVImportView
              onClose={closeImport}
              initialFile={importFile}
              provider={aiConfig.provider}
              model={aiConfig.model}
              apiKey={apiKeys.keys[aiConfig.provider]}
              canCreateProfile={!!profile.mainProfileId}
              onOpenKeySettings={() => openSettings("ai")}
              onApply={handleImportApply}
            />
          </div>
        )}

        {settingsOpen && (
          <SettingsView
            onClose={closeSettings}
            backLabel={importOpen ? tw("back_to_import") : tw("back_to_document")}
            section={settingsSection}
            onSectionChange={setSettingsSection}
            profiles={profileList}
            selectedSlug={profile.selectedProfile}
            onSelectProfile={profile.handleProfileChange}
            onCreateProfile={createProfileFromSettings}
            onRenameProfile={profile.renameProfile}
            onDeleteProfile={profile.deleteProfile}
            onImport={() => {
              setSettingsOpen(false);
              openImport();
            }}
            onReplayTour={() => {
              setSettingsOpen(false);
              requestTour();
            }}
            onInstallUpdate={installUpdate}
          />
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
  );
}

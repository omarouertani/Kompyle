"use client";

import React, { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import type { CVData, CVLang, CoverLetterData } from "@/types/cv";
import { usePathname, useRouter } from "@/i18n/routing";
import { detectCVLanguage, isCVLang, otherLang } from "@/lib/cv-i18n";
import { requestCVTranslation, setPendingToast, takePendingToast } from "@/lib/cv-import/translate-client";
import { useTranslations, useLocale } from "next-intl";
import Header from "@/components/Header";
import {
  BotMessageSquare,
  FilePenLine,
  WandSparkles,
  FileText,
  Mail,
  Wand2,
  ListChecks,
  Minimize2,
  Target,
  RotateCcw,
  PanelLeftClose,
  PanelLeftOpen,
  Save,
  Check,
  CloudOff,
  Plus,
  X,
  ShieldCheck,
  FileUp,
} from "@/components/icons";
import { ATSChecker } from "@/components/cv/ats/ATSChecker";
import { useATSCheckedVersions } from "@/hooks/use-ats-checked-versions";

import { cn } from "@/lib/utils";
import { Spinner } from "@/components/ui/motion";
import { Skeleton } from "@/components/ui/skeleton";
import { stripHtml } from "@/utils/strip-html";
import { Button } from "@/components/ui/button";
import { PromptInput, PromptInputTextarea, PromptInputToolbar, PromptInputAction } from "@/components/ui/prompt-input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Conversation, ConversationEmptyState } from "@/components/ai-elements/conversation";
import { Message, MessageAction, MessageActions, MessageContent } from "@/components/ai-elements/message";
import { Suggestion, Suggestions } from "@/components/ai-elements/suggestion";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { SidebarProvider, Sidebar, SidebarHeader, SidebarContent, SidebarRail, SidebarInset } from "@/components/ui/sidebar";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { rememberActiveProfile, useProfileManager } from "@/hooks/use-profile-manager";
import { useAIProviderConfig } from "@/hooks/use-ai-provider-config";
import { ModelSelect } from "@/components/ai/ModelSelect";
import { ProfileActionsMenu } from "@/components/ProfileActionsMenu";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { PRIMARY_OUTLINE } from "@/lib/ui-styles";
import { useApiKeys } from "@/hooks/use-api-keys";
import { useAISubmission } from "@/hooks/use-ai-submission";
import { toast } from "sonner";
import { CVImportDialog, type ImportTarget } from "@/components/cv/import/CVImportDialog";
import { OnboardingTour } from "@/components/OnboardingTour";
import { applyImportedCV, isSampleCV } from "@/lib/cv-import/apply";
import type { ImportedCV } from "@/lib/cv-import/schema";
import { markUndoableChange } from "@/lib/undoable-change";
import { DEFAULT_TEMPLATE, isCollectionTemplate } from "@/lib/cv-templates";
import { mockCV } from "@/lib/mock-cv";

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
    <div className="flex flex-col items-center justify-center h-full text-muted-foreground gap-3">
      <div className="size-10 rounded-full border-2 border-border flex items-center justify-center">
        <Spinner size={20} className="text-primary" />
      </div>
      <p className="text-sm font-medium">{t(type)}</p>
    </div>
  );
}

/** Un tour du fil IA du panneau de gauche. */
type ChatItem = {
  id: number;
  role: "user" | "assistant";
  text: string;
  /** Sur quoi porte la demande : CV ou lettre (actions proposées en réponse). */
  target?: "cv" | "letter";
  /** Libellé au-dessus d'une demande (ex. « Offre d'emploi »). */
  label?: string;
  status?: "pending" | "success" | "error";
  details?: string | string[] | null;
};
type RightTab = "cv" | "letter" | "ats";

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
  const tAdapt = useTranslations("AIAdapt");
  const te = useTranslations("AIErrors");
  const tc = useTranslations("AIChat");
  const ti = useTranslations("CVImport");
  const locale = useLocale();

  const [activeRightTab, setActiveRightTab] = useState<RightTab>("cv");
  /** Compteur incrémenté pour redéclencher l'ouverture du dialog ATS. */
  const [atsTriggerKey, setAtsTriggerKey] = useState(0);
  const [jobDescription, setJobDescription] = useState("");
  const [refineInstruction, setRefineInstruction] = useState("");
  /** Mode du composeur unifié : "new" = adapter l'offre dans une NOUVELLE version
   *  depuis le CV sélectionné · "continue" = modifier le CV sélectionné EN PLACE. */
  const [composerMode, setComposerMode] = useState<"new" | "continue">("new");
  /** Fil de la conversation avec l'IA (demandes et réponses). */
  const [thread, setThread] = useState<ChatItem[]>([]);
  const nextChatId = useRef(0);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [isCreatingProfile, setIsCreatingProfile] = useState(false);
  const [newProfileName, setNewProfileName] = useState("");
  const [isRenamingProfile, setIsRenamingProfile] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [profileActionError, setProfileActionError] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  /** Import d'un CV existant : dialog + fichier éventuellement déposé sur l'éditeur. */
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

  /** Ajoute une demande (utilisateur) et la réponse en attente (assistant). */
  const pushRequest = (text: string, target: "cv" | "letter", pendingText: string, label?: string) => {
    const id = nextChatId.current;
    nextChatId.current += 2;
    setThread((prev) => [
      ...prev.filter((m) => m.status !== "pending"),
      { id, role: "user", text, target, label },
      { id: id + 1, role: "assistant", text: pendingText, target, status: "pending" },
    ]);
  };

  // La fin d'une action IA (succès / erreur) complète la réponse en attente. Une
  // fin sans demande en attente (adaptation reprise après changement de langue)
  // ajoute simplement la réponse. Ajusté pendant le rendu (pas d'effet).
  const [seenStatus, setSeenStatus] = useState(profile.status);
  if (seenStatus !== profile.status) {
    setSeenStatus(profile.status);
    if (profile.status === "idle") {
      // Annulation : la réponse en attente disparaît.
      setThread((prev) => prev.filter((m) => m.status !== "pending"));
    } else if (profile.status === "success" || profile.status === "error") {
      const status = profile.status;
      // Après un résultat de l'IA, la suite naturelle est de le retoucher.
      if (status === "success") setComposerMode("continue");
      const done = { text: profile.statusMessage, status, details: status === "error" ? profile.statusDetails : null };
      setThread((prev) => {
        const i = prev.findIndex((m) => m.status === "pending");
        if (i >= 0) return prev.map((m, j) => (j === i ? { ...m, ...done } : m));
        return [...prev, { id: Date.now(), role: "assistant", target: "cv", ...done }];
      });
    }
  }

  /** Change d'onglet de droite ; en arrivant sur l'ATS, referme le sidebar s'il
   *  est ouvert (l'utilisateur reste libre de le rouvrir — on ne le bloque pas). */
  const goToRightTab = (tab: RightTab) => {
    setActiveRightTab(tab);
    if (tab === "ats") setIsSidebarOpen(false);
  };

  /** Profil principal actuellement actif (ligne DB), pour renommer/supprimer. */
  const activeMainProfile = profile.profiles.find((p) => p.id === profile.mainProfileId);

  const submitNewProfile = async () => {
    const name = newProfileName.trim();
    if (!name) return;
    setIsCreatingProfile(false);
    setNewProfileName("");
    await profile.createProfile(name);
    // Le CV se remplit directement sur le canvas de l'aperçu.
    setActiveRightTab("cv");
  };

  const submitRename = async () => {
    if (!activeMainProfile) return;
    const ok = await profile.renameProfile(activeMainProfile.id, renameValue);
    setIsRenamingProfile(false);
    setRenameValue("");
    if (!ok) setProfileActionError(tp("rename_error"));
  };

  const handleDeleteProfile = () => {
    if (!activeMainProfile) return;
    setProfileActionError(null);
    setConfirmDeleteOpen(true);
  };

  const confirmDeleteProfile = async () => {
    setConfirmDeleteOpen(false);
    if (!activeMainProfile) return;
    const ok = await profile.deleteProfile(activeMainProfile.id);
    if (!ok) setProfileActionError(tp("delete_error"));
  };

  /** Visite guidée : onglet CV affiché et panneau IA ouvert (cibles visibles). */
  const prepareTour = () => {
    setActiveRightTab("cv");
    setIsSidebarOpen(true);
  };

  const openImport = (file: File | null = null) => {
    setImportFile(file);
    setImportOpen(true);
  };

  /** Bascule l'interface dans la langue `lang` (le profil actif est rechargé
   *  dans cette langue). Le toast éventuel est réaffiché après la bascule. */
  const switchAppLanguage = (lang: CVLang, message: string, description?: string) => {
    setPendingToast(message, description);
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
  const handleImportApply = async (imported: ImportedCV, target: ImportTarget, pageCount?: number): Promise<boolean> => {
    const uiLang: CVLang = isCVLang(locale) ? locale : "fr";
    const lang: CVLang = isCVLang(imported.language) ? imported.language : detectCVLanguage(imported);
    const other = otherLang(lang);
    const template = profile.selectedTemplate;

    const loadingId = toast.loading(ti("toast_translating", { lang: ti(`lang_${other}`) }));
    const translated = await requestCVTranslation({ ...imported, language: lang }, other, {
      provider: aiConfig.provider,
      model: aiConfig.model,
      apiKey: apiKeys.keys[aiConfig.provider],
    });
    toast.dismiss(loadingId);
    if (!translated) toast.warning(ti("toast_translate_failed", { lang: ti(`lang_${other}`) }));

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
      const slug = await profile.createProfile(name, newTemplate, build(base));
      if (!slug) {
        toast.error(ti("toast_new_error"));
        return false;
      }
      setActiveRightTab("cv");
      const message = ti("toast_new_success", { name });
      if (lang !== uiLang) switchAppLanguage(lang, message, switchedHint);
      else toast.success(message);
      return true;
    }

    const slug = profile.selectedProfile;
    const versions = build(profile.currentCV);

    if (lang !== uiLang) {
      // L'app bascule dans la langue du CV : les deux versions sont enregistrées
      // AVANT la bascule (la page est rechargée dans l'autre langue).
      const saved = await Promise.all(
        (Object.entries(versions) as [CVLang, CVData][]).map(([l, cv]) => profile.saveLocaleVersion(slug, l, cv, template))
      );
      if (saved.some((ok) => !ok)) {
        toast.error(ti("toast_new_error"));
        return false;
      }
      if (versions[uiLang]) profile.setCurrentCV(versions[uiLang]);
      rememberActiveProfile(slug);
      switchAppLanguage(lang, ti("toast_applied"), switchedHint);
      return true;
    }

    // Même langue que l'app : la version traduite est enregistrée en arrière-plan.
    if (versions[other]) {
      profile.saveLocaleVersion(slug, other, versions[other], template).then((ok) => {
        if (!ok) toast.warning(ti("toast_translate_failed", { lang: ti(`lang_${other}`) }));
      });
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
    onDrop: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth.current = 0;
      setFileDragOver(false);
      const file = e.dataTransfer.files?.[0];
      if (file) openImport(file);
    },
  };
  const aiConfig = useAIProviderConfig();
  const apiKeys = useApiKeys();
  const atsChecked = useATSCheckedVersions();

  // ID de la version de CV affichée (CV principal ou adaptation sélectionnée).
  const currentCvVersionId = profile.currentProfileId ?? profile.mainProfileId ?? null;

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

  const { handleAdaptCV, handleGenerateLetter, handleRefineCV, handleRefineLetter, cancel: aiCancel } = useAISubmission({
    jobDescription,
    provider: aiConfig.provider,
    model: aiConfig.model,
    apiKey: apiKeys.keys[aiConfig.provider],
    currentCV: profile.currentCV,
    coverLetterData: profile.coverLetterData,
    locale,
    selectedProfile: profile.selectedProfile,
    currentProfileId: profile.currentProfileId,
    selectedTemplate: profile.selectedTemplate,
    applyAdaptation: profile.applyAdaptation,
    setCurrentCV: profile.setCurrentCV,
    setCoverLetterData: profile.setCoverLetterData,
    setActiveRightTab,
    setStatus: profile.setStatus,
    setStatusMessage: profile.setStatusMessage,
    setStatusDetails: profile.setStatusDetails,
    setLoadingType: profile.setLoadingType,
    t,
    tAdapt,
  });

  const submitRefine = async (target: "cv" | "letter") => {
    const instruction = refineInstruction.trim();
    if (!instruction) return;
    pushRequest(instruction, target, target === "cv" ? t("status_loading_refine_cv") : t("status_loading_refine_letter"));
    setRefineInstruction("");
    const ok = target === "cv" ? await handleRefineCV(instruction) : await handleRefineLetter(instruction);
    // En cas d'échec, on rend la consigne pour pouvoir la renvoyer.
    if (!ok) setRefineInstruction((cur) => cur || instruction);
  };

  /** Envoi depuis l'offre : adapter le CV, ou rédiger la lettre. */
  const submitFromOffer = (target: "cv" | "letter") => {
    const offer = jobDescription.trim();
    if (!offer) return;
    pushRequest(
      offer,
      target,
      target === "cv" ? t("status_loading_cv") : t("status_loading_letter"),
      target === "cv" ? tc("request_adapt") : tc("request_letter")
    );
    if (target === "cv") handleAdaptCV();
    else handleGenerateLetter();
  };

  // Mode du composeur. « continue » (modifier en place) n'est proposé qu'une fois
  // qu'un document existe ; sinon on reste sur « new » (adapter depuis l'offre).
  const canContinue = profile.isAdapted || !!profile.coverLetterData;
  const mode: "new" | "continue" = canContinue ? composerMode : "new";
  const isLoading = profile.status === "loading";


  const refineSuggestions = [
    { key: "s_keywords", icon: <Target size={12} /> },
    { key: "s_summary", icon: <Wand2 size={12} /> },
    { key: "s_quantify", icon: <ListChecks size={12} /> },
    { key: "s_shorten", icon: <Minimize2 size={12} /> },
  ] as const;

  /** Actions proposées sous une réponse réussie de l'assistant. */
  const replyActions = (item: ChatItem) =>
    item.target === "letter" ? (
      <MessageActions>
        <MessageAction icon={<Mail size={12} />} onClick={() => goToRightTab("letter")}>{tc("action_view_letter")}</MessageAction>
      </MessageActions>
    ) : (
      <MessageActions>
        <MessageAction icon={<FileText size={12} />} onClick={() => goToRightTab("cv")}>{tc("action_view_cv")}</MessageAction>
        <MessageAction
          icon={<ShieldCheck size={12} />}
          onClick={() => {
            goToRightTab("ats");
            setAtsTriggerKey((k) => k + 1);
          }}
        >
          {tc("action_check_ats")}
        </MessageAction>
        {jobDescription.trim() && (
          <MessageAction icon={<Mail size={12} />} disabled={isLoading} onClick={() => submitFromOffer("letter")}>
            {tc("action_write_letter")}
          </MessageAction>
        )}
      </MessageActions>
    );

  const renderAIPanel = () => {
    const composerValue = mode === "new" ? jobDescription : refineInstruction;
    const onComposerChange = mode === "new" ? setJobDescription : setRefineInstruction;
    const keyMissing = !apiKeys.keys[aiConfig.provider];

    return (
      <div className="flex h-full min-h-0 flex-col">
        <Conversation scrollKey={thread.map((m) => `${m.id}:${m.status}`).join(",")}>
          {thread.length === 0 ? (
            <ConversationEmptyState
              icon={<BotMessageSquare size={30} strokeWidth={1.5} />}
              title={mode === "new" ? tc("empty_title_new") : tc("empty_title_continue")}
              description={mode === "new" ? tc("empty_body_new") : tc("empty_body_continue")}
            >
              <Suggestions className="mt-1">
                {mode === "new" ? (
                  <>
                    <Suggestion icon={<FileUp size={12} />} onClick={() => openImport()}>{tc("s_import")}</Suggestion>
                    <Suggestion icon={<ShieldCheck size={12} />} onClick={() => goToRightTab("ats")}>{tc("s_ats")}</Suggestion>
                  </>
                ) : (
                  refineSuggestions.map(({ key, icon }) => (
                    <Suggestion key={key} icon={icon} disabled={isLoading} onClick={() => setRefineInstruction(tc(key))}>
                      {tc(key)}
                    </Suggestion>
                  ))
                )}
              </Suggestions>
            </ConversationEmptyState>
          ) : (
            thread.map((item) =>
              item.role === "user" ? (
                <Message key={item.id} from="user">
                  {item.label && <span className="px-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{item.label}</span>}
                  <MessageContent
                    from="user"
                    className={cn("whitespace-pre-line", item.text.length > 280 && "max-h-40 overflow-hidden [mask-image:linear-gradient(to_bottom,black_70%,transparent)]")}
                  >
                    {item.text.length > 400 ? `${item.text.slice(0, 400)}…` : item.text}
                  </MessageContent>
                </Message>
              ) : (
                <Message key={item.id} from="assistant">
                  {item.status === "pending" ? (
                    <MessageContent from="assistant">
                      <Shimmer>{item.text}</Shimmer>
                    </MessageContent>
                  ) : (
                    <>
                      <MessageContent from="assistant" tone={item.status === "error" ? "error" : "default"}>
                        <p>{item.text}</p>
                        {item.details && (
                          <ul className="mt-1.5 list-disc pl-4 text-xs opacity-80">
                            {(Array.isArray(item.details) ? item.details : [item.details]).map((d, i) => <li key={i}>{d}</li>)}
                          </ul>
                        )}
                      </MessageContent>
                      {item.status === "success" && replyActions(item)}
                    </>
                  )}
                </Message>
              )
            )
          )}
        </Conversation>

        {/* Suggestions de retouche au-dessus du composeur, une fois la conversation engagée */}
        {thread.length > 0 && mode === "continue" && !isLoading && (
          <div className="no-scrollbar flex gap-1.5 overflow-x-auto px-4 pb-2">
            {refineSuggestions.map(({ key, icon }) => (
              <Suggestion key={key} icon={icon} className="shrink-0" onClick={() => setRefineInstruction(tc(key))}>
                {tc(key)}
              </Suggestion>
            ))}
          </div>
        )}

        {/* Composeur */}
        <div data-tour="composer" className="flex flex-col gap-2 border-t border-border/60 bg-sidebar p-3">
          <SegmentedControl
            fullWidth
            value={mode}
            onChange={setComposerMode}
            aria-label={tc("mode_label")}
            options={[
              { value: "new", label: t("mode_new"), icon: <FileText size={13} /> },
              {
                value: "continue",
                label: t("mode_continue"),
                icon: <FilePenLine size={13} />,
                disabled: !canContinue,
                title: !canContinue ? t("mode_continue_hint") : undefined,
              },
            ]}
          />

          <PromptInput>
            <PromptInputTextarea
              placeholder={mode === "new" ? t("placeholder") : t("refine_placeholder")}
              value={composerValue}
              onChange={(e) => onComposerChange(e.target.value)}
              onKeyDown={(e) => {
                // Entrée envoie la retouche (Maj+Entrée = nouvelle ligne). Une offre
                // collée est souvent multi-lignes : en mode « new », bouton seulement.
                if (mode === "continue" && e.key === "Enter" && !e.shiftKey && !isLoading) {
                  e.preventDefault();
                  if (refineInstruction.trim() && profile.isAdapted) submitRefine("cv");
                }
              }}
              disabled={isLoading}
              minHeight={mode === "new" ? 120 : 64}
              maxHeight={260}
            />
            <PromptInputToolbar className="justify-between">
              <ModelSelect compact model={aiConfig.model} onModelChange={aiConfig.selectModel} disabled={isLoading} />
              <div className="flex items-center gap-1.5">
                {isLoading ? (
                  <PromptInputAction variant="outline" label={t("btn_cancel")} icon={<X className="size-4" />} onClick={aiCancel} />
                ) : mode === "new" ? (
                  <>
                    <PromptInputAction
                      variant="outline"
                      label={t("btn_letter")}
                      icon={<Mail className="size-4" />}
                      onClick={() => submitFromOffer("letter")}
                      disabled={!jobDescription.trim()}
                    />
                    <PromptInputAction
                      variant="outline"
                      className={PRIMARY_OUTLINE}
                      label={t("btn_adapt")}
                      icon={<WandSparkles className="size-4" />}
                      onClick={() => submitFromOffer("cv")}
                      disabled={!jobDescription.trim()}
                    />
                  </>
                ) : (
                  <>
                    <PromptInputAction
                      variant="outline"
                      label={t("btn_refine_letter")}
                      icon={<Mail className="size-4" />}
                      onClick={() => submitRefine("letter")}
                      disabled={!refineInstruction.trim() || !profile.coverLetterData}
                    />
                    <PromptInputAction
                      variant="outline"
                      className={PRIMARY_OUTLINE}
                      label={t("btn_refine_cv")}
                      icon={<FilePenLine className="size-4" />}
                      onClick={() => submitRefine("cv")}
                      disabled={!refineInstruction.trim() || !profile.isAdapted}
                    />
                  </>
                )}
              </div>
            </PromptInputToolbar>
          </PromptInput>

          <div className="flex items-center justify-between gap-2 px-0.5">
            {keyMissing ? (
              <span className="text-[11px] font-medium leading-tight text-warning">{te("missing_key")}</span>
            ) : (
              <span className="text-[11px] text-muted-foreground">{mode === "continue" ? tc("hint_enter") : tc("hint_offer")}</span>
            )}
            {thread.length > 0 && !isLoading && (
              <button
                type="button"
                onClick={() => setThread([])}
                className="flex shrink-0 items-center gap-1 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
              >
                <RotateCcw size={11} /> {tc("clear")}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col h-screen bg-background text-foreground font-sans overflow-hidden">
      <Header />

      {/* Confirmation de suppression de profil (thème de l'app, pas window.confirm) */}
      <ConfirmDialog
        open={confirmDeleteOpen}
        onOpenChange={setConfirmDeleteOpen}
        destructive
        title={tp("delete_title")}
        description={activeMainProfile ? tp("delete_confirm", { name: activeMainProfile.name }) : undefined}
        cancelLabel={tp("cancel")}
        confirmLabel={tp("confirm_delete")}
        onConfirm={confirmDeleteProfile}
      />

      {/* Visite guidée : 1re ouverture, puis bouton « ? » de l'en-tête */}
      <OnboardingTour ready={!profile.initialLoading} prepare={prepareTour} />

      <CVImportDialog
        open={importOpen}
        onOpenChange={(o) => { setImportOpen(o); if (!o) setImportFile(null); }}
        initialFile={importFile}
        provider={aiConfig.provider}
        model={aiConfig.model}
        apiKey={apiKeys.keys[aiConfig.provider]}
        canCreateProfile={!!profile.mainProfileId}
        onApply={handleImportApply}
      />

      {/* Feedback global : barre de progression pendant une action IA */}
      <div className="relative h-0.5 shrink-0 z-30">
        {profile.status === "loading" && (
          <div className="motion-bar-indeterminate absolute inset-x-0 top-0 h-0.5" role="progressbar" aria-label={t("status_loading_cv")} />
        )}
      </div>

      <SidebarProvider
        open={isSidebarOpen}
        onOpenChange={setIsSidebarOpen}
        style={{ "--sidebar-width": "400px" } as React.CSSProperties}
        className="flex-1 flex overflow-hidden w-full !min-h-0 !h-full"
      >
        <Sidebar side="left" variant="sidebar" className="overflow-hidden border-r border-border !top-14 !h-[calc(100svh-3.5rem)]">
          <SidebarHeader className="px-4 pt-4 pb-3 border-b border-border shrink-0 bg-sidebar flex flex-col gap-2.5">
            <div data-tour="profiles" className="flex flex-col gap-2.5 rounded-xl border border-border/70 bg-card p-3 shadow-sm">
              {/* Ligne 1 : libellé + statut de sauvegarde (intégré, plus de barre flottante) */}
              <div className="flex items-center justify-between gap-2 pl-0.5">
                <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{tp("active_label")}</span>
                <div className="flex items-center gap-1.5">
                  <div className="flex items-center gap-1 text-[11px] font-medium">
                    {profile.saveStatus === "saving" && (
                      <span className="flex items-center gap-1 text-muted-foreground">
                        <Spinner size={12} />
                        {tp("saving")}
                      </span>
                    )}
                    {profile.saveStatus === "saved" && (
                      <span className="flex items-center gap-1 text-success">
                        <Check size={12} />
                        {tp("saved")}
                      </span>
                    )}
                    {profile.saveStatus === "error" && (
                      <span className="flex items-center gap-1 text-destructive">
                        <CloudOff size={12} />
                        {tp("save_error")}
                      </span>
                    )}
                  </div>
                  <Button
                    variant={profile.hasUnsavedChanges ? "outline" : "ghost"}
                    size="xs"
                    className={cn(
                      "h-7 px-2.5 text-xs gap-1.5 rounded-lg transition-colors",
                      profile.hasUnsavedChanges ? PRIMARY_OUTLINE : "text-muted-foreground",
                    )}
                    onClick={profile.handleSave}
                    disabled={!profile.hasUnsavedChanges || profile.saveStatus === "saving"}
                  >
                    <Save size={12} />
                    {tp("save")}
                  </Button>
                </div>
              </div>

              {/* Ligne 2 : profils + créer + menu d'actions (renommer/supprimer regroupés) */}
              <div className="flex items-center gap-1.5 flex-wrap">
                {/* Pendant le chargement initial, un skeleton discret au lieu d'un
                    faux onglet "Omar" codé en dur (qui ne correspondait à aucun
                    profil réel). Une fois chargé : les profils réels de la base. */}
                {profile.initialLoading && profile.profiles.length === 0 ? (
                  <Skeleton className="h-7 w-20 rounded-lg" aria-hidden />
                ) : (
                  [...new Map(profile.profiles.map((p) => [p.slug, p])).values()].map((p) => (
                    <Button
                      key={p.slug}
                      variant="ghost"
                      size="xs"
                      aria-pressed={profile.selectedProfile === p.slug}
                      className={cn(
                        "h-7 px-3 text-xs font-semibold rounded-lg transition-colors",
                        profile.selectedProfile === p.slug
                          ? "bg-primary/10 text-primary ring-1 ring-inset ring-primary/20 hover:bg-primary/15 hover:text-primary"
                          : "text-muted-foreground hover:text-foreground hover:bg-muted",
                      )}
                      onClick={() => { setIsRenamingProfile(false); setProfileActionError(null); profile.handleProfileChange(p.slug); }}
                    >
                        {p.name}
                    </Button>
                  ))
                )}
                {isCreatingProfile ? (
                  <div className="flex items-center gap-1">
                    <input
                      autoFocus
                      value={newProfileName}
                      onChange={(e) => setNewProfileName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") submitNewProfile();
                        if (e.key === "Escape") { setIsCreatingProfile(false); setNewProfileName(""); }
                      }}
                      placeholder={tp("new_placeholder")}
                      className="h-7 w-32 px-2.5 text-xs rounded-lg border border-input bg-background focus:outline-none focus:ring-2 focus:ring-ring/40 focus:border-ring"
                    />
                    <Button variant="default" size="xs" className="size-7 p-0" onClick={submitNewProfile} disabled={!newProfileName.trim()} title={tp("create_blank")}>
                      <Check size={13} />
                    </Button>
                    <Button variant="ghost" size="xs" className="size-7 p-0 text-muted-foreground hover:text-foreground" onClick={() => { setIsCreatingProfile(false); setNewProfileName(""); }} title={tp("cancel")}>
                      <X size={13} />
                    </Button>
                  </div>
                ) : (
                  <>
                    {/* Séparateur léger avant les actions, si des profils sont listés */}
                    {profile.profiles.length > 0 && <span className="mx-0.5 h-4 w-px bg-border/70" aria-hidden />}
                    <Button
                      variant="ghost"
                      size="xs"
                      className="size-7 p-0 text-muted-foreground hover:text-foreground hover:bg-muted"
                      onClick={() => setIsCreatingProfile(true)}
                      title={tp("new_profile_tooltip")}
                      aria-label={tp("new_profile_tooltip")}
                    >
                      <Plus size={14} />
                    </Button>
                    <Button
                      variant="ghost"
                      size="xs"
                      className="size-7 p-0 text-muted-foreground hover:text-foreground hover:bg-muted"
                      onClick={() => openImport()}
                      title={ti("open_tooltip")}
                      aria-label={ti("open_tooltip")}
                    >
                      <FileUp size={14} />
                    </Button>
                    {activeMainProfile && !isRenamingProfile && (
                      <ProfileActionsMenu
                        onRename={() => { setProfileActionError(null); setRenameValue(activeMainProfile.name); setIsRenamingProfile(true); }}
                        onDelete={handleDeleteProfile}
                        renameLabel={tp("rename_tooltip")}
                        deleteLabel={tp("delete_tooltip")}
                        menuLabel={tp("more_actions")}
                        onImport={() => openImport()}
                        importLabel={ti("menu_import")}
                      />
                    )}
                  </>
                )}
              </div>

              {isRenamingProfile && activeMainProfile && (
                <div className="flex items-center gap-1">
                  <input
                    autoFocus
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") submitRename();
                      if (e.key === "Escape") { setIsRenamingProfile(false); setRenameValue(""); }
                    }}
                    placeholder={tp("rename_placeholder")}
                    className="h-7 flex-1 px-2.5 text-xs rounded-lg border border-input bg-background focus:outline-none focus:ring-2 focus:ring-ring/40 focus:border-ring"
                  />
                  <Button variant="default" size="xs" className="size-7 p-0" onClick={submitRename} disabled={!renameValue.trim()} title={tp("rename_tooltip")}>
                    <Check size={13} />
                  </Button>
                  <Button variant="ghost" size="xs" className="size-7 p-0 text-muted-foreground hover:text-foreground" onClick={() => { setIsRenamingProfile(false); setRenameValue(""); }} title={tp("cancel")}>
                    <X size={13} />
                  </Button>
                </div>
              )}

              {profileActionError && (
                <p className="text-[10px] text-destructive px-1.5">{profileActionError}</p>
              )}
            </div>

          </SidebarHeader>

          <SidebarContent className="flex-1 min-h-0 overflow-hidden bg-sidebar">
            {renderAIPanel()}
          </SidebarContent>
          <SidebarRail />
        </Sidebar>

        <SidebarInset className="flex-1 flex flex-col bg-background z-0 overflow-hidden min-w-0 m-0! rounded-none! !w-auto">
          <div className="px-3 sm:px-5 h-12 border-b border-border bg-card flex items-stretch gap-3 shrink-0">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setIsSidebarOpen(!isSidebarOpen)}
              className="size-9 shrink-0 self-center text-foreground/70 hover:text-foreground"
              title={isSidebarOpen ? tr("collapse_sidebar") : tr("expand_sidebar")}
              aria-label={isSidebarOpen ? tr("collapse_sidebar") : tr("expand_sidebar")}
            >
              {isSidebarOpen ? <PanelLeftClose size={17} /> : <PanelLeftOpen size={17} />}
            </Button>
            <div className="h-5 w-px shrink-0 self-center bg-border" aria-hidden />

            <Tabs className="min-w-0 flex-1 flex" value={activeRightTab} onValueChange={(v) => goToRightTab(v as RightTab)}>
              <TabsList data-tour="doc-tabs">
                <TabsTrigger value="cv" className="gap-1.5">
                  <FileText size={14} />
                  {tr("tab_cv")}
                </TabsTrigger>
                <TabsTrigger value="letter" data-tour="letter-tab" className="gap-1.5">
                  <Mail size={14} />
                  {tr("tab_letter")}
                </TabsTrigger>
                <TabsTrigger value="ats" data-tour="ats-tab" className="gap-1.5">
                  <ShieldCheck size={14} />
                  {tr("tab_ats")}
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </div>

          <div className="relative flex-1 overflow-hidden p-3 sm:p-5 flex flex-col" {...fileDropHandlers}>
            {fileDragOver && (
              <div className="pointer-events-none absolute inset-3 z-40 flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-primary bg-background/85 text-center backdrop-blur-sm">
                <FileUp size={30} className="text-primary" />
                <p className="text-sm font-semibold text-foreground">{ti("drop_overlay")}</p>
                <p className="text-xs text-muted-foreground">{ti("drop_formats")}</p>
              </div>
            )}
            {/* Tant que le vrai CV n'est pas résolu au DÉMARRAGE (localStorage →
                BD), on affiche un loader au lieu du CV d'EXEMPLE : c'est ce flash
                du mauvais contenu qui donnait l'impression de « désordre ». Les
                changements de profil ultérieurs se font sur place (pas de loader). */}
            {activeRightTab === "cv" && profile.initialLoading && <LoadingSpinner type="cv" />}
            {activeRightTab === "cv" && !profile.initialLoading && (
              // Conteneur flex : le bandeau « CV d'exemple » au-dessus ne doit
              // pas pousser l'aperçu (h-full) hors de la zone visible.
              <div className="flex min-h-0 flex-1 flex-col">
              <CVPreview
                data={profile.currentCV}
                onChange={profile.setCurrentCV}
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
              />
              </div>
            )}

            {activeRightTab === "letter" && (
              <CoverLetterPreview
                data={profile.coverLetterData || initialCoverLetter}
                personalInfo={profile.currentCV.personalInfo}
                theme={profile.currentCV.layout?.theme}
                isAdapting={profile.loadingType === "letter"}
                onChange={profile.setCoverLetterData}
              />
            )}

            <div className={activeRightTab === "ats" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
              <ATSChecker
                active={activeRightTab === "ats"}
                cvData={profile.currentCV}
                cvDisplayName={cvDisplayName}
                cvVersionId={currentCvVersionId}
                jobDescription={jobDescription}
                triggerKey={atsTriggerKey}
                onChecked={atsChecked.markChecked}
                onApplyRefinedCV={(cv) => {
                  // L'adaptation depuis l'ATS s'applique au CV courant ET ouvre
                  // directement l'aperçu du CV adapté.
                  profile.setCurrentCV(cv);
                  setActiveRightTab("cv");
                }}
              />
            </div>
          </div>
        </SidebarInset>
      </SidebarProvider>
    </div>
  );
}

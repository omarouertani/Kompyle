"use client";

import { useCallback, useRef, useEffect } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import type { CVData, AIProvider, CoverLetterData } from "@/types/cv";
import { getModelName } from "@/lib/ai-models";
import type { ProviderFailure } from "@/lib/ai-orchestrator";
import { detectJobLanguage } from "@/lib/detect-language";
import type { Status } from "./use-profile-manager";
import { aiBackups } from "@/lib/ai-fallback";

/** Corps d'erreur renvoyé par les routes IA. */
type AIErrorBody = { error?: string; message?: string; details?: string | string[]; failures?: ProviderFailure[] };

interface UseAISubmissionDeps {
  jobDescription: string;
  provider: AIProvider;
  model: string;
  /** Clé API du provider sélectionné (BYOK). Vide → l'appel est bloqué avant le réseau. */
  apiKey: string | undefined;
  currentCV: CVData;
  coverLetterData: CoverLetterData | null;
  locale: string;
  selectedProfile: string;
  /** Ligne DB actuellement active (CV principal OU adaptation). Sert à détecter
   *  un changement de profil/version PENDANT une requête IA en vol : on n'applique
   *  jamais une réponse tardive à un CV qui n'est plus celui d'origine. */
  currentProfileId: string | null;
  selectedTemplate: string;
  /** Enregistre l'adaptation comme copie liée au profil (l'original reste intact). */
  applyAdaptation: (cv: CVData) => Promise<void>;
  /** Applique une modification IA au CV courant (même version, auto-save sur la même ligne DB). */
  setCurrentCV: (cv: CVData) => void;
  setCoverLetterData: (d: CoverLetterData | null) => void;
  setActiveRightTab: (tab: "cv" | "letter") => void;
  setStatus: (s: Status) => void;
  setStatusMessage: (m: string) => void;
  setStatusDetails: (d: string | string[] | null) => void;
  setLoadingType: (t: "cv" | "letter" | null) => void;
  t: (key: string, values?: Record<string, string>) => string;
  /** Traductions du namespace AIAdapt (libellés de toasts de succès). */
  tAdapt: (key: string, values?: Record<string, string>) => string;
}

/** Une lettre renvoyée par l'IA ne connaît ni la signature ni le modèle
 *  visuel choisis par l'utilisateur : on les reprend de la lettre actuelle. */
function keepLetterExtras(next: CoverLetterData, prev: CoverLetterData | null): CoverLetterData {
  if (!prev) return next;
  return {
    ...next,
    ...(prev.signature ? { signature: prev.signature } : {}),
    ...(prev.template ? { template: prev.template } : {}),
  };
}

export function useAISubmission(deps: UseAISubmissionDeps) {
  const {
    jobDescription, provider, model, apiKey, currentCV, coverLetterData, locale, selectedProfile, currentProfileId, selectedTemplate,
    applyAdaptation, setCurrentCV, setCoverLetterData,
    setActiveRightTab, setStatus, setStatusMessage, setStatusDetails, setLoadingType, t, tAdapt,
  } = deps;

  const tErr = useTranslations("AIErrors");

  // Contrôleur d'annulation de la requête IA en cours. `cancel()` l'avorte ;
  // chaque handler en crée un neuf et le pose ici avant son fetch.
  const abortRef = useRef<AbortController | null>(null);

  // Identité de la version active (profil + ligne DB), tenue à jour via une ref
  // pour être lisible à la RÉSOLUTION d'une requête (pas la valeur figée dans la
  // closure au lancement). Si l'utilisateur change de profil/version pendant
  // qu'une requête IA est en vol, on refuse d'appliquer la réponse tardive :
  // sinon elle écraserait le mauvais CV et repointerait l'auto-save.
  const identityRef = useRef<string>(`${selectedProfile}::${currentProfileId ?? "fallback"}`);
  useEffect(() => {
    identityRef.current = `${selectedProfile}::${currentProfileId ?? "fallback"}`;
  }, [selectedProfile, currentProfileId]);

  /** Vrai si la version active a changé depuis `startId` (réponse périmée). */
  const isStale = useCallback((startId: string): boolean => {
    if (identityRef.current === startId) return false;
    setStatus("idle");
    setStatusMessage("");
    setStatusDetails(null);
    toast.info(tErr("stale_profile"));
    return true;
  }, [setStatus, setStatusMessage, setStatusDetails, tErr]);

  /** Annule l'opération IA en cours (adaptation, lettre, modification). */
  const cancel = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  /** Vrai si l'erreur provient d'une annulation utilisateur (fetch aborté). */
  const isAbortError = (err: unknown): boolean =>
    err instanceof DOMException ? err.name === "AbortError" : (err as { name?: string })?.name === "AbortError";

  /** Toast d'erreur enrichi : on choisit le message selon la raison du 1er échec. */
  const showErrorToast = useCallback((e: AIErrorBody) => {
    const first = e.failures?.[0];
    if (first?.reason === "rate_limit" && first.retryAfterSeconds !== undefined) {
      toast.error(tErr("rate_limit_retry", { seconds: first.retryAfterSeconds }));
      return;
    }
    toast.error(first ? tErr(first.reason) : (e.error || e.message || t("status_error")));
  }, [tErr, t]);

  /** Garde BYOK : pas de clé pour ce provider → on bloque avant le réseau. */
  const ensureKey = useCallback((): boolean => {
    if (apiKey && apiKey.trim()) return true;
    setStatus("error");
    setStatusMessage(tErr("missing_key"));
    setStatusDetails(null);
    toast.error(tErr("missing_key"));
    return false;
  }, [apiKey, setStatus, setStatusMessage, setStatusDetails, tErr]);

  const handleAdaptCV = useCallback(async () => {
    if (!jobDescription.trim() || jobDescription.trim().length < 20) {
      setStatus("error");
      setStatusMessage(t("error_empty"));
      setStatusDetails(null);
      return;
    }
    if (!ensureKey()) return;
    setStatus("loading");
    setLoadingType("cv");
    setActiveRightTab("cv");
    setStatusMessage(t("status_loading_cv"));
    setStatusDetails(null);

    const jobLang = detectJobLanguage(jobDescription);
    const hasLangMismatch = jobLang !== locale;

    // Le CV source est toujours celui chargé (depuis la BD) ; plus de variante
    // codée en dur. En cas d'écart de langue, on bascule l'UI après adaptation.
    const sourceCV = currentCV;
    const originalSourceCV = currentCV;
    const startId = identityRef.current;

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch("/api/adapt-cv", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobDescription: jobDescription.trim(), cvData: sourceCV, provider, model, apiKey, backups: aiBackups(provider) }),
        signal: controller.signal,
      });
      if (!res.ok) {
        const errData = await res.json();
        throw errData;
      }
      const data = await res.json();

      // Profil/version changé pendant la requête → on n'applique pas (anti-corruption).
      if (isStale(startId)) return;

      if (hasLangMismatch) {
        sessionStorage.setItem("pending_adapted_cv", JSON.stringify({
          adaptedCV: data.adaptedCV,
          originalCV: originalSourceCV,
          jobDescription: jobDescription.trim(),
          profile: selectedProfile,
          template: selectedTemplate,
          model: data.model,
        }));
        window.location.href = `/${jobLang}`;
      } else {
        await applyAdaptation(data.adaptedCV);
        setActiveRightTab("cv");
        setStatus("success");
        setStatusMessage(t("status_success_cv", { provider: getModelName(data.model) }));
        toast.success(tAdapt("toast_cv_success"));
      }
    } catch (err) {
      if (isAbortError(err)) {
        setStatus("idle");
        setStatusMessage("");
        setStatusDetails(null);
      } else {
        setStatus("error");
        const e = err as AIErrorBody;
        setStatusMessage(e.error || e.message || t("status_error"));
        setStatusDetails(e.details || null);
        showErrorToast(e);
      }
    } finally {
      abortRef.current = null;
      setLoadingType(null);
    }
  }, [jobDescription, provider, model, apiKey, currentCV, locale, selectedProfile, selectedTemplate, t, tAdapt, setActiveRightTab, applyAdaptation, setStatus, setStatusMessage, setStatusDetails, setLoadingType, ensureKey, showErrorToast, isStale]);

  const handleGenerateLetter = useCallback(async () => {
    if (!jobDescription.trim() || jobDescription.trim().length < 20) {
      setStatus("error");
      setStatusMessage(t("error_empty"));
      setStatusDetails(null);
      return;
    }
    if (!ensureKey()) return;
    setStatus("loading");
    setLoadingType("letter");
    setActiveRightTab("letter");
    setStatusMessage(t("status_loading_letter"));
    setStatusDetails(null);
    const startId = identityRef.current;
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const res = await fetch("/api/generate-cover-letter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobDescription: jobDescription.trim(), cvData: currentCV, provider, model, apiKey, backups: aiBackups(provider) }),
        signal: controller.signal,
      });
      if (!res.ok) {
        const errData = await res.json();
        throw errData;
      }
      const data = await res.json();
      if (isStale(startId)) return;
      // Une nouvelle lettre garde la signature et le modèle déjà choisis.
      setCoverLetterData(keepLetterExtras(data.coverLetter, coverLetterData));
      setActiveRightTab("letter");
      setStatus("success");
      setStatusMessage(t("status_success_letter", { provider: getModelName(data.model) }));
      toast.success(tAdapt("toast_letter_success"));
    } catch (err) {
      if (isAbortError(err)) {
        setStatus("idle");
        setStatusMessage("");
        setStatusDetails(null);
      } else {
        setStatus("error");
        const e = err as AIErrorBody;
        setStatusMessage(e.error || e.message || t("status_error"));
        setStatusDetails(e.details || null);
        showErrorToast(e);
      }
    } finally {
      abortRef.current = null;
      setLoadingType(null);
    }
  }, [jobDescription, provider, model, apiKey, currentCV, coverLetterData, t, tAdapt, setActiveRightTab, setCoverLetterData, setStatus, setStatusMessage, setStatusDetails, setLoadingType, ensureKey, showErrorToast, isStale]);

  /** Modification ciblée du CV courant (même version — pas une nouvelle copie). */
  const handleRefineCV = useCallback(async (instruction: string): Promise<boolean> => {
    if (!instruction.trim() || instruction.trim().length < 3) {
      setStatus("error");
      setStatusMessage(t("error_refine_empty"));
      setStatusDetails(null);
      return false;
    }
    if (!ensureKey()) return false;
    setStatus("loading");
    setLoadingType("cv");
    setActiveRightTab("cv");
    setStatusMessage(t("status_loading_refine_cv"));
    setStatusDetails(null);
    const startId = identityRef.current;
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const res = await fetch("/api/refine-cv", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          instruction: instruction.trim(),
          cvData: currentCV,
          jobDescription: jobDescription.trim() || undefined,
          provider,
          model,
          apiKey,
          backups: aiBackups(provider),
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        const errData = await res.json();
        throw errData;
      }
      const data = await res.json();
      // Version changée pendant la requête → ne pas écraser le mauvais CV.
      if (isStale(startId)) return false;
      // Même version : l'auto-save persiste sur la même ligne DB (pas de nouvelle copie)
      setCurrentCV(data.refinedCV);
      setStatus("success");
      setStatusMessage(t("status_success_refine", { provider: getModelName(data.model) }));
      toast.success(tAdapt("toast_refine_success"));
      return true;
    } catch (err) {
      if (isAbortError(err)) {
        setStatus("idle");
        setStatusMessage("");
        setStatusDetails(null);
        return false;
      }
      setStatus("error");
      const e = err as AIErrorBody;
      setStatusMessage(e.error || e.message || t("status_error"));
      setStatusDetails(e.details || null);
      showErrorToast(e);
      return false;
    } finally {
      abortRef.current = null;
      setLoadingType(null);
    }
  }, [jobDescription, provider, model, apiKey, currentCV, t, tAdapt, setActiveRightTab, setCurrentCV, setStatus, setStatusMessage, setStatusDetails, setLoadingType, ensureKey, showErrorToast, isStale]);

  /** Modification ciblée de la lettre courante. */
  const handleRefineLetter = useCallback(async (instruction: string): Promise<boolean> => {
    if (!instruction.trim() || instruction.trim().length < 3) {
      setStatus("error");
      setStatusMessage(t("error_refine_empty"));
      setStatusDetails(null);
      return false;
    }
    if (!coverLetterData) return false;
    if (!ensureKey()) return false;
    setStatus("loading");
    setLoadingType("letter");
    setActiveRightTab("letter");
    setStatusMessage(t("status_loading_refine_letter"));
    setStatusDetails(null);
    const startId = identityRef.current;
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const res = await fetch("/api/refine-cover-letter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          instruction: instruction.trim(),
          // La signature (image) ne part jamais vers l'IA.
          coverLetter: coverLetterData ? { ...coverLetterData, signature: undefined } : coverLetterData,
          jobDescription: jobDescription.trim() || undefined,
          provider,
          model,
          apiKey,
          backups: aiBackups(provider),
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        const errData = await res.json();
        throw errData;
      }
      const data = await res.json();
      if (isStale(startId)) return false;
      setCoverLetterData(keepLetterExtras(data.coverLetter, coverLetterData));
      setStatus("success");
      setStatusMessage(t("status_success_refine", { provider: getModelName(data.model) }));
      toast.success(tAdapt("toast_refine_success"));
      return true;
    } catch (err) {
      if (isAbortError(err)) {
        setStatus("idle");
        setStatusMessage("");
        setStatusDetails(null);
        return false;
      }
      setStatus("error");
      const e = err as AIErrorBody;
      setStatusMessage(e.error || e.message || t("status_error"));
      setStatusDetails(e.details || null);
      showErrorToast(e);
      return false;
    } finally {
      abortRef.current = null;
      setLoadingType(null);
    }
  }, [jobDescription, provider, model, apiKey, coverLetterData, t, tAdapt, setActiveRightTab, setCoverLetterData, setStatus, setStatusMessage, setStatusDetails, setLoadingType, ensureKey, showErrorToast, isStale]);

  return { handleAdaptCV, handleGenerateLetter, handleRefineCV, handleRefineLetter, cancel };
}

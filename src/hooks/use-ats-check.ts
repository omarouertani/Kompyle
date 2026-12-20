"use client";

import { useCallback, useRef, useState } from "react";
import type { ATSCheckResponse, ATSEngineError, ATSReport, AIProvider, CVData } from "@/types/cv";
import type { HybridATSAnalysis } from "@/lib/ats/types";
import { withoutProfilePhoto } from "@/lib/cv-payload";
import { aiBackups } from "@/lib/ai-fallback";
import { ApiError, fetchJson, toApiError } from "@/lib/api-error";

export type ATSStatus = "idle" | "loading" | "success" | "error" | "cancelled";

interface RunArgs {
  cvData: CVData;
  jobDescription: string;
  provider?: AIProvider;
  model?: string;
  /** Clé API du provider sélectionné (BYOK). */
  apiKey?: string;
}

/** A 200 without the hybrid analysis is a failure, never an empty report. */
const isATSResponse = (v: unknown): v is ATSCheckResponse =>
  !!v && typeof v === "object" && !!(v as ATSCheckResponse).hybrid && typeof (v as ATSCheckResponse).hybrid === "object";

export interface UseATSCheck {
  status: ATSStatus;
  /** Existing AI audit — null when the AI engine failed or was skipped. */
  report: ATSReport | null;
  /** Hybrid analysis (deterministic + AI), always present after a successful run. */
  hybrid: HybridATSAnalysis | null;
  /** Why the AI engine is missing from a partial analysis. */
  aiError: ATSEngineError | null;
  provider: AIProvider | null;
  /** Why the whole analysis failed (normalized: code, provider, Retry-After, safe details). */
  error: ApiError | null;
  /** The report shown comes from an earlier run (a rerun is in flight, failed or was cancelled). */
  isPrevious: boolean;
  /** Offre utilisée pour l'audit affiché — sert au flux d'adaptation depuis l'ATS. */
  lastJobDescription: string;
  run: (args: RunArgs) => Promise<{ success: boolean; report?: ATSReport | null; hybrid?: HybridATSAnalysis }>;
  /** Annule l'audit ATS en cours (comme les autres actions IA). */
  cancel: () => void;
  reset: () => void;
}

/**
 * Lance un audit ATS du CV face à une offre d'emploi.
 * Le model est OPTIONNEL — l'API retombe automatiquement sur les autres modèles
 * OpenRouter (gpt-oss-120b → Hermes 3 405B → …) côté serveur via `callWithFallback`.
 */
export function useATSCheck(): UseATSCheck {
  const [status, setStatus] = useState<ATSStatus>("idle");
  const [report, setReport] = useState<ATSReport | null>(null);
  const [hybrid, setHybrid] = useState<HybridATSAnalysis | null>(null);
  const [aiError, setAiError] = useState<ATSEngineError | null>(null);
  const [provider, setProvider] = useState<AIProvider | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [lastJobDescription, setLastJobDescription] = useState("");
  // Contrôleur d'annulation de l'audit en cours (l'audit ne pouvait pas être annulé).
  const abortRef = useRef<AbortController | null>(null);

  const cancel = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const run = useCallback(async ({ cvData, jobDescription, provider: prov, model, apiKey }: RunArgs) => {
    const trimmed = jobDescription.trim();
    if (trimmed.length < 20) {
      setStatus("error");
      setError(new ApiError("too_short"));
      return { success: false };
    }
    // Sans clé : l'analyse déterministe tourne seule (aucun appel IA) et le
    // rapport est marqué partiel côté UI.
    const deterministicOnly = !apiKey || !apiKey.trim();

    // The previous report stays on screen (labelled as previous) until the new
    // one arrives: a rerun never blanks the result the user is reading.
    setStatus("loading");
    setError(null);

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const data = await fetchJson<ATSCheckResponse>("/api/ats-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jobDescription: trimmed,
          cvData: withoutProfilePhoto(cvData),
          provider: prov,
          model,
          apiKey: deterministicOnly ? undefined : apiKey,
          deterministicOnly,
          backups: prov && !deterministicOnly ? aiBackups(prov) : [],
        }),
        signal: controller.signal,
      }, isATSResponse);
      if (abortRef.current !== controller || controller.signal.aborted) return { success: false };
      setReport(data.report ?? null);
      setHybrid(data.hybrid);
      setAiError(data.aiError ?? null);
      setProvider(data.provider);
      setLastJobDescription(trimmed);
      setStatus("success");
      // AI engine failed: the deterministic analysis is shown with the partial
      // banner of the report (no toast).
      return { success: true, report: data.report, hybrid: data.hybrid };
    } catch (err) {
      if (abortRef.current !== controller) return { success: false };
      // Cancelled by the user: the app stopped waiting (the provider may still
      // finish on its side; that answer is ignored). The previous report stays.
      const e = toApiError(err);
      if (e.code === "cancelled") {
        setStatus("cancelled");
        return { success: false };
      }
      setError(e);
      setStatus("error");
      return { success: false };
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  }, []);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStatus("idle");
    setReport(null);
    setHybrid(null);
    setAiError(null);
    setProvider(null);
    setError(null);
    setLastJobDescription("");
  }, []);

  return {
    status,
    report,
    hybrid,
    aiError,
    provider,
    error,
    isPrevious: status !== "success" && hybrid !== null,
    lastJobDescription,
    run,
    cancel,
    reset,
  };
}

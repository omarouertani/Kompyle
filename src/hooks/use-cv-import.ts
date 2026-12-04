"use client";

import { useCallback, useRef, useState } from "react";
import type { AIProvider } from "@/types/cv";
import { ApiError, fetchJson, toApiError } from "@/lib/api-error";
import { ExtractError, extractCvText, finalizeText, type ImportFileKind } from "@/lib/cv-import/extract-text";
import type { ImportCVResponse } from "@/lib/cv-import/schema";
import { aiBackups } from "@/lib/ai-fallback";

/**
 * États de l'import :
 *  choose    → l'utilisateur choisit un fichier ou colle son texte ;
 *  reading   → lecture du fichier DANS le navigateur ;
 *  ready     → texte prêt, rien n'est encore parti (avertissement de confidentialité) ;
 *  analyzing → texte envoyé au provider IA choisi ;
 *  review    → écran de vérification avant d'appliquer.
 */
export type ImportPhase = "choose" | "reading" | "ready" | "analyzing" | "review";

export interface ImportSource {
  /** Nom du fichier, ou null pour un texte collé. */
  fileName: string | null;
  kind: ImportFileKind;
  pageCount?: number;
  text: string;
  truncated: boolean;
}

export interface ImportErrorState {
  /** Where it failed: reading the file here, or the remote analysis. */
  stage: "read" | "analyze";
  /** Code traduit dans le namespace CVImport (`error_<code>`), ou code normalisé (`api-error.ts`). */
  code: string;
  /** Normalized error of the analysis (provider, Retry-After, safe details). */
  error?: ApiError;
}

/** A 200 that cannot be reviewed is a failure (never an empty review). */
const isImportResponse = (v: unknown): v is ImportCVResponse => {
  const o = v as ImportCVResponse | null;
  return !!o && typeof o === "object" && !!o.cv && typeof o.cv === "object" && !!o.cv.personalInfo && Array.isArray(o.cv.experiences) && Array.isArray(o.warnings);
};

interface UseCVImportDeps {
  provider: AIProvider;
  model: string;
  apiKey: string | undefined;
}

export function useCVImport({ provider, model, apiKey }: UseCVImportDeps) {
  const [phase, setPhase] = useState<ImportPhase>("choose");
  const [source, setSource] = useState<ImportSource | null>(null);
  const [result, setResult] = useState<ImportCVResponse | null>(null);
  const [error, setError] = useState<ImportErrorState | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  // Jeton de lecture : une lecture lente annulée (nouveau fichier, fermeture) ne
  // doit pas écraser l'état plus récent.
  const readToken = useRef(0);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    readToken.current++;
    setPhase("choose");
    setSource(null);
    setResult(null);
    setError(null);
  }, []);

  const readFile = useCallback(async (file: File) => {
    abortRef.current?.abort();
    const token = ++readToken.current;
    setError(null);
    setResult(null);
    setPhase("reading");
    try {
      const extracted = await extractCvText(file);
      if (token !== readToken.current) return;
      setSource({ fileName: file.name, ...extracted });
      setPhase("ready");
    } catch (e) {
      if (token !== readToken.current) return;
      setSource(null);
      setError({ stage: "read", code: e instanceof ExtractError ? e.code : "read_failed" });
      setPhase("choose");
    }
  }, []);

  /** Texte collé : mêmes contrôles qu'un fichier (longueur, troncature). */
  const submitPastedText = useCallback((text: string): boolean => {
    readToken.current++;
    setResult(null);
    try {
      setSource({ fileName: null, ...finalizeText(text, "paste") });
      setError(null);
      setPhase("ready");
      return true;
    } catch (e) {
      setError({ stage: "read", code: e instanceof ExtractError ? e.code : "read_failed" });
      return false;
    }
  }, []);

  /** Analyse avec le provider choisi, ou avec un autre (bouton « Réessayer avec… »,
   *  choix explicite de l'utilisateur après un échec). */
  const analyze = useCallback(async (override?: { provider: AIProvider; model: string; apiKey: string }) => {
    if (!source) return;
    const use = override ?? { provider, model, apiKey };
    if (!use.apiKey?.trim()) {
      setError({ stage: "analyze", code: "missing_key", error: new ApiError("missing_key", { provider: use.provider }) });
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setError(null);
    setPhase("analyzing");
    try {
      const data = await fetchJson<ImportCVResponse>(
        "/api/import-cv",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: source.text, provider: use.provider, model: use.model, apiKey: use.apiKey, backups: aiBackups(use.provider) }),
          signal: controller.signal,
        },
        isImportResponse,
      );
      if (controller.signal.aborted) return;
      setResult(data);
      setPhase("review");
    } catch (e) {
      const err = toApiError(e);
      // Cancelled by the user: the view already says so; the text is kept.
      if (err.code === "cancelled" || controller.signal.aborted) return;
      // The chosen file and its extracted text stay: a retry sends them again.
      setError({ stage: "analyze", code: err.code, error: err });
      setPhase("ready");
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  }, [source, provider, model, apiKey]);

  /** Annule l'analyse en cours (la requête est abandonnée, rien n'est appliqué). */
  const cancelAnalysis = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setPhase(source ? "ready" : "choose");
  }, [source]);

  return { phase, source, result, error, readFile, submitPastedText, analyze, cancelAnalysis, reset };
}

"use client";

import { useCallback, useRef, useState } from "react";
import { ExtractError, extractCvText, finalizeText, type ImportFileKind } from "@/lib/cv-import/extract-text";
import type { ImportResult } from "@/lib/cv-import/schema";

export type ImportPhase = "choose" | "reading" | "ready" | "analyzing" | "review";

export interface ImportSource {
  /** Nom du fichier, ou null pour un texte collé. */
  fileName: string | null;
  kind: ImportFileKind;
  pageCount?: number;
  text: string;
  truncated: boolean;
}

export function useCVImport() {
  const [phase, setPhase] = useState<ImportPhase>("choose");
  const [source, setSource] = useState<ImportSource | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Jeton de lecture : une lecture lente annulée (nouveau fichier, fermeture) ne
  // doit pas écraser l'état plus récent.
  const operationToken = useRef(0);

  const reset = useCallback(() => {
    operationToken.current++;
    setPhase("choose");
    setSource(null);
    setResult(null);
    setError(null);
  }, []);

  const readFile = useCallback(async (file: File) => {
    const token = ++operationToken.current;
    setError(null);
    setResult(null);
    setPhase("reading");
    try {
      const extracted = await extractCvText(file);
      if (token !== operationToken.current) return;
      setSource({ fileName: file.name, ...extracted });
      setPhase("ready");
    } catch (e) {
      if (token !== operationToken.current) return;
      setSource(null);
      setError(e instanceof ExtractError ? e.code : "read_failed");
      setPhase("choose");
    }
  }, []);

  /** Texte collé : mêmes contrôles qu'un fichier (longueur, troncature). */
  const submitPastedText = useCallback((text: string): boolean => {
    operationToken.current++;
    setResult(null);
    try {
      setSource({ fileName: null, ...finalizeText(text, "paste") });
      setError(null);
      setPhase("ready");
      return true;
    } catch (e) {
      setError(e instanceof ExtractError ? e.code : "read_failed");
      return false;
    }
  }, []);

  /** Analyse le texte extrait dans le navigateur. */
  const analyze = useCallback(async () => {
    if (!source) return;
    const token = ++operationToken.current;
    setError(null);
    setPhase("analyzing");
    try {
      const [{ parseCvTextLocally }, { isEmptyImport }] = await Promise.all([
        import("@/lib/cv-import/local-parser"),
        import("@/lib/cv-import/schema"),
      ]);
      if (token !== operationToken.current) return;
      const { cv, warnings, rejected } = parseCvTextLocally(source.text);
      if (rejected || isEmptyImport(cv)) {
        // Formulaire de CV jamais rempli : message dédié (« importez un CV rempli »).
        setError(rejected ?? "not_a_cv");
        setPhase("ready");
        return;
      }
      setResult({ cv, warnings });
      setPhase("review");
    } catch {
      if (token !== operationToken.current) return;
      setError("analysis_failed");
      setPhase("ready");
    }
  }, [source]);

  const cancelAnalysis = useCallback(() => {
    operationToken.current++;
    setPhase(source ? "ready" : "choose");
  }, [source]);

  return { phase, source, result, error, readFile, submitPastedText, analyze, cancelAnalysis, reset };
}

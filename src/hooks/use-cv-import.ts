"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ExtractError, finalizeText } from "@/lib/cv-import/extract-text";
import type { ImportResult } from "@/lib/cv-import/schema";

import { combine, readSources, rescan, type DocumentSource as ImportSource, type SourcePage } from "@/lib/cv-import/scan";
import type { Crop } from "@/lib/cv-import/images";

export type ImportPhase = "choose" | "reading" | "ready" | "analyzing" | "review";

export function useCVImport() {
  const [phase, setPhase] = useState<ImportPhase>("choose");
  const [source, setSource] = useState<ImportSource | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Jeton de lecture : une lecture lente annulée (nouveau fichier, fermeture) ne
  // doit pas écraser l'état plus récent.
  const operationToken = useRef(0);

  const controller = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<{ page: number; percent: number } | null>(null);
  const [index, select] = useState(0);
  useEffect(() => () => {
    operationToken.current++;
    controller.current?.abort();
  }, []);

  const reset = useCallback(() => {
    operationToken.current++;
    controller.current?.abort();
    select(0);
    setProgress(null);
    setPhase("choose");
    setSource(null);
    setResult(null);
    setError(null);
  }, []);

  const readFile = useCallback(async (input: File | File[]) => {
    const token = ++operationToken.current;
    controller.current?.abort();
    const request = controller.current = new AbortController();
    setProgress(null);
    setSource(null);
    select(0);
    setError(null);
    setResult(null);
    setPhase("reading");
    try {
      const extracted = await readSources(Array.isArray(input) ? input : [input], request.signal,
        (page, percent) => setProgress({ page, percent }));
      if (token !== operationToken.current) return;
      setSource(extracted);
      setProgress(null);
      setPhase("ready");
    } catch (e) {
      if (token !== operationToken.current) return;
      setError(e instanceof ExtractError ? e.code : "read_failed");
      setPhase("choose");
    }
  }, []);

  const updatePages = (pages: SourcePage[]) => {
    if (!source) return;
    setError(null);
    setSource(combine(source, pages));
  };

  const retry = async (angle: number, crop: Crop) => {
    const image = source?.pages[index].image;
    if (!source || !image) return;
    const token = ++operationToken.current;
    const request = controller.current = new AbortController();
    setError(null);
    setPhase("reading");
    setProgress({ page: index + 1, percent: 0 });
    try {
      const next = await rescan(image, angle, crop, request.signal,
        (_, percent) => setProgress({ page: index + 1, percent }));
      if (token !== operationToken.current) return;
      if (!next.text) throw new ExtractError("empty");
      updatePages(source.pages.map((p, i) => i === index ? { ...next, lowResolution: p.lowResolution || next.lowResolution, original: p.original ?? p } : p));
    } catch (e) {
      if (token === operationToken.current) setError(e instanceof ExtractError ? e.code : "read_failed");
    } finally {
      if (token === operationToken.current) setPhase("ready");
    }
  };

  /** Texte collé : mêmes contrôles qu'un fichier (longueur, troncature). */
  const submitPastedText = useCallback((text: string): boolean => {
    operationToken.current++;
    setResult(null);
    try {
      const extracted = finalizeText(text, "paste");
      setSource({ fileName: null, ...extracted, pages: [{ text: extracted.text }] });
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
      const { cv, warnings, rejected } = parseCvTextLocally(finalizeText(source.text, "paste").text);
      if (rejected || isEmptyImport(cv)) {
        // Formulaire de CV jamais rempli : message dédié (« importez un CV rempli »).
        setError(rejected ?? "not_a_cv");
        setPhase("ready");
        return;
      }
      setResult({ cv, warnings });
      setPhase("review");
    } catch (e) {
      if (token !== operationToken.current) return;
      setError(e instanceof ExtractError ? e.code : "analysis_failed");
      setPhase("ready");
    }
  }, [source]);

  const cancelAnalysis = useCallback(() => {
    operationToken.current++;
    controller.current?.abort();
    setPhase(source ? "ready" : "choose");
  }, [source]);

  return { index, select, retry, progress, updatePages, phase, source, result, error, readFile, submitPastedText, analyze, cancelAnalysis, reset };
}

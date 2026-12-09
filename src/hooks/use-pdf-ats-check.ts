"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CVData } from "@/types/cv";
import type { PdfAtsReport } from "@/lib/ats/pdf-check";
import { renderCvPdf } from "@/lib/cv-pdf-export";
import { isAbortError } from "@/lib/api-error";
import { exportFailure, type ExportFailure } from "@/components/cv/ExportErrorNotice";

export type PdfAtsCheckState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "success"; report: PdfAtsReport; blob: Blob }
  | { status: "error"; failure: ExportFailure };

/**
 * ATS check of the final PDF: renders the export (same request as the
 * download), then reads its text layer IN THE BROWSER with pdf.js, loaded on
 * demand. The result is kept for the same CV and template, so reopening the
 * check does not render the file again. A new run cancels the previous one.
 */
export function usePdfAtsCheck() {
  const [state, setState] = useState<PdfAtsCheckState>({ status: "idle" });
  const controllerRef = useRef<AbortController | null>(null);
  const cacheRef = useRef<{ data: CVData; template: string; report: PdfAtsReport; blob: Blob } | null>(null);

  const run = useCallback(async (data: CVData, template: string, { force = false } = {}) => {
    const cached = cacheRef.current;
    if (!force && cached && cached.data === data && cached.template === template) {
      setState({ status: "success", report: cached.report, blob: cached.blob });
      return;
    }
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setState({ status: "loading" });
    try {
      const { blob } = await renderCvPdf(data, template, controller.signal);
      const [{ readPdfPages }, { analyzePdfText }] = await Promise.all([
        import("@/lib/cv-import/pdf-layout"),
        import("@/lib/ats/pdf-check"),
      ]);
      const { pages, links } = await readPdfPages(new Uint8Array(await blob.arrayBuffer()));
      if (controller.signal.aborted) return;
      const report = analyzePdfText(pages, data, links);
      cacheRef.current = { data, template, report, blob };
      setState({ status: "success", report, blob });
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err)) return;
      setState({ status: "error", failure: exportFailure("pdf", err) });
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null;
    }
  }, []);

  const cancel = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    setState((s) => (s.status === "loading" ? { status: "idle" } : s));
  }, []);

  useEffect(() => () => controllerRef.current?.abort(), []);

  return { state, run, cancel };
}

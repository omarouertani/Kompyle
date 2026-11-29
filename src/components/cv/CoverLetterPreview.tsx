"use client";

import React, { useState, useMemo, useCallback, useSyncExternalStore } from "react";
import { useLocale, useTranslations } from "next-intl";
import { AlertTriangle, Eye, PenLine } from "@/components/icons";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { PDFViewer, pdf } from "@react-pdf/renderer";
import CoverLetterTemplate, { type CoverLetterLabels } from "./CoverLetterTemplate";
import { AIProgressOverlay } from "./AIProgress";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DownloadMenu } from "./DownloadMenu";
import { CoverLetterCanvas } from "./CoverLetterCanvas";
import type { CoverLetterData, CVTheme, PersonalInfo } from "@/types/cv";


import { cn } from "@/lib/utils";
import { safeFileName } from "@/utils/strip-html";
import { letterContent, letterToPlainText } from "@/lib/letter-content";
import { useDebouncedValue } from "@/hooks/use-debounced-value";

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const emptySubscribe = () => () => {};

interface CoverLetterPreviewProps {
  data: CoverLetterData;
  personalInfo: PersonalInfo;
  isAdapting?: boolean;
  /** Theme of the current CV (font, colours): the letter matches it. */
  theme?: CVTheme;
  /** Édition directe sur la page (éditeur). Sans elle, aperçu PDF seul. */
  onChange?: (data: CoverLetterData) => void;
}

export default function CoverLetterPreview({
  data,
  personalInfo,
  isAdapting = false,
  theme,
  onChange,
}: CoverLetterPreviewProps) {
  const t = useTranslations("LetterPreview");
  const locale = useLocale();
  const pagesText = useTranslations("CVPreview");
  const [pending, setPending] = useState<{ blob: Blob; filename: string; pages: number } | null>(null);

  const [mode, setMode] = useState<"editor" | "pdf">(onChange ? "editor" : "pdf");
  const [isDownloading, setIsDownloading] = useState(false);
  const [isDownloadingDocx, setIsDownloadingDocx] = useState(false);
  const [downloadError, setDownloadError] = useState<null | "pdf" | "docx">(null);
  // true côté client uniquement (les viewers PDF ne supportent pas le SSR)
  const mounted = useSyncExternalStore(emptySubscribe, () => true, () => false);

  // Document mémoïsé : un élément stable évite que react-pdf régénère le PDF
  // à chaque render du parent (source de freezes).
  const labels = useMemo<CoverLetterLabels>(
    () => ({ subjectPrefix: t("subject_prefix"), documentTitle: t("document_title"), locale }),
    [t, locale]
  );
  // The on-screen preview re-renders the whole PDF: wait for a pause in
  // typing (600 ms) instead of regenerating on every keystroke. The download
  // below uses the live values.
  const previewData = useDebouncedValue(data);
  const previewInfo = useDebouncedValue(personalInfo);
  const previewTheme = useDebouncedValue(theme);
  const letterDoc = useMemo(
    () => <CoverLetterTemplate data={previewData} personalInfo={previewInfo} labels={labels} theme={previewTheme} />,
    [previewData, previewInfo, labels, previewTheme]
  );

  // Génération à la demande (au clic) au lieu d'un PDFDownloadLink qui
  // re-générait le document en continu.
  const handleDownload = useCallback(async () => {
    setIsDownloading(true);
    setDownloadError(null);
    try {
      const blob = await pdf(<CoverLetterTemplate data={data} personalInfo={personalInfo} labels={labels} theme={theme} />).toBlob();
      const filename = `${safeFileName([t("file_prefix"), personalInfo.role])}.pdf`;
      const { getDocumentProxy } = await import("unpdf");
      const document = await getDocumentProxy(new Uint8Array(await blob.arrayBuffer()));
      const pages = document.numPages;
      await document.loadingTask.destroy();
      if (pages > 1 && onChange) setPending({ blob, filename, pages });
      else saveBlob(blob, filename);
    } catch (err) {
      console.error("PDF generation failed:", err);
      setDownloadError("pdf");
    } finally {
      setIsDownloading(false);
    }
  }, [data, personalInfo, labels, theme, t, onChange]);

  const fileBase = useCallback(() => safeFileName([t("file_prefix"), personalInfo.role]), [t, personalInfo.role]);

  // DOCX : mêmes textes que le PDF, généré dans le navigateur (la signature
  // manuscrite reste sur l'appareil). La librairie est chargée au clic.
  const handleDownloadDocx = useCallback(async () => {
    setIsDownloadingDocx(true);
    setDownloadError(null);
    try {
      const { letterToDocxBlob, loadSignatureImage } = await import("@/lib/letter-docx");
      const content = letterContent(data, personalInfo, labels);
      const blob = await letterToDocxBlob(content, {
        theme,
        template: data.template,
        signature: await loadSignatureImage(data.signature).catch(() => undefined),
        title: content.sender.name ? `${labels.documentTitle} - ${content.sender.name}` : labels.documentTitle,
        locale,
      });
      saveBlob(blob, `${fileBase()}.docx`);
    } catch (err) {
      console.error("DOCX generation failed:", err);
      setDownloadError("docx");
    } finally {
      setIsDownloadingDocx(false);
    }
  }, [data, personalInfo, labels, theme, locale, fileBase]);

  const handleDownloadText = useCallback(() => {
    // BOM UTF-8 : les accents s'affichent correctement dans le Bloc-notes Windows.
    const text = letterToPlainText(letterContent(data, personalInfo, labels));
    saveBlob(new Blob(["\uFEFF", text], { type: "text/plain;charset=utf-8" }), `${fileBase()}.txt`);
  }, [data, personalInfo, labels, fileBase]);

  return (
    <div className="flex flex-col flex-1 h-full w-full gap-3">
      <ConfirmDialog
        open={!!pending}
        onOpenChange={open => { if (!open) { setPending(null); setMode("editor"); } }}
        title={pagesText("pdf_pages_title", { count: pending?.pages ?? 0 })}
        description={t("multi_help")}
        cancelLabel={t("mode_editor")}
        confirmLabel={pagesText("pdf_pages_download", { count: pending?.pages ?? 0 })}
        onConfirm={() => { if (pending) saveBlob(pending.blob, pending.filename); }}
      />
      {/* Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-x-3 gap-y-2 rounded-xl border border-border/70 bg-card px-2.5 py-2 shadow-sm">
        {onChange && (
          <SegmentedControl
            className="mr-auto"
            value={mode}
            onChange={setMode}
            aria-label={t("mode_editor")}
            options={[
              { value: "editor", label: t("mode_editor"), icon: <PenLine size={13} /> },
              { value: "pdf", label: t("mode_pdf"), icon: <Eye size={13} /> },
            ]}
          />
        )}
        {downloadError && (
          <div className="flex items-center gap-1.5 text-destructive text-xs font-medium">
            <AlertTriangle size={13} />
            {downloadError === "docx" ? t("download_docx_error") : t("download_error")}
          </div>
        )}
        <span data-tour="letter-export" className="inline-flex">
          <DownloadMenu
            label={t("download")}
            busyLabel={t("downloading")}
            formats={[
              { id: "pdf", label: "PDF", description: t("format_pdf_desc"), onSelect: handleDownload, busy: isDownloading },
              { id: "docx", label: "DOCX", description: t("format_docx_desc"), onSelect: handleDownloadDocx, busy: isDownloadingDocx },
              { id: "txt", label: "TXT", description: t("format_txt_desc"), onSelect: handleDownloadText },
            ]}
          />
        </span>
      </div>

      {mode === "editor" && onChange ? (
        <div className={cn("relative flex min-h-0 flex-1 flex-col transition-all duration-500", isAdapting && "pointer-events-none opacity-40 blur-[5px]")}>
          <CoverLetterCanvas
            data={data}
            onChange={onChange}
            personalInfo={personalInfo}
            theme={theme}
            locale={locale}
            subjectPrefix={labels.subjectPrefix}
          />
          <AIProgressOverlay active={isAdapting} kind="letter" />
        </div>
      ) : (
      <div className="flex-1 rounded-lg overflow-hidden border border-border bg-card shadow-sm relative">
        <div className={cn("w-full h-full transition-all duration-500", isAdapting && "blur-[5px] scale-[0.99] opacity-40 pointer-events-none")}>
          {mounted && (
            <PDFViewer width="100%" height="100%" className="border-none w-full h-full">
              {letterDoc}
            </PDFViewer>
          )}
        </div>
        <AIProgressOverlay active={isAdapting} kind="letter" />
      </div>
      )}
    </div>
  );
}

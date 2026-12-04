"use client";

import React, { useState, useMemo, useCallback, useSyncExternalStore } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Eye, PenLine } from "@/components/icons";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { PDFViewer, pdf } from "@react-pdf/renderer";
import CoverLetterTemplate, { type CoverLetterLabels } from "./CoverLetterTemplate";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DownloadMenu } from "./DownloadMenu";
import { ExportErrorNotice, exportFailure, type ExportFailure } from "./ExportErrorNotice";
import { CoverLetterCanvas } from "./CoverLetterCanvas";
import type { CoverLetterData, CVTheme, PersonalInfo } from "@/types/cv";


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
  /** Status of the AI operation on the documents, shown in the command row. */
  statusSlot?: React.ReactNode;
}

export default function CoverLetterPreview({
  data,
  personalInfo,
  theme,
  onChange,
  statusSlot,
}: CoverLetterPreviewProps) {
  const t = useTranslations("LetterPreview");
  const locale = useLocale();
  const pagesText = useTranslations("CVPreview");
  const [pending, setPending] = useState<{ blob: Blob; filename: string; pages: number } | null>(null);

  const [mode, setMode] = useState<"editor" | "pdf">(onChange ? "editor" : "pdf");
  const [isDownloading, setIsDownloading] = useState(false);
  const [isDownloadingDocx, setIsDownloadingDocx] = useState(false);
  const [exportError, setExportError] = useState<ExportFailure | null>(null);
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
    setExportError(null);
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
      setExportError(exportFailure("pdf", err));
    } finally {
      setIsDownloading(false);
    }
  }, [data, personalInfo, labels, theme, t, onChange]);

  const fileBase = useCallback(() => safeFileName([t("file_prefix"), personalInfo.role]), [t, personalInfo.role]);

  // DOCX : mêmes textes que le PDF, généré dans le navigateur (la signature
  // manuscrite reste sur l'appareil). La librairie est chargée au clic.
  const handleDownloadDocx = useCallback(async () => {
    setIsDownloadingDocx(true);
    setExportError(null);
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
      setExportError(exportFailure("docx", err));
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
    <div className="flex flex-col flex-1 h-full w-full">
      <ConfirmDialog
        open={!!pending}
        onOpenChange={open => { if (!open) { setPending(null); setMode("editor"); } }}
        title={pagesText("pdf_pages_title", { count: pending?.pages ?? 0 })}
        description={t("multi_help")}
        cancelLabel={t("mode_editor")}
        confirmLabel={pagesText("pdf_pages_download", { count: pending?.pages ?? 0 })}
        onConfirm={() => { if (pending) saveBlob(pending.blob, pending.filename); }}
      />
      {/* Document command row: mode, operation status, export. */}
      <div className="@container shrink-0 border-b border-divider bg-chrome">
        <div className="flex h-11 min-w-0 items-center gap-2 px-3">
          {onChange && (
            <SegmentedControl
              value={mode}
              onChange={setMode}
              aria-label={t("mode_label")}
              options={[
                { value: "editor", label: <span className="@max-3xl:sr-only">{t("mode_editor")}</span>, icon: <PenLine size={13} />, title: t("mode_editor") },
                { value: "pdf", label: <span className="@max-3xl:sr-only">{t("mode_pdf")}</span>, icon: <Eye size={13} />, title: t("mode_pdf") },
              ]}
            />
          )}
          {exportError && (
            <ExportErrorNotice
              failure={exportError}
              onRetry={exportError.format === "pdf" ? handleDownload : handleDownloadDocx}
              onDismiss={() => setExportError(null)}
              className="ml-auto flex min-w-0 items-center gap-1.5 text-xs font-medium text-destructive"
            />
          )}
          <span data-tour="letter-export" className="ml-auto inline-flex shrink-0">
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
      </div>

      {/* Operation status: a strip under the command row while it has something to say */}
      {statusSlot}

      {mode === "editor" && onChange ? (
        // Readable during an AI operation; edits made meanwhile are protected by the conflict guard.
        <div className="relative flex min-h-0 flex-1 flex-col">
          <CoverLetterCanvas
            data={data}
            onChange={onChange}
            personalInfo={personalInfo}
            theme={theme}
            locale={locale}
            subjectPrefix={labels.subjectPrefix}
          />
        </div>
      ) : (
      <div className="flex-1 overflow-hidden bg-workspace relative">
        <div className="w-full h-full">
          {mounted && (
            <PDFViewer width="100%" height="100%" className="border-none w-full h-full">
              {letterDoc}
            </PDFViewer>
          )}
        </div>
      </div>
      )}
    </div>
  );
}

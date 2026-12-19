"use client";

import React, { useState, useCallback, useSyncExternalStore, useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import CVInteractiveCanvas from "./CVInteractiveCanvas";
import { Spinner } from "@/components/ui/motion";
import { DownloadMenu } from "./DownloadMenu";
import { ExportPreviewDialog, type TextExportFormat } from "./ExportPreviewDialog";
import { ExportErrorNotice, exportFailure, type ExportFailure } from "./ExportErrorNotice";
import { ApiError, readApiError } from "@/lib/api-error";
import { renderCvPdf } from "@/lib/cv-pdf-export";
import { PdfAtsCheckDialog } from "./PdfAtsCheckDialog";
import type { CVData } from "@/types/cv";
import { normalizeTemplate } from "@/lib/cv-layout";
import { TEMPLATES } from "@/lib/cv-templates";
import { TemplateThumbnail } from "./TemplateThumbnail";
import { safeFileName, stripHtml } from "@/utils/strip-html";
import { LayoutPanelLeft, History, LayoutTemplate, Trash2, ShieldCheck, Info, Languages } from "@/components/icons";
import { DocumentCommandBar, DocumentModeControl } from "./DocumentCommandBar";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogContent, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogAction, AlertDialogCancel } from "@/components/ui/alert-dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { cn } from "@/lib/utils";
import { cvToPlainText } from "@/lib/cv-text";
import { RevisionsMenu } from "./RevisionsMenu";
import { cvLanguage } from "@/lib/cv-i18n";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { downloadFile } from "@/lib/download-file";
import { markExported } from "@/lib/getting-started";

const emptySubscribe = () => () => {};

interface CVVersion {
  id: string;
  name: string;
}

interface CVPreviewProps {
  onReplaceAssistant?: () => void;
  data: CVData;
  /** Changement du canvas ; `docKey` = document dans lequel il a été fait. */
  onChange?: (newData: CVData, docKey?: string) => void;
  /** Identité du document affiché (historique d'annulation du canvas). */
  documentKey?: string;
  originalData?: CVData | null;
  template: string;
  onTemplateChange: (template: string) => void;
  isAdapting?: boolean;
  versions?: CVVersion[];
  mainProfileId?: string | null;
  currentProfileId?: string | null;
  onVersionChange?: (id: string) => void;
  onDeleteVersion?: (id: string) => void | Promise<void | boolean>;
  /** Ouvre le panneau ATS Checker sur le CV actuellement sélectionné. */
  onOpenATS?: () => void;
  /** Si true, applique l'effet diamant au bouton ATS pour attirer l'œil
   *  (jamais audité pour cette version de CV). */
  atsButtonShine?: boolean;
  /** CV d'exemple affiché : ouvre l'import (pastille « CV d'exemple · Importer le mien »). */
  onTranslate?: () => void;
  onImportSample?: () => void;
  /** Status of the AI operation on the documents, shown in the command row. */
  statusSlot?: React.ReactNode;
  onExport?: (file: File) => void;
  /** Named revisions of the open document (saved, restorable). */
  revisions?: {
    savedDocumentId: () => Promise<string | null>;
    onRestore: (data: CVData, template: string) => void;
  };
}

/**
 * Fetches a PDF from the server-side render API. All heavy rendering happens
 * on the server — the browser thread stays free. Debounces by 600ms.
 */
function useServerPdfUrl(
  data: CVData | null,
  template: string,
  enabled: boolean,
  originalData?: CVData | null,
  sideBySide?: boolean
) {
  const [attempt, setAttempt] = useState(0);
  const [url, setUrl] = useState<string | null>(null);
  // Inputs of the last request that settled (success or failure). "Loading"
  // is derived from it instead of being set synchronously inside the effect.
  const [settled, setSettled] = useState<{
    attempt: number;
    data: CVData | null;
    template: string;
    originalData?: CVData | null;
    sideBySide?: boolean;
  } | null>(null);
  const prevUrlRef = useRef<string | null>(null);

  useEffect(() => {
    // Disabled: nothing to fetch. The last blob URL is kept (revoked when it
    // is replaced or on unmount) so re-enabling shows it while refreshing.
    if (!enabled || !data) return;

    let cancelled = false;
    const inputs = { data, template, originalData, sideBySide, attempt };

    const timer = setTimeout(async () => {
      try {
        const res = await fetch("/api/render-pdf", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(inputs),
        });
        if (cancelled) return;
        if (!res.ok) throw new Error(`Server returned ${res.status}`);
        const blob = await res.blob();
        if (cancelled) return;
        if (prevUrlRef.current) URL.revokeObjectURL(prevUrlRef.current);
        const newUrl = URL.createObjectURL(blob);
        prevUrlRef.current = newUrl;
        setUrl(newUrl);
      } catch (err) {
        if (!cancelled) setUrl(null);
        console.error("Server PDF generation failed:", err);
      } finally {
        if (!cancelled) setSettled(inputs);
      }
    }, 600);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [enabled, data, template, originalData, sideBySide, attempt]);

  useEffect(() => {
    return () => {
      if (prevUrlRef.current) URL.revokeObjectURL(prevUrlRef.current);
    };
  }, []);

  const active = enabled && !!data;
  const pending =
    !settled || settled.attempt !== attempt ||
    settled.data !== data ||
    settled.template !== template ||
    settled.originalData !== originalData ||
    settled.sideBySide !== sideBySide;
  return { url: active ? url : null, loading: active && pending, retry: () => setAttempt(n => n + 1) };
}

export default function CVPreview({
  data,
  onChange,
  originalData,
  template,
  onTemplateChange,
  isAdapting = false,
  versions = [],
  mainProfileId = null,
  currentProfileId = null,
  onVersionChange,
  onDeleteVersion,
  onReplaceAssistant,
  onOpenATS,
  atsButtonShine = false,
  onTranslate,
  onImportSample,
  statusSlot,
  revisions,
  documentKey,
  onExport,
}: CVPreviewProps) {
  const t = useTranslations("CVPreview");
  const ti = useTranslations("CVImport");
  const [commandHost, setCommandHost] = useState<HTMLDivElement | null>(null);
  const [sideBySide, setSideBySide] = useState(false);
  const [mode, setMode] = useState<"canvas" | "pdf">("canvas");
  // First export ticks the "Getting started" card on Home.
  const exported = useCallback((file: File) => { markExported(); onExport?.(file); }, [onExport]);
  const [pendingPdf, setPendingPdf] = useState<{ blob: Blob; filename: string; pages: number; onExport?: (file: File) => void } | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);
  const [exportError, setExportError] = useState<ExportFailure | null>(null);
  const [isDownloadingDocx, setIsDownloadingDocx] = useState(false);
  // Word / TXT preview (same projection as the files), opened from Export.
  const [textPreview, setTextPreview] = useState<TextExportFormat | null>(null);
  // ATS check of the exported PDF (its text layer, as a parser reads it).
  const [pdfCheckOpen, setPdfCheckOpen] = useState(false);
  const [confirmDeleteVersion, setConfirmDeleteVersion] = useState(false);
  const mounted = useSyncExternalStore(emptySubscribe, () => true, () => false);

  // Le CV affiché est-il une adaptation supprimable (≠ CV principal) ?
  const selectedVersionId = currentProfileId ?? mainProfileId;
  const isAdaptedVersion = !!currentProfileId && currentProfileId !== mainProfileId;
  const selectedVersionName = stripHtml(versions.find((v) => v.id === currentProfileId)?.name ?? "");

  // Older profiles open in the default collection template.
  const tpl = normalizeTemplate(template);
  const TEMPLATE_OPTIONS = TEMPLATES.map((tp) => ({ id: tp.id, label: t(`template_${tp.id}`) }));
  const handleCanvasChange = (newData: CVData, docKey?: string) => {
    if (onChange) onChange(newData, docKey);
  };

  // Server-side PDF generation. Un contenu qui déborde reste exportable :
  // la bannière du canvas propose de le faire tenir, sans bloquer.
  const isPdf = mode === "pdf";
  const needsOriginalPdf = sideBySide && !!originalData;
  // Positions pas encore mesurées par le canvas (effacées après un import, une
  // adaptation IA, un changement de modèle) : voir le canvas caché plus bas.
  const needsLayout = Object.keys(data.layout?.absolutePositions ?? {}).length === 0;

  const { url: originalUrl, loading: originalLoading, retry: originalRetry } = useServerPdfUrl(
    originalData ?? null, template, needsOriginalPdf
  );
  const { url: adaptedUrl, loading: adaptedLoading, retry: adaptedRetry } = useServerPdfUrl(
    data, template, isPdf, originalData, sideBySide
  );

  const handleDownload = useCallback(async () => {
    setIsDownloading(true);
    setExportError(null);
    try {
      const { blob, pages } = await renderCvPdf(data, template);
      const filename = `${safeFileName(["CV", data.personalInfo.name, data.personalInfo.role])}.pdf`;
      if (pages > 1) setPendingPdf({ blob, filename, pages, onExport: exported });
      else downloadFile(blob, filename, exported);
    } catch (err) {
      setExportError(exportFailure("pdf", err));
    } finally {
      setIsDownloading(false);
    }
  }, [data, template, exported]);

  // DOCX (une colonne, ordre de lecture) généré côté serveur par /api/render-docx.
  const handleDownloadDocx = useCallback(async () => {
    setIsDownloadingDocx(true);
    setExportError(null);
    try {
      const res = await fetch("/api/render-docx", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data, template }),
      });
      if (!res.ok) throw await readApiError(res);
      const blob = await res.blob();
      if (blob.size === 0) throw new ApiError("render_failed");
      downloadFile(blob, `${safeFileName(["CV", data.personalInfo.name, data.personalInfo.role])}.docx`, exported);
    } catch (err) {
      setExportError(exportFailure("docx", err));
    } finally {
      setIsDownloadingDocx(false);
    }
  }, [data, template, exported]);

  const handleDownloadText = useCallback(() => {
    setExportError(null);
    try {
      // BOM UTF-8 : les accents s'affichent correctement dans le Bloc-notes Windows.
      const blob = new Blob(["﻿", cvToPlainText(data)], { type: "text/plain;charset=utf-8" });
      downloadFile(blob, `${safeFileName(["CV", data.personalInfo.name, data.personalInfo.role])}.txt`, exported);
    } catch (err) {
      setExportError(exportFailure("txt", err));
    }
  }, [data, exported]);

  return (
    <div className="@container flex min-h-0 min-w-0 flex-col flex-1 h-full w-full">
      <ExportPreviewDialog
        open={textPreview !== null}
        onOpenChange={(open) => { if (!open) setTextPreview(null); }}
        data={data}
        format={textPreview ?? "docx"}
        onFormatChange={setTextPreview}
        busy={isDownloadingDocx}
        onDownload={(format) => (format === "docx" ? handleDownloadDocx() : handleDownloadText())}
      />
      <PdfAtsCheckDialog
        open={pdfCheckOpen}
        onOpenChange={setPdfCheckOpen}
        data={data}
        template={template}
        onDownload={(blob) => downloadFile(blob, `${safeFileName(["CV", data.personalInfo.name, data.personalInfo.role])}.pdf`, exported)}
      />
      <AlertDialog open={!!pendingPdf} onOpenChange={open => { if (!open) setPendingPdf(null); }}>
        <AlertDialogContent>
          <AlertDialogTitle>{t("pdf_pages_title", { count: pendingPdf?.pages ?? 0 })}</AlertDialogTitle>
          <AlertDialogDescription>{t("pdf_pages_help")}</AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => { setSideBySide(false); setMode("canvas"); }}>{t("pdf_pages_edit")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => pendingPdf && downloadFile(pendingPdf.blob, pendingPdf.filename, pendingPdf.onExport)}>
              {t("pdf_pages_download", { count: pendingPdf?.pages ?? 0 })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {/* Confirmation de suppression d'un CV adapté (thème de l'app) */}
      <ConfirmDialog
        open={confirmDeleteVersion}
        onOpenChange={setConfirmDeleteVersion}
        destructive
        title={t("delete_version_title")}
        description={t("delete_version_desc", { name: selectedVersionName })}
        cancelLabel={t("cancel")}
        confirmLabel={t("delete")}
        onConfirm={() => {
          setConfirmDeleteVersion(false);
          if (currentProfileId && onDeleteVersion) onDeleteVersion(currentProfileId);
        }}
      />

      {/* Document command row: one stable line (never wraps), grouped by
          purpose. Narrow widths shorten labels instead of wrapping. */}
      <DocumentCommandBar label={t("mode_label")}>
          <div data-tour="cv-controls" className="@container flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto scrollbar-thin p-0.5">
            {/* Editing on the canvas, or the final PDF */}
            <DocumentModeControl value={mode} onChange={setMode} label={t("mode_label")}
              editor={{ value: "canvas", label: t("mode_canvas") }} preview={{ value: "pdf", label: t("mode_pdf") }} />

            {originalData && (
              <Button
                variant="ghost"
                onClick={() => setSideBySide(!sideBySide)}
                className={cn(CONTROL, "px-2.5", sideBySide && "bg-selected text-foreground")}
                size="sm"
                aria-pressed={sideBySide}
                title={sideBySide ? t("view_single") : t("view_side")}
              >
                <LayoutPanelLeft size={13} />
                <span className="@max-5xl:sr-only">{sideBySide ? t("view_single") : t("view_side")}</span>
              </Button>
            )}

            <ControlDivider />

            {/* Layout: template and page size */}
            <Select value={tpl} onValueChange={(val) => val && onTemplateChange(val)}>
              <SelectTrigger className={cn(SELECT_TRIGGER, "w-[140px] @max-4xl:w-[112px]")} title={t("label_template")} aria-label={t("label_template")}>
                <LayoutTemplate size={13} className="shrink-0 text-muted-foreground" />
                <SelectValue>{t(`template_${tpl}`)}</SelectValue>
              </SelectTrigger>
              <SelectContent className="p-1 w-[min(360px,94vw)]" alignItemWithTrigger={false}>
                <SelectGroup className="grid grid-cols-3 gap-1">
                  {TEMPLATE_OPTIONS.map((opt) => (
                    <SelectItem
                      key={opt.id}
                      value={opt.id}
                      className="cursor-pointer text-xs pr-2"
                    >
                      <div className="flex w-full min-w-0 flex-col items-center gap-1">
                        <TemplateThumbnail templateId={opt.id} className="!h-auto !w-full max-w-24 rounded-sm shadow-sm" />
                        <span className="w-full truncate text-center">{opt.label}</span>
                        <span className="text-center text-xs leading-tight text-muted-foreground">{t(`use_${opt.id}`)}</span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>


            {mainProfileId && onVersionChange && (
              <>
                <ControlDivider />
                {/* Versions: locked while an AI adaptation is writing one. */}
                <Select
                  value={selectedVersionId ?? undefined}
                  onValueChange={(id) => id && onVersionChange(id)}
                  disabled={isAdapting}
                >
                  <SelectTrigger className={cn(SELECT_TRIGGER, "w-[188px] @max-6xl:w-[148px] @max-3xl:w-[112px]")} title={t("label_version")} aria-label={t("label_version")}>
                    <History size={13} className="shrink-0 text-muted-foreground" />
                    {/* Explicit label: without it Base UI shows the raw value (the version id). */}
                    <SelectValue>
                      <span className="truncate">{selectedVersionId === mainProfileId ? t("version_main") : selectedVersionName}</span>
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent className="p-1">
                    <SelectGroup>
                      <SelectItem value={mainProfileId} className="cursor-pointer text-xs">
                        <MarqueeText text={t("version_main")} />
                      </SelectItem>
                      {versions.map((v) => (
                        <SelectItem key={v.id} value={v.id} className="cursor-pointer text-xs">
                          <MarqueeText text={stripHtml(v.name)} />
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
                {isAdaptedVersion && onDeleteVersion && (
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => setConfirmDeleteVersion(true)}
                    disabled={isAdapting}
                    className="size-8 shrink-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    title={t("delete_version_tooltip")}
                    aria-label={t("delete_version_tooltip")}
                  >
                    <Trash2 size={15} />
                  </Button>
                )}
              </>
            )}

            {revisions && (
              <RevisionsMenu
                documentId={currentProfileId}
                savedDocumentId={revisions.savedDocumentId}
                data={data}
                template={template}
                scopeLabel={`${selectedVersionId === mainProfileId || !selectedVersionName ? t("version_main") : selectedVersionName} · ${cvLanguage(data).toUpperCase()}`}
                onRestore={revisions.onRestore}
                disabled={isAdapting}
              />
            )}

            {onOpenATS && (
              <Button
                variant="outline"
                size="sm"
                onClick={onOpenATS}
                className={cn(CONTROL, "relative px-2.5")}
                title={atsButtonShine ? `${t("ats_button_tooltip")} · ${t("ats_not_checked")}` : t("ats_button_tooltip")}
              >
                <ShieldCheck size={14} />
                {/* One of the three first-CV actions (edit, compare, export): labelled down to narrow windows. */}
                <span className="@max-3xl:sr-only">{t("ats_button")}</span>
                {/* Not audited yet for this version: a quiet mark, no animation. */}
                {atsButtonShine && <span className="size-1.5 rounded-full bg-primary" aria-hidden />}
              </Button>
            )}
          </div>

          <div data-canvas-commands ref={setCommandHost} className="empty:hidden" />
          {mounted && (
            <div className="ml-auto flex shrink-0 items-center gap-2">
              {onTranslate && (
                <Button variant="outline" size="sm" onClick={onTranslate} aria-label={ti("translate_import")}>
                  <Languages size={14} />
                  <span className="@max-3xl:sr-only">{ti("translate_import")}</span>
                </Button>
              )}
              {/* Sample CV: a quiet link that opens the import */}
              {onImportSample && (
                <button
                  type="button"
                  data-tour="import-cv"
                  onClick={onImportSample}
                  title={ti("sample_banner_text")}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <Info size={13} className="shrink-0" />
                  <span className="@max-[1400px]:hidden">{ti("sample_chip_label")} ·</span>
                  <span className="font-semibold text-primary @max-3xl:sr-only">{ti("sample_chip_cta")}</span>
                </button>
              )}
              {exportError && (
                <ExportErrorNotice
                  failure={exportError}
                  onRetry={exportError.format === "pdf" ? handleDownload : exportError.format === "docx" ? handleDownloadDocx : handleDownloadText}
                  onDismiss={() => setExportError(null)}
                />
              )}
              {/* One export: PDF (full layout), Word (one column) and plain text. */}
              <span data-tour="export" className="inline-flex">
                <DownloadMenu
                  label={t("download_menu")}
                  busyLabel={t("downloading")}
                  formats={[
                    { id: "pdf", label: "PDF", description: t("format_pdf_desc"), onSelect: handleDownload, busy: isDownloading },
                    { id: "docx", label: "DOCX", description: t("format_docx_desc"), onSelect: handleDownloadDocx, busy: isDownloadingDocx },
                    { id: "txt", label: "TXT", description: t("format_txt_desc"), onSelect: handleDownloadText },
                    { id: "preview", label: t("format_preview_badge"), description: t("format_preview_desc"), onSelect: () => setTextPreview("docx") },
                    { id: "ats", label: t("format_ats_badge"), description: t("format_ats_desc"), onSelect: () => setPdfCheckOpen(true) },
                  ]}
                />
              </span>
            </div>
          )}
      </DocumentCommandBar>

      {/* Operation status: a strip under the command row while it has something to say */}
      {statusSlot}

      {/* Preview Viewers (Canvas vs PDF) */}
      <div className="flex-1 flex flex-col overflow-hidden min-h-0 relative">
        {/* The document stays readable and editable during an AI operation:
            edits made meanwhile are protected by the conflict guard. */}
        <div className="flex-1 flex flex-col overflow-hidden min-h-0">
          {mounted && mode === "canvas" && (
            <div className="flex-1 flex flex-col divide-y divide-divider overflow-hidden min-h-0 @3xl:flex-row @3xl:divide-x @3xl:divide-y-0">
              {originalData && sideBySide ? (
                <>
                  <div className="flex-1 flex flex-col gap-2 min-h-0 min-w-0">
                    <div className="pt-2 text-xs font-medium text-muted-foreground text-center">
                      {t("cv_original")}
                    </div>
                    <PdfIframe url={originalUrl} loading={originalLoading} retry={originalRetry} />
                  </div>

                  <div className="flex-1 flex flex-col gap-2 min-h-0 min-w-0">
                    <div className="pt-2 text-xs font-medium text-success text-center shrink-0">
                      {t("cv_adapted_visual")}
                    </div>
                    <div className="flex-1 overflow-hidden min-h-0 flex flex-col">
                      <CVInteractiveCanvas
                        commandHost={commandHost}
                        onReplaceAssistant={onReplaceAssistant}
                        data={data}
                        onChange={handleCanvasChange}
                        documentKey={documentKey}
                        template={template}
                        originalData={originalData}
                      />
                    </div>
                  </div>
                </>
              ) : (
                <div className="flex-1 overflow-hidden min-h-0 flex flex-col">
                  <CVInteractiveCanvas
                    commandHost={commandHost}
                    onReplaceAssistant={onReplaceAssistant}
                    data={data}
                    onChange={handleCanvasChange}
                    documentKey={documentKey}
                    template={template}
                    originalData={originalData}
                  />
                </div>
              )}
            </div>
          )}

          {/* Mise en page à recalculer (CV importé, adapté, modèle changé…) alors
              que l'aperçu PDF est affiché : c'est le canvas qui mesure les
              hauteurs réelles et écrit les positions. Sans lui, le PDF tombait
              sur les positions ESTIMÉES (sections qui se chevauchent). On le
              monte donc, invisible, le temps de ce calcul. */}
          {mounted && mode === "pdf" && needsLayout && (
            <div aria-hidden className="pointer-events-none invisible absolute inset-0 -z-10 overflow-hidden">
              <CVInteractiveCanvas
                commandHost={commandHost}
                onReplaceAssistant={onReplaceAssistant}
                data={data}
                onChange={handleCanvasChange}
                documentKey={documentKey}
                template={template}
              />
            </div>
          )}

          {mounted && mode === "pdf" && (
            <div className="flex-1 flex flex-col divide-y divide-divider overflow-hidden min-h-0 @3xl:flex-row @3xl:divide-x @3xl:divide-y-0">
              {originalData && sideBySide && (
                <div className="flex-1 flex flex-col gap-2 min-h-0 min-w-0">
                  <div className="pt-2 text-xs font-medium text-muted-foreground text-center">
                    {t("cv_original")}
                  </div>
                  <PdfIframe url={originalUrl} loading={originalLoading} retry={originalRetry} />
                </div>
              )}

              <div className="flex-1 flex flex-col gap-2 min-h-0 min-w-0">
                {originalData && sideBySide && (
                  <div className="pt-2 text-xs font-medium text-success text-center">
                    {t("cv_adapted_highlighted")}
                  </div>
                )}
                <PdfIframe url={adaptedUrl} loading={adaptedLoading} retry={adaptedRetry} />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Libellé qui défile au survol quand il dépasse de son conteneur. Le décalage
 * exact est mesuré (scrollWidth − clientWidth) → aucun mouvement si le texte
 * tient déjà ; vitesse constante (~45 px/s) pour les noms longs. L'animation est
 * pilotée par CSS via `:hover` du SelectItem parent (cf. globals.css).
 */
function MarqueeText({ text }: { text: string }) {
  const wrapRef = useRef<HTMLSpanElement>(null);
  const innerRef = useRef<HTMLSpanElement>(null);
  const [shift, setShift] = useState(0);

  useEffect(() => {
    const wrap = wrapRef.current;
    const inner = innerRef.current;
    if (!wrap || !inner) return;
    const overflow = inner.scrollWidth - wrap.clientWidth;
    setShift(overflow > 1 ? overflow : 0);
  }, [text]);

  const duration = Math.max(1.5, shift / 45);

  // Largeur FIXE (le SelectItem fait 210px : −pl-2 −pr-8 ≈ 168px utiles). Sans
  // borne, le parent `ItemText` (shrink-0 + whitespace-nowrap) s'étire au texte
  // complet → aucun débordement détecté → le marquee ne bougerait jamais.
  return (
    <span ref={wrapRef} className="block w-[168px] overflow-hidden whitespace-nowrap">
      <span
        ref={innerRef}
        className="marquee-track inline-block whitespace-nowrap"
        style={{ "--marquee-shift": `-${shift}px`, "--marquee-dur": `${duration}s` } as React.CSSProperties}
      >
        {text}
      </span>
    </span>
  );
}

function PdfIframe({ url, loading, retry }: ReturnType<typeof useServerPdfUrl>) {
  const [loaded, setLoaded] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const error = !loading && (!url || failed === url);
  const tu = useTranslations("UI");
  const t = useTranslations("CVPreview");
  return (
    <div className="flex-1 overflow-hidden bg-workspace min-h-0 relative">
      {error ? (
        <div role="alert" className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-workspace text-sm">
          <p>{t("preview_failed")}</p>
          <Button variant="outline" onClick={retry}>{t("preview_retry")}</Button>
        </div>
      ) : (loading || loaded !== url) && (
        <div role="status" className="absolute inset-0 flex items-center justify-center gap-2 z-10 bg-workspace">
          <Spinner size={14} className="text-primary" />
          <span className="text-xs text-muted-foreground">{t("generating_pdf")}</span>
        </div>
      )}
      {url && (
        <iframe
          key={url}
          onLoad={() => setLoaded(url)}
          onError={() => setFailed(url)}
          src={url}
          className="w-full h-full border-none"
          title={tu("pdf_preview")}
        />
      )}
    </div>
  );
}

/** Hauteur et surface communes des contrôles de la barre du CV. */
const CONTROL = "h-8 gap-1.5 rounded-lg text-xs shrink-0";
const SELECT_TRIGGER = "h-8 rounded-md border border-divider bg-transparent hover:bg-muted transition-colors text-xs gap-1.5 shrink-0";

/** Séparateur vertical entre les groupes de contrôles. */
function ControlDivider() {
  return <div className="mx-0.5 h-5 w-px shrink-0 bg-divider" aria-hidden />;
}

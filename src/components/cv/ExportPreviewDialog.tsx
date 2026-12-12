"use client";

import { useMemo, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { CVData } from "@/types/cv";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Download } from "@/components/icons";
import { buildExportModel, type ExportOmission } from "@/lib/cv-export-model";
import { cvToPlainText, cvToTextParts } from "@/lib/cv-text";
import { SegmentedControl } from "@/components/ui/segmented-control";

export type TextExportFormat = "docx" | "txt";

interface ExportPreviewDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The CV as it is now (version and language of the open document). */
  data: CVData;
  format: TextExportFormat;
  onFormatChange: (format: TextExportFormat) => void;
  onDownload: (format: TextExportFormat) => void;
  busy?: boolean;
}

/** Visible elements a one-column text file cannot carry, counted by kind and page. */
function groupOmissions(items: ExportOmission[]) {
  const groups = new Map<string, { kind: ExportOmission["kind"]; page: number; count: number }>();
  for (const it of items) {
    const key = `${it.kind}:${it.page}`;
    const g = groups.get(key) ?? { kind: it.kind, page: it.page, count: 0 };
    g.count++;
    groups.set(key, g);
  }
  return [...groups.values()];
}

/**
 * Preview of the Word and TXT exports. It reads the same projection as the
 * files (`buildExportModel` → `cvToTextParts` / `cvToPlainText`): what is shown
 * is what is downloaded. Hidden content is never listed; visible elements that
 * these formats cannot carry (shapes, images, photo) are.
 */
export function ExportPreviewDialog({ open, onOpenChange, data, format, onFormatChange, onDownload, busy }: ExportPreviewDialogProps) {
  const t = useTranslations("ExportPreview");
  const model = useMemo(() => buildExportModel(data), [data]);
  const parts = useMemo(() => cvToTextParts(data, model), [data, model]);
  const plain = useMemo(() => (format === "txt" ? cvToPlainText(data) : ""), [data, format]);
  const omitted = useMemo(() => groupOmissions(model.omitted), [model]);

  return (
    <ExportPreviewFrame open={open} onOpenChange={onOpenChange} format={format} onFormatChange={onFormatChange}
      onDownload={onDownload} busy={busy} notice={omitted.length > 0 ? (
            <div role="note" className="rounded-md border border-warning/30 bg-warning/5 px-3 py-2 text-[11px] leading-relaxed text-foreground">
              <span className="font-semibold">{t("omitted_title")}</span>{" "}
              {omitted
                .map((g) => t("omitted_item", { count: g.count, kind: t(`kind_${g.kind}`), page: g.page + 1 }))
                .join(", ")}
              .
            </div>
          ) : (
            <p className="text-[11px] text-muted-foreground">{t("omitted_none")}</p>
          )}>
{format === "txt" ? (
            <pre className="whitespace-pre-wrap break-words p-4 font-mono text-[11px] leading-relaxed">{plain}</pre>
          ) : (
            <div className="space-y-3 p-5 font-serif text-[12px] leading-snug">
              {parts.map((part) =>
                part.kind === "header" ? (
                  <div key={part.id} className="space-y-0.5">
                    {part.body.split("\n").map((line, i) => (
                      <p key={i} className={i === 0 ? "text-lg font-bold" : "text-zinc-600"}>{line}</p>
                    ))}
                  </div>
                ) : (
                  <section key={part.id} className="space-y-1">
                    {part.title && <h3 className="border-b border-zinc-300 pb-0.5 text-[13px] font-bold uppercase tracking-wide">{part.title}</h3>}
                    <p className="whitespace-pre-wrap">{part.body}</p>
                  </section>
                ),
              )}
            </div>
          )}
    </ExportPreviewFrame>
  );
}

export function ExportPreviewFrame({ open, onOpenChange, format, onFormatChange, onDownload, busy, description, notice, children }:
  Pick<ExportPreviewDialogProps, "open" | "onOpenChange" | "format" | "onFormatChange" | "onDownload" | "busy"> & {
    description?: string; notice?: ReactNode; children: ReactNode;
}) {
  const t = useTranslations("ExportPreview");
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="max-h-[90dvh] max-w-2xl grid-rows-[auto_auto_minmax(0,1fr)_auto] overflow-hidden">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-base">{t("title")}</AlertDialogTitle>
          <AlertDialogDescription>{description ?? t("description")}</AlertDialogDescription>
        </AlertDialogHeader>
        <div className="flex flex-col items-start gap-2">
          <SegmentedControl value={format} onChange={onFormatChange} aria-label={t("format_label")} options={[
            { value: "docx", label: t("tab_docx") }, { value: "txt", label: t("tab_txt") },
          ]} />
          {notice}
        </div>
        <div tabIndex={0} role="region" aria-label={format === "docx" ? t("tab_docx") : t("tab_txt")}
          className="min-h-0 overflow-auto rounded-md border border-divider bg-white text-zinc-900 focus-visible:outline-focus">
          {children}
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("close")}</AlertDialogCancel>
          <Button className="h-8 px-3 text-xs" disabled={busy} onClick={() => onDownload(format)}>
            <Download />
            {format === "docx" ? t("download_docx") : t("download_txt")}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

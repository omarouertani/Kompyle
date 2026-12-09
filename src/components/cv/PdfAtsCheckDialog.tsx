"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import type { CVData } from "@/types/cv";
import type { ContactCheck, PdfIssue } from "@/lib/ats/pdf-check";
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
import { Spinner } from "@/components/ui/motion";
import { AlertTriangle, Check, CheckCircle2, Copy, Download, RotateCcw, X } from "@/components/icons";
import { usePdfAtsCheck } from "@/hooks/use-pdf-ats-check";
import { copyText } from "@/lib/clipboard";
import { cn } from "@/lib/utils";
import { ExportErrorNotice } from "./ExportErrorNotice";

interface PdfAtsCheckDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The CV as it is exported now. */
  data: CVData;
  template: string;
  /** Downloads the checked file (the very bytes that were read). */
  onDownload?: (blob: Blob) => void;
}

const SEVERITY_COLOR: Record<PdfIssue["severity"], string> = {
  error: "var(--ats-poor)",
  warning: "var(--ats-warning)",
};

const CONTACT_ICON: Record<ContactCheck["status"], { icon: typeof Check; color: string }> = {
  found: { icon: Check, color: "var(--ats-excellent)" },
  split: { icon: AlertTriangle, color: "var(--ats-warning)" },
  link_only: { icon: AlertTriangle, color: "var(--ats-warning)" },
  missing: { icon: X, color: "var(--ats-poor)" },
};

/**
 * ATS check of the final PDF: the text layer of the exported file, in file
 * order (and line by line when a page has columns), with the problems a
 * parser would detectably hit. The data checks of the ATS view judge the
 * content; this judges the file that is sent.
 */
export function PdfAtsCheckDialog({ open, onOpenChange, data, template, onDownload }: PdfAtsCheckDialogProps) {
  const t = useTranslations("PdfAtsCheck");
  const { state, run, cancel } = usePdfAtsCheck();
  const [view, setView] = useState<"file" | "rows">("file");

  useEffect(() => {
    if (open) void run(data, template);
    else cancel();
  }, [open, data, template, run, cancel]);

  const report = state.status === "success" ? state.report : null;
  const shownText = report ? (view === "rows" && report.rowText ? report.rowText : report.text) : "";
  const errors = report?.issues.filter((i) => i.severity === "error").length ?? 0;
  const warnings = (report?.issues.length ?? 0) - errors;

  const field = (f: string) => t(`field_${f}`);
  const issueDetail = (issue: PdfIssue) => {
    const values = issue.values ?? [];
    const contact = issue.id.startsWith("contact_");
    return t(`issue_${issue.id}_detail`, {
      values: (contact ? values.map(field) : values.map((v) => `« ${v} »`)).join(", "),
      count: issue.count ?? values.length,
      pages: issue.pages?.length ?? 0,
      list: issue.pages?.join(", ") ?? "",
    });
  };

  const copy = async () => {
    if (await copyText(shownText)) toast.success(t("copied"));
    else toast.error(t("copy_failed"));
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="max-w-3xl max-h-[90vh] grid-rows-[auto_1fr_auto] overflow-hidden">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-base">{t("title")}</AlertDialogTitle>
          <AlertDialogDescription>{t("description")}</AlertDialogDescription>
        </AlertDialogHeader>

        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto pr-1" aria-busy={state.status === "loading"}>
          {state.status === "loading" && (
            <p role="status" className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
              <Spinner size={14} />
              {t("loading")}
            </p>
          )}

          {state.status === "error" && (
            <ExportErrorNotice
              failure={state.failure}
              onRetry={() => void run(data, template, { force: true })}
              onDismiss={() => onOpenChange(false)}
              className="flex min-w-0 items-center gap-1.5 rounded-md border border-destructive/30 px-3 py-2 text-xs font-medium text-destructive"
            />
          )}

          {report && (
            <>
              {/* Verdict */}
              <div className="flex flex-col gap-1">
                <p role="status" className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  {report.issues.length === 0 ? (
                    <CheckCircle2 size={16} style={{ color: "var(--ats-excellent)" }} aria-hidden />
                  ) : (
                    <AlertTriangle size={16} style={{ color: SEVERITY_COLOR[errors ? "error" : "warning"] }} aria-hidden />
                  )}
                  {report.issues.length === 0
                    ? t("summary_ok")
                    : [errors ? t("summary_errors", { count: errors }) : "", warnings ? t("summary_warnings", { count: warnings }) : ""]
                        .filter(Boolean)
                        .join(" · ")}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t("meta", {
                    pages: report.pageCount,
                    chars: report.text.replace(/\s/g, "").length,
                    found: report.coverage.found,
                    total: report.coverage.total,
                  })}
                </p>
              </div>

              {report.issues.length > 0 && (
                <section aria-labelledby="pdf-ats-issues" className="flex flex-col gap-2">
                  <h3 id="pdf-ats-issues" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {t("issues_title")}
                  </h3>
                  <ul className="divide-y divide-divider rounded-md border border-divider">
                    {report.issues.map((issue) => (
                      <li key={`${issue.id}-${issue.severity}`} className="flex gap-2.5 px-3 py-2.5">
                        <span aria-hidden className="mt-1.5 size-1.5 shrink-0 rounded-full" style={{ backgroundColor: SEVERITY_COLOR[issue.severity] }} />
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-foreground">
                            {t(`issue_${issue.id}_title`)}
                            <span className="sr-only"> ({t(`severity_${issue.severity}`)})</span>
                          </p>
                          <p className="text-xs leading-relaxed text-muted-foreground text-pretty">{issueDetail(issue)}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {report.contacts.length > 0 && (
                <section aria-labelledby="pdf-ats-contacts" className="flex flex-col gap-2">
                  <h3 id="pdf-ats-contacts" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {t("contacts_title")}
                  </h3>
                  <ul className="flex flex-wrap gap-1.5">
                    {report.contacts.map((c) => {
                      const { icon: Icon, color } = CONTACT_ICON[c.status];
                      return (
                        <li key={c.field} title={c.value} className="inline-flex items-center gap-1.5 rounded-md border border-border px-2 py-1 text-xs text-foreground">
                          <Icon size={12} style={{ color }} aria-hidden />
                          {field(c.field)}
                          <span className="text-muted-foreground">· {t(`status_${c.status}`)}</span>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}

              <section aria-labelledby="pdf-ats-text" className="flex min-h-0 flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 id="pdf-ats-text" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t("text_title")}</h3>
                  {report.rowText && (
                    <div role="tablist" aria-label={t("text_title")} className="inline-flex rounded-lg border border-divider p-0.5">
                      {(["file", "rows"] as const).map((v) => (
                        <button
                          key={v}
                          type="button"
                          role="tab"
                          aria-selected={view === v}
                          aria-controls="pdf-ats-text-panel"
                          onClick={() => setView(v)}
                          className={cn(
                            "h-6 rounded-md px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            view === v ? "bg-selected text-foreground" : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {t(`tab_${v}`)}
                        </button>
                      ))}
                    </div>
                  )}
                  <Button variant="ghost" size="sm" className="ml-auto h-7 gap-1.5 px-2 text-xs" onClick={() => void copy()} disabled={!shownText}>
                    <Copy size={13} />
                    {t("copy")}
                  </Button>
                </div>
                <p className="text-[11px] text-muted-foreground">{view === "rows" && report.rowText ? t("tab_rows_help") : t("tab_file_help")}</p>
                <pre
                  id="pdf-ats-text-panel"
                  role={report.rowText ? "tabpanel" : undefined}
                  tabIndex={0}
                  className="max-h-80 min-h-24 overflow-auto whitespace-pre-wrap break-words rounded-md border border-divider bg-white p-4 font-mono text-[11px] leading-relaxed text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {shownText || t("text_empty")}
                </pre>
              </section>
            </>
          )}
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel>{t("close")}</AlertDialogCancel>
          <Button
            variant="outline"
            className="h-8 gap-1.5 px-3 text-xs"
            disabled={state.status === "loading"}
            onClick={() => void run(data, template, { force: true })}
          >
            <RotateCcw size={13} />
            {t("rerun")}
          </Button>
          {onDownload && (
            <Button className="h-8 gap-1.5 px-3 text-xs" disabled={state.status !== "success"} onClick={() => state.status === "success" && onDownload(state.blob)}>
              <Download />
              {t("download")}
            </Button>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

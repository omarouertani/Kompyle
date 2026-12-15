"use client";

import { SidebarPanel, useSidebarHost } from "@/components/workspace/Sidebar";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowLeft, Check, ChevronRight, ClipboardPaste, FileText, FileUp, RotateCcw, ScanText, ShieldCheck } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { OperationStatus, type OperationState } from "@/components/ui/operation-status";
import { cn } from "@/lib/utils";
import { useCVImport, type ImportPhase } from "@/hooks/use-cv-import";
import { IMPORT_ACCEPT } from "@/lib/cv-import/limits";
import type { ImportedCV } from "@/lib/cv-import/schema";
import { PageStrip, ScanEditor, type ImportAI } from "./ScanReview";
import { ImportReview } from "./ImportReview";

export type ImportTarget = { mode: "replace" } | { mode: "new"; profileName: string };

interface CVImportViewProps {
  backLabel: string;
  /** Back to the document (the import draft is forgotten). */
  onClose: () => void;
  /** File dropped on the window: read (locally) as soon as the view opens. */
  initialFile?: File[] | null;
  ai: ImportAI;
  onSettings: () => void;
  /** A new profile can be created (database available). */
  canCreateProfile: boolean;
  /** true once applied; otherwise the localized reason, shown here (the review and its choices are kept). */
  onApply: (cv: ImportedCV, target: ImportTarget, pageCount?: number) => Promise<true | string> | true | string;
}

/** The import's real phases, as the stepper shows them (driven by useCVImport). */
const STEPS: { id: string; phases: ImportPhase[] }[] = [
  { id: "source", phases: ["choose", "reading", "ready"] },
  { id: "analysis", phases: ["analyzing"] },
  { id: "review", phases: ["review"] },
];


/** File format shown in the compact file row (from the extension). */
function formatOf(fileName: string | undefined): string | null {
  const ext = fileName?.split(".").pop();
  return ext && ext !== fileName ? ext.toUpperCase() : null;
}

/** Lit et structure le CV sur cet appareil avant de le présenter à la vérification. */
export function CVImportView({ backLabel, onClose, initialFile, ai, onSettings, canCreateProfile, onApply }: CVImportViewProps) {
  const sidebar = useSidebarHost("import");
  const t = useTranslations("CVImport");
  const tw = useTranslations("Workspace");
  const tOp = useTranslations("Operation");
  const [applyError, setApplyError] = useState<string | null>(null);
  const imp = useCVImport();
  const { readFile } = imp;
  const [source, setSource] = useState<"file" | "paste">("file");
  const [pasted, setPasted] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [applying, setApplying] = useState(false);
  /** The user stopped waiting for the last analysis (shown until the next action). */
  const [cancelled, setCancelled] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  // File dropped on the window: read (locally) when the view opens.
  useEffect(() => {
    if (initialFile) void readFile(initialFile);
  }, [initialFile, readFile]);

  useEffect(() => {
    if (imp.phase !== "choose") return;
    const paste = (event: ClipboardEvent) => {
      const files = Array.from(event.clipboardData?.files ?? []).filter(file => file.type.startsWith("image/"));
      if (files.length) {
        event.preventDefault();
        setCancelled(false);
        void readFile(files);
      }
    };
    window.addEventListener("paste", paste);
    return () => window.removeEventListener("paste", paste);
  }, [imp.phase, readFile]);

  // Focus moves into the view when it opens (the caller returns it on close).
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const restart = () => {
    imp.reset();
    setPasted("");
    setCancelled(false);
  };

  const apply = async (cv: ImportedCV, target: ImportTarget) => {
    setApplying(true);
    setApplyError(null);
    try {
      const ok = await onApply(cv, target, imp.source?.pageCount);
      if (ok !== true) setApplyError(ok);
    } finally {
      setApplying(false);
    }
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);
    const file = Array.from(e.dataTransfer.files);
    if (file.length && !applying && imp.phase === "choose") {
      setCancelled(false);
      void imp.readFile(file);
    }
  };

  const stepIndex = STEPS.findIndex((s) => s.phases.includes(imp.phase));

  // One status for the operation in progress (the only live region of the view).
  const status: OperationState | null =
    imp.phase === "reading"
      ? { phase: "running", label: imp.progress ? t("scanning", imp.progress) : t("reading") }
      : imp.phase === "analyzing"
        ? { phase: "running", label: t("step_analyze") }
        : applying
          ? { phase: "running", label: tw("import_applying") }
          : cancelled
            ? { phase: "cancelled", label: tOp("cancelled"), detail: tOp("cancelled_detail") }
            : imp.phase === "review" && applyError
              ? { phase: "error", label: applyError }
              : imp.error
                ? { phase: "error", label: t.has("error_" + imp.error) ? t("error_" + imp.error) : t("error_analysis_failed") }
                : null;

  const choosing = imp.phase === "choose" || imp.phase === "reading";
  const format = formatOf(imp.source?.fileName ?? undefined);

  return (
    <section
      aria-labelledby="import-title"
      className="absolute inset-0 z-40 flex min-h-0 overflow-y-auto bg-panel"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented && !applying && imp.phase !== "analyzing") {
          e.preventDefault();
          onClose();
        }
      }}
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onDrop={onDrop}
    >
      {/* Full-width workspace: shared header, source on the left, preview
          and review on the right (stacked on a narrow window). */}
      <div className="@container flex w-full flex-col bg-elevated min-h-0 overflow-y-auto">
        <header className="flex h-12 shrink-0 items-center gap-2 border-b border-divider bg-chrome px-2">
          <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground" onClick={onClose} disabled={applying}>
            <ArrowLeft size={14} />
            <span className="truncate">{backLabel}</span>
            <kbd className="ml-1 hidden rounded border border-divider px-1 font-sans text-[10px] font-medium text-muted-foreground sm:inline">Esc</kbd>
          </Button>
          <span className="h-4 w-px shrink-0 bg-divider" aria-hidden />
          <h2 id="import-title" ref={headingRef} tabIndex={-1} className="truncate px-1.5 text-sm font-semibold text-foreground outline-none">
            {t("title")}
          </h2>
          {/* The import's real phases: Source › Analysis › Review */}
          <ol className="ml-auto flex shrink-0 items-center gap-1 pr-2 text-xs" aria-label={tw("import_steps")}>
            {STEPS.map((s, i) => (
              <li key={s.id} aria-current={i === stepIndex ? "step" : undefined} className="flex items-center gap-1">
                {i > 0 && <ChevronRight size={12} className="text-muted-foreground/60" aria-hidden />}
                <span
                  className={cn(
                    "flex items-center gap-1 rounded-md px-1.5 py-0.5",
                    i === stepIndex ? "font-semibold text-foreground" : i < stepIndex ? "text-foreground/80" : "text-muted-foreground",
                  )}
                >
                  {i < stepIndex && <Check size={12} className="text-primary" aria-hidden />}
                  <span className={cn(i !== stepIndex && "hidden @2xl:inline")}>{tw(`import_step_${s.id}`)}</span>
                </span>
              </li>
            ))}
          </ol>
        </header>

        <div className={cn("grid grid-cols-1 shrink-0 @3xl:min-h-0 @3xl:flex-1 @3xl:shrink", !sidebar && "@3xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]")}>
          <SidebarPanel host={sidebar} width={384} title={t("title")}>
          {/* ── Source: method, file or text, disclosure, explicit Analyze ── */}
          <div className="flex min-h-0 flex-col gap-4 border-b border-divider bg-chrome p-4 @3xl:overflow-y-auto @3xl:border-r @3xl:border-b-0 @3xl:p-5">
            <p className="text-sm leading-relaxed text-muted-foreground text-pretty">{imp.phase === "review" ? t("review_subtitle") : t("subtitle")}</p>

            {choosing && (
              <div className="flex flex-col gap-3">
                {imp.phase === "choose" && <SegmentedControl
                  value={source}
                  onChange={setSource}
                  aria-label={t("title")}
                  options={[
                    { value: "file", label: t("tab_file"), icon: <FileUp size={14} /> },
                    { value: "paste", label: t("tab_paste"), icon: <ClipboardPaste size={14} /> },
                  ]}
                />}

                {imp.phase === "reading" ? <div className="space-y-3 rounded-lg border border-divider bg-panel p-5">
                  <ScanText className="animate-pulse text-primary" />
                  <div className="h-1.5 overflow-hidden rounded-full bg-divider"><div className={cn("h-full rounded-full bg-primary transition-[width]", !imp.progress?.percent && "animate-pulse")} style={{ width: imp.progress?.percent ? imp.progress.percent + "%" : "100%" }} /></div>
                </div> : source === "file" ? (
                  <label
                    onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                    onDragLeave={() => setDragOver(false)}
                    onDrop={onDrop}
                    data-icon-trigger
                    className={cn(
                      "flex min-h-52 cursor-pointer flex-col items-center justify-center gap-2 rounded-md border border-dashed bg-panel px-4 py-8 text-center transition-colors focus-within:ring-2 focus-within:ring-focus",
                      dragOver ? "border-primary bg-selected" : "border-input hover:border-primary/60",
                    )}
                  >
                    <FileUp size={24} strokeWidth={1.5} className="text-muted-foreground" />
                    <span className="text-sm font-medium text-foreground">{t("drop_title")}</span>
                    <span className="text-xs text-muted-foreground">{t("drop_formats")}</span>
                    <span className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-md border border-input bg-elevated px-3 text-xs font-medium text-foreground">
                      <FileText size={14} />
                      {t("choose_file")}
                    </span>
                    <input
                      type="file"
                      multiple accept={IMPORT_ACCEPT}
                      className="sr-only"
                      onChange={(e) => {
                        const file = Array.from(e.target.files ?? []);
                        if (file.length) {
                          setCancelled(false);
                          void imp.readFile(file);
                        }
                        e.target.value = "";
                      }}
                    />
                  </label>
                ) : (
                  <div className="flex flex-col gap-2">
                    <label htmlFor="import-paste" className="sr-only">{t("tab_paste")}</label>
                    <textarea
                      id="import-paste"
                      autoFocus
                      value={pasted}
                      onChange={(e) => setPasted(e.target.value)}
                      placeholder={t("paste_placeholder")}
                      className="min-h-52 w-full resize-y rounded-md border border-input bg-elevated px-3.5 py-3 text-sm leading-relaxed focus:border-focus focus:outline-none focus:ring-2 focus:ring-focus/30"
                    />
                    <Button size="sm" className="h-8 self-end text-xs" disabled={!pasted.trim()} onClick={() => imp.submitPastedText(pasted)}>
                      <Check size={14} />
                      {t("paste_use")}
                    </Button>
                  </div>
                )}

                <p className="text-xs leading-relaxed text-muted-foreground text-pretty">{t("scanned_hint")}</p>
                <OperationStatus state={status} onCancel={imp.cancelAnalysis} cancelLabel={t("cancel")} />
              </div>
            )}

            {!choosing && imp.source && (
              <div className="flex flex-col gap-4">
                {/* Compact file row: name, format, Change file */}
                <div className="flex min-h-12 items-center gap-3 rounded-md border border-divider bg-panel px-3 py-2">
                  <FileText size={16} className="shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">{imp.source.fileName ?? t("pasted_text")}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {[format, t("chars_read", { count: imp.source.text.length }), imp.source.truncated ? t("truncated") : null].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  {imp.phase === "ready" && (
                    <Button variant="ghost" size="sm" className="h-8 shrink-0 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground" onClick={restart}>
                      <RotateCcw size={14} />
                      {imp.source.fileName ? t("change_file") : t("change_text")}
                    </Button>
                  )}
                </div>

                {(imp.phase === "ready" || imp.phase === "analyzing") && (
                  <>
                    <div className="flex gap-2.5 text-xs leading-relaxed text-muted-foreground">
                      <ShieldCheck size={16} className="mt-px shrink-0" aria-hidden />
                      <p className="text-pretty">{t("privacy_notice")}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      {imp.phase === "ready" && (
                        <Button size="sm" className="h-8 text-xs" onClick={() => { setCancelled(false); void imp.analyze(); }}>
                          <ScanText size={14} />
                          {t("analyze")}
                        </Button>
                      )}
                      <OperationStatus
                        state={status}
                        className="min-w-0 flex-1"
                        onCancel={() => { imp.cancelAnalysis(); setCancelled(true); }}
                        cancelLabel={t("cancel_analysis")}
                      />
                    </div>
                  </>
                )}

                <PageStrip imp={imp} />
                {imp.phase === "review" && <OperationStatus state={status} />}
              </div>
            )}
          </div>

          </SidebarPanel>
          {/* ── Preview: silhouette → local excerpt → extracted information ── */}
          <div className="min-h-0 bg-panel p-4 @3xl:overflow-y-auto @3xl:p-5">
            {choosing && (
              <div className="flex h-full min-h-64 flex-col items-center justify-center gap-4 text-center">
                <div aria-hidden className="flex aspect-[1/1.414] w-32 flex-col gap-2 rounded-sm border border-divider bg-elevated p-3.5">
                  <span className="h-2 w-1/2 rounded-full bg-divider" />
                  <span className="h-1.5 w-1/3 rounded-full bg-divider/70" />
                  <span className="mt-2 h-1.5 w-full rounded-full bg-divider/70" />
                  <span className="h-1.5 w-5/6 rounded-full bg-divider/70" />
                  <span className="h-1.5 w-4/6 rounded-full bg-divider/70" />
                  <span className="mt-2 h-1.5 w-full rounded-full bg-divider/70" />
                  <span className="h-1.5 w-3/4 rounded-full bg-divider/70" />
                </div>
                <p className="max-w-64 text-xs leading-relaxed text-muted-foreground text-pretty">{t("preview_empty")}</p>
              </div>
            )}

            {(imp.phase === "ready" || imp.phase === "analyzing") && imp.source && (
              <ScanEditor key={imp.index + "-" + Boolean(imp.source.pages[imp.index].original)} imp={imp} ai={ai} onSettings={onSettings} />
            )}

            {imp.phase === "review" && imp.result && (
              <ImportReview result={imp.result} sourceText={imp.source?.text} canCreateProfile={canCreateProfile} applying={applying} onRestart={restart} onApply={apply} />
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

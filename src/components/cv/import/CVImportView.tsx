"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowLeft, Check, ChevronRight, ClipboardPaste, FileText, FileUp, KeyRound, RotateCcw, ScanText, ShieldCheck } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { OperationStatus, type OperationState } from "@/components/ui/operation-status";
import { cn } from "@/lib/utils";
import type { AIProvider } from "@/types/cv";
import { defaultModelFor, getModelName } from "@/lib/ai-models";
import { backupProvidersFor } from "@/lib/ai-fallback";
import { PROVIDER_META } from "@/hooks/use-ai-provider-config";
import { useApiKeys } from "@/hooks/use-api-keys";
import { useCVImport, type ImportErrorState, type ImportPhase } from "@/hooks/use-cv-import";
import { useErrorText } from "@/hooks/use-error-text";
import { isAIFailureCode } from "@/lib/api-error";
import { IMPORT_ACCEPT } from "@/lib/cv-import/limits";
import type { ImportedCV } from "@/lib/cv-import/schema";
import { ImportReview } from "./ImportReview";

export type ImportTarget = { mode: "replace" } | { mode: "new"; profileName: string };

interface CVImportViewProps {
  /** Back to the document (the import draft is forgotten). */
  onClose: () => void;
  /** File dropped on the window: read (locally) as soon as the view opens. */
  initialFile?: File | null;
  provider: AIProvider;
  model: string;
  apiKey: string | undefined;
  /** A new profile can be created (database available). */
  canCreateProfile: boolean;
  /** Opens Settings › AI keys over the import; the draft stays as it is. */
  onOpenKeySettings: () => void;
  /** Applies the imported CV; false if applying failed (the view stays open). */
  /** true once applied; otherwise the localized reason, shown here (the review and its choices are kept). */
  onApply: (cv: ImportedCV, target: ImportTarget, pageCount?: number) => Promise<true | string> | true | string;
}

/** Failure reasons for which another provider has a real chance to succeed. */
const RETRYABLE_ELSEWHERE = new Set(["rate_limit", "quota", "model_unavailable", "timeout", "server", "network", "empty", "unknown", "auth"]);

/** The import's real phases, as the stepper shows them (driven by useCVImport). */
const STEPS: { id: string; phases: ImportPhase[] }[] = [
  { id: "source", phases: ["choose", "reading", "ready"] },
  { id: "analysis", phases: ["analyzing"] },
  { id: "review", phases: ["review"] },
];

/** Characters of the locally read text shown as the preview excerpt. */
const EXCERPT_CHARS = 1800;

/** File format shown in the compact file row (from the extension). */
function formatOf(fileName: string | undefined): string | null {
  const ext = fileName?.split(".").pop();
  return ext && ext !== fileName ? ext.toUpperCase() : null;
}

/**
 * Import of an existing CV, shown in the workspace in place of the document
 * (a temporary view, not a modal): choose (file, drag and drop or pasted text,
 * read locally) → provider disclosure, nothing sent before an explicit
 * « Extract » → analysis by the chosen provider → review → explicit Apply.
 * Without an AI key (or on request) the text is structured on this device,
 * without AI (`local-parser.ts`): nothing is sent, same review.
 */
export function CVImportView({ onClose, initialFile, provider, model, apiKey, canCreateProfile, onOpenKeySettings, onApply }: CVImportViewProps) {
  const t = useTranslations("CVImport");
  const tw = useTranslations("Workspace");
  const tOp = useTranslations("Operation");
  const describeError = useErrorText();
  const [applyError, setApplyError] = useState<string | null>(null);
  const imp = useCVImport({ provider, model, apiKey });
  const { readFile } = imp;
  const { keys } = useApiKeys();
  const [source, setSource] = useState<"file" | "paste">("file");
  const [pasted, setPasted] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [applying, setApplying] = useState(false);
  /** The user stopped waiting for the last analysis (shown until the next action). */
  const [cancelled, setCancelled] = useState(false);
  // Provider actually used for the last analysis (after « Retry with… »).
  const [activeProvider, setActiveProvider] = useState<AIProvider>(provider);
  const headingRef = useRef<HTMLHeadingElement>(null);

  // File dropped on the window: read (locally) when the view opens.
  useEffect(() => {
    if (initialFile) void readFile(initialFile);
  }, [initialFile, readFile]);

  // Focus moves into the view when it opens (the caller returns it on close).
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const providerLabel = PROVIDER_META[provider]?.label ?? provider;
  const modelLabel = getModelName(model);
  const others = backupProvidersFor(provider);
  const keyMissing = !apiKey?.trim();

  const restart = () => {
    imp.reset();
    setPasted("");
    setCancelled(false);
    setActiveProvider(provider);
  };

  const errorMessage = (e: ImportErrorState): string => {
    // Reading the file here: the import's own messages.
    if (e.stage === "read") return t.has(`error_${e.code}`) ? t(`error_${e.code}`) : t("error_read_failed");
    // The analysis: a provider failure names the provider and its cause.
    if (e.error && (isAIFailureCode(e.code) || !t.has(`error_${e.code}`))) return describeError(e.error).message;
    return t(`error_${e.code}`);
  };

  const analyzeLocally = () => {
    setCancelled(false);
    void imp.analyzeLocally();
  };

  const analyze = (override?: AIProvider) => {
    setCancelled(false);
    if (override) {
      setActiveProvider(override);
      void imp.analyze({ provider: override, model: defaultModelFor(override), apiKey: keys[override] ?? "" });
    } else {
      setActiveProvider(provider);
      void imp.analyze();
    }
  };

  const canRetryElsewhere =
    !!imp.error && imp.phase === "ready" && others.length > 0 &&
    imp.error.stage === "analyze" && (imp.error.code === "ai_failed" || imp.error.code === "invalid_output" || RETRYABLE_ELSEWHERE.has(imp.error.code));

  const apply = async (cv: ImportedCV, target: ImportTarget) => {
    setApplying(true);
    setApplyError(null);
    try {
      const ok = await onApply(cv, target, imp.source?.pageCount);
      if (ok === true) onClose();
      else setApplyError(ok);
    } finally {
      setApplying(false);
    }
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      setCancelled(false);
      void imp.readFile(file);
    }
  };

  const analyzingLabel = PROVIDER_META[activeProvider]?.label ?? activeProvider;
  const stepIndex = STEPS.findIndex((s) => s.phases.includes(imp.phase));

  // One status for the operation in progress (the only live region of the view).
  const status: OperationState | null =
    imp.phase === "reading"
      ? { phase: "running", label: t("reading") }
      : imp.phase === "analyzing"
        ? { phase: "running", label: imp.engine === "local" ? t("step_analyze_local") : t("step_analyze", { provider: analyzingLabel }) }
        : applying
          ? { phase: "running", label: tw("import_applying") }
          : cancelled
            ? { phase: "cancelled", label: tOp("cancelled"), detail: tOp("cancelled_detail") }
            : imp.phase === "review" && applyError
              ? { phase: "error", label: applyError }
              : imp.error
                ? { phase: "error", label: errorMessage(imp.error) }
                : null;

  const choosing = imp.phase === "choose" || imp.phase === "reading";
  const format = formatOf(imp.source?.fileName ?? undefined);

  return (
    <section
      aria-labelledby="import-title"
      className="absolute inset-0 z-40 flex min-h-0 justify-center overflow-y-auto bg-workspace p-3 sm:p-6"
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
      {/* One centred composition: shared header, source on the left, preview
          and review on the right (stacked on a narrow window). */}
      <div className="@container flex w-full max-w-[1160px] flex-col rounded-lg border border-divider bg-elevated min-h-0 overflow-y-auto">
        <header className="flex h-12 shrink-0 items-center gap-2 border-b border-divider bg-chrome px-2">
          <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground" onClick={onClose} disabled={applying}>
            <ArrowLeft size={14} />
            <span className="truncate">{tw("back_to_document")}</span>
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

        <div className="grid grid-cols-1 shrink-0 @3xl:min-h-0 @3xl:flex-1 @3xl:shrink @3xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
          {/* ── Source: method, file or text, disclosure, explicit Analyze ── */}
          <div className="flex min-h-0 flex-col gap-4 border-b border-divider p-4 @3xl:overflow-y-auto @3xl:border-r @3xl:border-b-0 @3xl:p-5">
            <p className="text-sm leading-relaxed text-muted-foreground text-pretty">{imp.phase === "review" ? t("review_subtitle") : t("subtitle")}</p>

            {choosing && (
              <div className="flex flex-col gap-3">
                <SegmentedControl
                  value={source}
                  onChange={setSource}
                  aria-label={t("title")}
                  options={[
                    { value: "file", label: t("tab_file"), icon: <FileUp size={14} /> },
                    { value: "paste", label: t("tab_paste"), icon: <ClipboardPaste size={14} /> },
                  ]}
                />

                {source === "file" ? (
                  <label
                    onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                    onDragLeave={() => setDragOver(false)}
                    onDrop={onDrop}
                    data-icon-trigger
                    className={cn(
                      "flex min-h-52 cursor-pointer flex-col items-center justify-center gap-2 rounded-md border border-dashed bg-panel px-4 py-8 text-center transition-colors focus-within:ring-2 focus-within:ring-focus",
                      dragOver ? "border-primary bg-selected" : "border-input hover:border-primary/60",
                      imp.phase === "reading" && "pointer-events-none opacity-70",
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
                      accept={IMPORT_ACCEPT}
                      className="sr-only"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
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
                    <Button size="sm" className="h-8 self-end text-xs" disabled={!pasted.trim() || imp.phase === "reading"} onClick={() => imp.submitPastedText(pasted)}>
                      <Check size={14} />
                      {t("paste_use")}
                    </Button>
                  </div>
                )}

                <p className="text-xs leading-relaxed text-muted-foreground text-pretty">{t("scanned_hint")}</p>
                <OperationStatus state={status} />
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
                    {/* Disclosure, right next to the explicit send */}
                    <div className="flex gap-2.5 text-xs leading-relaxed text-muted-foreground">
                      <ShieldCheck size={16} className="mt-px shrink-0 text-muted-foreground" />
                      <p className="text-pretty">
                        {keyMissing ? t("local_notice") : t("privacy_notice", { provider: providerLabel, model: modelLabel })}
                      </p>
                    </div>

                    {keyMissing && imp.phase === "ready" && (
                      <div className="flex flex-wrap items-center gap-2 rounded-md border border-divider bg-panel px-3 py-2 text-xs">
                        <KeyRound size={14} className="shrink-0 text-muted-foreground" />
                        <span className="min-w-40 flex-1 text-pretty text-muted-foreground">{t("no_key_hint")}</span>
                        <Button variant="outline" size="sm" className="h-8 text-xs" onClick={onOpenKeySettings}>
                          {tw("open_ai_keys")}
                        </Button>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-3">
                      {imp.phase === "ready" && keyMissing && (
                        <Button size="sm" className="h-8 text-xs" onClick={analyzeLocally}>
                          <ScanText size={14} />
                          {t("analyze_local")}
                        </Button>
                      )}
                      {imp.phase === "ready" && !keyMissing && (
                        <>
                          <Button size="sm" className="h-8 text-xs" onClick={() => analyze()}>
                            <ScanText size={14} />
                            {t("analyze", { provider: providerLabel })}
                          </Button>
                          <Button variant="outline" size="sm" className="h-8 text-xs" onClick={analyzeLocally} title={t("analyze_local_hint")}>
                            {t("analyze_local_short")}
                          </Button>
                        </>
                      )}
                      <OperationStatus
                        state={status}
                        className="min-w-0 flex-1"
                        onCancel={() => {
                          imp.cancelAnalysis();
                          setCancelled(true);
                        }}
                        cancelLabel={t("cancel_analysis")}
                      />
                    </div>

                    {imp.phase === "ready" && !keyMissing && imp.error?.stage === "analyze" && imp.error.error && describeError(imp.error.error).action === "check_key" && (
                      <div>
                        <Button variant="outline" size="sm" className="h-8 text-xs" onClick={onOpenKeySettings}>
                          <KeyRound size={14} />
                          {describeError(imp.error.error).actionLabel}
                        </Button>
                      </div>
                    )}

                    {canRetryElsewhere && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs text-muted-foreground">{t("retry_elsewhere")}</span>
                        {others.map((p) => (
                          <Button key={p} variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => analyze(p)}>
                            <span className="size-2 rounded-full" style={{ backgroundColor: PROVIDER_META[p].color }} aria-hidden />
                            {PROVIDER_META[p].label}
                          </Button>
                        ))}
                      </div>
                    )}
                  </>
                )}

                {imp.phase === "review" && <OperationStatus state={status} />}
              </div>
            )}
          </div>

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
              <div className="flex flex-col gap-2">
                <h3 className="text-xs font-medium text-muted-foreground">{t("preview_excerpt")}</h3>
                <div className="rounded-sm border border-divider bg-elevated px-5 py-4">
                  <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-foreground/85">
                    {imp.source.text.slice(0, EXCERPT_CHARS).trim()}
                    {imp.source.text.length > EXCERPT_CHARS && "…"}
                  </p>
                </div>
              </div>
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

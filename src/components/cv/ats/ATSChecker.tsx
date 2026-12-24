"use client";

import { SidebarPanel, useSidebarHost } from "@/components/workspace/Sidebar";
import type { AdaptDestination } from "./ATSAdaptPanel";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ProviderKeyPopover } from "@/components/ApiKeysDialog";
import { Briefcase, ChevronDown, FileText, ScanText, Mail } from "@/components/icons";
import type { CVData } from "@/types/cv";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import { OperationStatus, type OperationState } from "@/components/ui/operation-status";
import { ModelSelect } from "@/components/ai/ModelSelect";
import { useATSCheck } from "@/hooks/use-ats-check";
import { useATSAnswers } from "@/hooks/use-ats-answers";
import type { ATSComparison } from "@/lib/ats/compare";
import { withoutProfilePhoto } from "@/lib/cv-payload";
import { cvLanguage } from "@/lib/cv-i18n";
import { fetchJson } from "@/lib/api-error";
import { toast } from "sonner";
import { DEFAULT_MODEL, useProviderNames } from "@/hooks/use-ai-provider-config";
import { useApiKeys, useModelProvider } from "@/hooks/use-api-keys";
import { ATSComparisonCard } from "./ATSComparisonCard";
import { ATSResultsView } from "./ATSResultsView";
import { ATSAdaptPanel } from "./ATSAdaptPanel";
import { ATSAIError } from "./ATSAIError";
import { PdfAtsCheckDialog } from "../PdfAtsCheckDialog";
import { applicationCvRevision, type ApplicationAudit } from "@/lib/applications";

interface ATSCheckerProps {
  /** The ATS view is shown (kept for callers; the view stays mounted when hidden). */
  active: boolean;
  cvData: CVData;
  /** Template of the exported PDF (ATS check of the final file). */
  template: string;
  /** Nom long du CV courant : « Prénom Nom — Rôle · nom-de-version ». */
  cvDisplayName: string;
  /** ID de la version DB du CV courant — sert au marquage « déjà audité ». */
  cvVersionId: string | null;
  jobDescription: string;
  /** Incremented by the parent to bring the posting field into focus. */
  triggerKey: number;
  /** Incremented by the parent to audit the selected version against `jobDescription` (explicit action from the assistant). */
  runKey?: number;
  postingKey: number;
  onWriteLetter: (posting: string) => void;
  onSaveApplication: (posting: string, audit: ApplicationAudit | null) => void;
  onApplicationAudit: (posting: string, audit: ApplicationAudit) => void;
  /** Notifie le parent qu'un audit s'est terminé avec succès (pour le marquage). */
  onChecked: (versionId: string | null) => void;
  /** Le panneau « Adapter ce CV » applique le CV raffiné via cette callback. */
  onApplyRefinedCV: (cv: CVData, destination: AdaptDestination) => void;
  /** Edits the CV in place (undoable) and stays on this screen. */
  onEditCV: (cv: CVData) => void;
  /** Opens the AI key settings (missing or rejected key). */
  onOpenKeys?: () => void;
}

const MIN_POSTING = 20;

/**
 * The ATS view: the job posting, the model and Run audit live in the view
 * (no dialog), the report beside them. A rerun keeps the previous report on
 * screen, labelled as previous, until the new one arrives. Without an API key
 * the deterministic analysis runs alone (no AI call).
 */
export function ATSChecker({
  cvData,
  template,
  cvDisplayName,
  cvVersionId,
  jobDescription,
  triggerKey,
  runKey,
  postingKey,
  onWriteLetter,
  onSaveApplication,
  onApplicationAudit,
  onChecked,
  onApplyRefinedCV,
  onEditCV,
  onOpenKeys,
}: ATSCheckerProps) {
  const t = useTranslations("ATS");
  const tOp = useTranslations("Operation");
  const ta = useTranslations("Applications");

  const adaptation = useRef<HTMLDivElement>(null);
  const [adapting, setAdapting] = useState(false);
  const [pdfCheckOpen, setPdfCheckOpen] = useState(false);
  const { keys } = useApiKeys();
  const [model, setModel] = useState<string>(DEFAULT_MODEL);
  const provider = useModelProvider(model);
  const destinations = useProviderNames(provider);
  const apiKey = keys[provider];
  const hasKey = !!apiKey?.trim();
  const {
    status,
    report,
    hybrid,
    isPrevious,
    error,
    aiError,
    lastJobDescription,
    run,
    cancel,
    reset,
  } = useATSCheck();

  const { has, lacks, answer, forget } = useATSAnswers(cvData.personalInfo.name);
  // Proofs written since the report on screen.
  const [proofs, setProofs] = useState<{ of: typeof hybrid; ids: ReadonlySet<string> }>({ of: null, ids: new Set() });
  const addedProofs = proofs.of === hybrid ? proofs.ids : new Set<string>();
  // Before/after of the last change made from this screen; hidden as soon as the CV is no longer that one.
  const [comparison, setComparison] = useState<{ result: ATSComparison; revisions: string[] } | null>(null);
  const compareWith = async (next: CVData, text: string) => {
    setComparison(null);
    try {
      const result = await fetchJson<ATSComparison>("/api/ats-compare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobDescription: text, before: withoutProfilePhoto(cvData), after: withoutProfilePhoto(next) }),
      }, (v): v is ATSComparison => !!v && typeof v === "object" && Array.isArray((v as ATSComparison).gained));
      // Saving a new version writes its language in the document.
      setComparison({ result, revisions: [next, { ...next, language: cvLanguage(next) }].map(applicationCvRevision) });
      return result;
    } catch {
      return null; // The change itself succeeded: the comparison is only a bonus.
    }
  };
  const announce = (result: ATSComparison | null) => {
    if (!result) return;
    const { before, after, gained } = result;
    toast(before !== null && after !== null ? t("compare_toast", { before: String(before), after: String(after) }) : t("compare_title"), {
      description: t("compare_gained", { count: gained.length }),
    });
  };
  const applyAdapted = (cv: CVData, destination: AdaptDestination) => {
    void compareWith(cv, lastJobDescription || jobDescription).then(announce);
    onApplyRefinedCV(cv, destination);
  };
  const addProofToCV = (id: string, cv: CVData) => {
    setProofs({ of: hybrid, ids: new Set([...addedProofs, id]) });
    onEditCV(cv);
    void compareWith(cv, lastJobDescription);
  };

  const [posting, setPosting] = useState(jobDescription);
  const [aiOptionsOpen, setAiOptionsOpen] = useState(false);
  const postingRef = useRef<HTMLTextAreaElement>(null);
  const lastTriggerRef = useRef(triggerKey);
  const notifiedReportRef = useRef<typeof hybrid>(null);
  const lastVersionRef = useRef(cvVersionId);
  const auditVersionRef = useRef(cvVersionId);
  const [completedAudit, setCompletedAudit] = useState<{ posting: string; versionId: string | null; audit: ApplicationAudit } | null>(null);
  const [seenPostingKey, setSeenPostingKey] = useState(postingKey);
  if (seenPostingKey !== postingKey) {
    setSeenPostingKey(postingKey);
    setPosting(jobDescription);
    setCompletedAudit(null);
  }
  const lastPostingKey = useRef(postingKey);
  useEffect(() => {
    if (lastPostingKey.current === postingKey) return;
    lastPostingKey.current = postingKey;
    reset();
  }, [postingKey, reset]);

  // The posting written in the Assistant fills an empty field (adjusted
  // during render when the Assistant's posting changes).
  const [seenPosting, setSeenPosting] = useState(jobDescription);
  if (seenPosting !== jobDescription) {
    setSeenPosting(jobDescription);
    if (!posting.trim() && jobDescription.trim()) setPosting(jobDescription);
  }

  // Profile/version changed: a report shown no longer describes the current
  // CV. Cancel any audit in flight and clear the report.
  useEffect(() => {
    if (lastVersionRef.current !== cvVersionId) {
      lastVersionRef.current = cvVersionId;
      cancel();
      reset();
    }
  }, [cvVersionId, cancel, reset]);

  // The parent asks for the posting field (ATS command, launch intent).
  useEffect(() => {
    if (triggerKey !== lastTriggerRef.current) {
      lastTriggerRef.current = triggerKey;
      requestAnimationFrame(() => postingRef.current?.focus());
    }
  }, [triggerKey]);

  // Notify the parent once per successful audit.
  useEffect(() => {
    if (status === "success" && hybrid && auditVersionRef.current === cvVersionId && notifiedReportRef.current !== hybrid) {
      notifiedReportRef.current = hybrid;
      onChecked(cvVersionId);
    }
    if (status !== "success") notifiedReportRef.current = null;
  }, [status, hybrid, cvVersionId, onChecked]);

  // The assistant's "Analyze this CV": the active posting fills the field (adjusted
  // during render), then the existing audit runs on the selected version.
  const [seenRunKey, setSeenRunKey] = useState(runKey);
  if (seenRunKey !== runKey) {
    setSeenRunKey(runKey);
    if (jobDescription.trim().length >= MIN_POSTING) setPosting(jobDescription);
  }
  const handledRunKeyRef = useRef(runKey);
  const performAudit = useCallback(async (text: string) => {
    const posting = text.trim();
    if (posting.length < MIN_POSTING) return;
    const checkedAt = new Date().toISOString();
    auditVersionRef.current = cvVersionId;
    const result = await run({ cvData, jobDescription: posting, provider, model, apiKey });
    if (!result.success || !result.hybrid) return;
    const audit: ApplicationAudit = {
      checkedAt,
      cvRevision: applicationCvRevision(cvData),
      // A withheld score stays withheld: the AI's own number does not replace it.
      score: result.hybrid.scores.hybrid,
      requirements: result.hybrid.requirements.slice(0, 200).map((r) => ({
        label: r.name.slice(0, 300),
        status: r.status,
        postingLine: r.jdEvidence?.slice(0, 800) ?? null,
        evidence: r.cvEvidence.slice(0, 3).map((entry) => entry.excerpt.slice(0, 500)),
      })),
    };
    setCompletedAudit({ posting, versionId: cvVersionId, audit });
    onApplicationAudit(posting, audit);
  }, [run, cvData, cvVersionId, provider, model, apiKey, onApplicationAudit]);

  useEffect(() => {
    if (handledRunKeyRef.current === runKey || status === "loading") return;
    const timer = window.setTimeout(() => {
      handledRunKeyRef.current = runKey;
      void performAudit(jobDescription);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [runKey, jobDescription, status, performAudit]);

  const canRun = posting.trim().length >= MIN_POSTING && status !== "loading" && !adapting;

  const runAudit = () => void performAudit(posting);
  const savedAudit = completedAudit?.posting === posting.trim() && completedAudit.versionId === cvVersionId ? completedAudit.audit : null;
  const changedAfterAudit = !!hybrid && (lastJobDescription !== posting.trim() ||
    (!!savedAudit && savedAudit.cvRevision !== applicationCvRevision(cvData)));

  const currentReport = !!hybrid && !isPrevious && !changedAfterAudit && status === "success";
  // A proof added from the report makes it older than the CV, not wrong: answering goes on.
  const answering = !!hybrid && !isPrevious && status === "success" && !adapting && lastJobDescription === posting.trim() && (!changedAfterAudit || addedProofs.size > 0);
  const shownComparison = comparison?.revisions.includes(applicationCvRevision(cvData)) ? comparison.result : null;
  const saveApplication = (
    <Button variant="outline" size="sm" disabled={!posting.trim() || posting.trim().length > 60_000}
      onClick={() => onSaveApplication(posting.trim(), savedAudit)}>
      <Briefcase size={14} />{ta("save_application")}
    </Button>
  );

  const opState: OperationState | null =
    status === "loading"
      ? { phase: "running", label: t("loading_title"), detail: hasKey ? t("loading_hint") : t("loading_hint_det") }
      : status === "cancelled"
        ? { phase: "cancelled", label: tOp("cancelled"), detail: tOp("cancelled_detail") }
        : status === "error"
          ? { phase: "error", label: t("error_title") }
          : status === "success"
            ? { phase: "success", label: t("done_title") }
            : null;

  const sidebar = useSidebarHost("ats");
  const reportFirst = !!hybrid;

  return (
    <div className="@container flex h-full min-h-0 w-full flex-1 justify-center overflow-y-auto bg-workspace @3xl:overflow-hidden">
      {/* One centred composition: shared header, then the posting editor and
          the report side by side (stacked on a narrow window). */}
      <div className="flex w-full flex-col @3xl:min-h-0 @3xl:overflow-hidden">
        <header className="flex h-12 shrink-0 items-center gap-3 border-b border-border-subtle bg-chrome px-4">
          <h2 id="ats-input-title" className="shrink-0 text-base font-semibold text-foreground">{t("header_title")}</h2>
          <span className="h-4 w-px shrink-0 bg-divider" aria-hidden />
          <span className="min-w-0 truncate text-xs text-muted-foreground" title={cvDisplayName}>
            {t("header_subtitle", { name: cvDisplayName })}
          </span>
        </header>

        <div
          className={cn(
            "grid grid-cols-1 @3xl:min-h-0 @3xl:flex-1",
            !sidebar && (reportFirst ? "@3xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]" : "@3xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"),
          )}
        >
          <SidebarPanel host={sidebar} width={390}>
          {/* Editor: posting, Run audit, analysis mode, AI options, status */}
          <section
            aria-labelledby="ats-input-title"
            className="flex min-h-0 flex-col gap-3 border-b border-divider bg-chrome p-4 @3xl:overflow-y-auto @3xl:border-r @3xl:border-b-0 @3xl:p-5"
          >
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="ats-posting" className="text-sm font-semibold tracking-tight text-foreground">{t("dialog_input_label")}</label>
              {!posting.trim() && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground"
                  onClick={() => {
                    setPosting(t("sample_posting"));
                    requestAnimationFrame(() => postingRef.current?.focus());
                  }}
                >
                  <FileText size={14} />
                  {t("btn_sample")}
                </Button>
              )}
            </div>
            <textarea
              id="ats-posting"
              ref={postingRef}
              value={posting}
              onChange={(e) => setPosting(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && canRun) {
                  e.preventDefault();
                  runAudit();
                }
              }}
              placeholder={t("dialog_input_placeholder")}
              aria-describedby="ats-posting-hint ats-mode"
              className="h-72 min-h-40 w-full resize-y rounded-xl border border-input bg-elevated px-3.5 py-3 text-sm leading-relaxed text-foreground placeholder:text-muted-foreground @3xl:h-auto @3xl:flex-1 @3xl:resize-none"
            />
            <span id="ats-posting-hint" className="text-xs text-muted-foreground">{t("dialog_input_hint")}</span>

            <div className="flex flex-wrap items-center gap-2">
              <Button data-tour="ats-run" onClick={runAudit} disabled={!canRun} className="h-8 gap-1.5 px-3 text-xs">
                <ScanText size={14} />
                {hybrid ? t("btn_run_again") : t("btn_run")}
              </Button>
              {!currentReport && saveApplication}
              {hybrid && status !== "loading" && (
                <Button variant="ghost" size="sm" className="h-8 px-2.5 text-xs text-muted-foreground" onClick={reset}>
                  {t("btn_reset")}
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                aria-expanded={aiOptionsOpen}
                aria-controls="ats-ai-options"
                onClick={() => setAiOptionsOpen((o) => !o)}
                className="ml-auto h-8 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
              >
                {t("ai_options")}
                <ChevronDown size={14} className={cn("transition-transform", aiOptionsOpen && "rotate-180")} />
              </Button>
            </div>
            <p id="ats-mode" className="text-xs leading-relaxed text-muted-foreground text-pretty">
              {hasKey ? t("mode_hybrid", { provider: destinations }) : t("mode_deterministic")}
            </p>
            <ProviderKeyPopover provider={provider} />
            {aiOptionsOpen && (
              <div id="ats-ai-options" className="flex flex-col gap-1.5 border-t border-divider pt-3">
                <span className="text-xs font-medium text-foreground">{t("dialog_model_label")}</span>
                <ModelSelect compact model={model} onModelChange={setModel} disabled={status === "loading"} />
                {!hasKey && <span className="text-xs leading-snug text-muted-foreground">{t("dialog_no_key_deterministic")}</span>}
              </div>
            )}

            <OperationStatus
              state={opState}
              className="min-h-8"
              onCancel={cancel}
              cancelLabel={t("btn_cancel")}
              onRetry={canRun ? runAudit : undefined}
              retryLabel={t("btn_retry")}
            />

            {/* The final file: what a parser extracts from the exported PDF. */}
            <details className="space-y-2 border-t border-divider pt-3">
              <summary className="cursor-pointer text-[13px] font-medium">{t("pdf_check_title")}</summary>
              <p className="text-xs leading-relaxed text-muted-foreground text-pretty">{t("pdf_check_body")}</p>
              <Button variant="outline" size="sm" className="h-8 w-fit gap-1.5 px-3 text-xs" onClick={() => setPdfCheckOpen(true)}>
                <FileText size={14} />
                {t("pdf_check_button")}
              </Button>
            </details>
            <PdfAtsCheckDialog open={pdfCheckOpen} onOpenChange={setPdfCheckOpen} data={cvData} template={template} />
          </section>
          </SidebarPanel>

          {/* Report */}
          <section aria-label={t("report_title")} className="min-h-0 bg-workspace @3xl:overflow-y-auto">
            <div className="flex w-full flex-col gap-4 p-4 @3xl:p-5">
              {status === "error" && error && (
                <div className="rounded-md border border-destructive/30 bg-elevated">
                  <ATSAIError error={error} onRetry={runAudit} onOpenKeys={onOpenKeys} />
                </div>
              )}

              {shownComparison && <ATSComparisonCard comparison={shownComparison} onClose={() => setComparison(null)} />}

              {!hybrid && status !== "error" && (
                <div className="flex flex-col gap-4 py-2">
                  <div className="flex flex-col gap-1">
                    <h3 className="text-sm font-semibold text-foreground text-balance">{t("report_title")}</h3>
                    <p className="text-xs leading-relaxed text-muted-foreground text-pretty">
                      {status === "loading" ? (hasKey ? t("loading_hint") : t("loading_hint_det")) : t("report_when")}
                    </p>
                  </div>
                  <dl className="divide-y divide-border-subtle rounded-xl border border-border-subtle bg-panel px-4">
                    {(["requirements", "keywords", "recommendations"] as const).map((k) => (
                      <div key={k} className="py-3">
                        <dt className="text-sm font-medium text-foreground">{t(`report_${k}`)}</dt>
                        <dd className="mt-0.5 text-xs leading-relaxed text-muted-foreground text-pretty">{t(`report_${k}_help`)}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}

              {hybrid && (
                <>
                  {(isPrevious || changedAfterAudit) && (
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 border-b border-divider pb-2 text-xs text-muted-foreground">
                      <span className="font-semibold text-foreground">{t("previous_label")}</span>
                      <span>{changedAfterAudit ? ta("stale_audit") : t("previous_hint")}</span>
                    </div>
                  )}
                  <ATSResultsView answers={{ has, lacks, onAnswer: answering ? answer : undefined, cv: cvData, added: addedProofs, onAddProof: addProofToCV, onForget: forget }} report={report} hybrid={hybrid} aiError={aiError} onRetry={canRun ? runAudit : undefined} onOpenKeys={onOpenKeys}
                    actions={currentReport && (
                    <div className="flex flex-wrap items-center gap-2 border-b border-divider pb-3">
                      <Button size="sm" onClick={() => {
                        adaptation.current?.focus({ preventScroll: true });
                        adaptation.current?.scrollIntoView({ block: "start" });
                      }}>
                        <FileText size={14} />{t("adapt_title")}
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => onWriteLetter(posting.trim())}>
                        <Mail size={14} />{t("write_letter")}
                      </Button>
                      {saveApplication}
                    </div>
                  )}
                  />
                  {!isPrevious && !changedAfterAudit && (
                    <>
                      <Separator />
                      <div ref={adaptation} tabIndex={-1} className="scroll-mt-3">
                      <ATSAdaptPanel
                        cvData={cvData}
                        jobDescription={lastJobDescription || jobDescription}
                        report={report}
                        hybrid={hybrid}
                        versionId={cvVersionId}
                        onApplied={applyAdapted}
                        onAdaptingChange={setAdapting}
                        confirmed={has}
                        denied={lacks}
                        onToggleConfirmed={(id) => answer(id, "has")}
                        onOpenKeys={onOpenKeys}
                      />
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

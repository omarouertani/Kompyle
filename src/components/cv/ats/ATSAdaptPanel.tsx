"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Wand2, WandSparkles, CheckCircle2, X } from "@/components/icons";
import { PRIMARY_OUTLINE } from "@/lib/ui-styles";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { OperationStatus, type OperationState } from "@/components/ui/operation-status";
import { cvRevision } from "@/lib/document-revision";
import { PromptInput, PromptInputTextarea, PromptInputToolbar, PromptInputAction } from "@/components/ui/prompt-input";
import { ModelSelect } from "@/components/ai/ModelSelect";
import { DEFAULT_MODEL } from "@/hooks/use-ai-provider-config";
import { useApiKeys, useModelProvider } from "@/hooks/use-api-keys";
import type { ATSReport, AIProvider, CVData } from "@/types/cv";
import { ApiError, fetchJson, toApiError } from "@/lib/api-error";
import { ATSAIError } from "./ATSAIError";
import { aiBackups } from "@/lib/ai-fallback";
import type { HybridATSAnalysis } from "@/lib/ats/types";
import { adaptationConstraints, buildAdaptationInstruction, canReword, isAdaptationGap } from "@/lib/ats/adaptation-context";

interface ATSAdaptPanelProps {
  /** Opens the AI key settings (missing or rejected key). */
  onOpenKeys?: () => void;
  cvData: CVData;
  jobDescription: string;
  /** Existing AI audit — null when the AI engine failed or was skipped. */
  report: ATSReport | null;
  /** Full hybrid analysis, reused as-is (never recomputed) to build the adaptation context. */
  hybrid: HybridATSAnalysis;
  /** Identité de la version de CV auditée (ligne DB active). Sert à détecter un
   *  changement de profil/version pendant l'adaptation en vol : on n'applique
   *  jamais le résultat à un CV qui n'est plus celui d'origine. */
  versionId: string | null;
  /** Called with the adapted CV and where it goes: a new version (default) or the audited one. */
  onApplied: (refinedCV: CVData, destination: AdaptDestination) => void;
  /** Remonte l'état « adaptation en cours » pour piloter l'overlay de progression. */
  onAdaptingChange?: (adapting: boolean) => void;
  /** Requirements the user says they meet, shared with the report's "to check" lines. */
  confirmed: ReadonlySet<string>;
  /** Requirements the user says they do not meet: never offered here. */
  denied: ReadonlySet<string>;
  onToggleConfirmed: (id: string) => void;
}

/** "copy": new adapted version, the original is kept (as the Assistant does). "replace": explicit choice. */
export type AdaptDestination = "copy" | "replace";

type AdaptStatus = "idle" | "loading" | "success" | "error" | "cancelled" | "stale" | "conflict";

const isRefineResponse = (v: unknown): v is { refinedCV: CVData } =>
  !!v && typeof v === "object" && !!(v as { refinedCV?: unknown }).refinedCV && typeof (v as { refinedCV?: unknown }).refinedCV === "object";

/**
 * Bloc d'action « Adapter le CV avec ces recommandations » — affiché APRÈS un
 * audit ATS réussi. Réutilise /api/refine-cv (édition surgicale, mêmes garde-fous
 * que le bouton « Modifier le CV » du sidebar) en injectant les reco ATS dans
 * l'instruction, plus une zone libre optionnelle pour des consignes additionnelles.
 *
 * Destination shown before the action (U9): by default a NEW adapted version is
 * created and the original kept, like the Assistant; "replace" updates the audited
 * version in place (auto-save on the same row, undoable with Ctrl+Z).
 */
export function ATSAdaptPanel({ cvData, jobDescription, report, hybrid, versionId, onApplied, onAdaptingChange, onOpenKeys, confirmed, denied, onToggleConfirmed }: ATSAdaptPanelProps) {
  const t = useTranslations("ATS");
  const tOp = useTranslations("Operation");
  const tErr = useTranslations("AIErrors");
  const { keys } = useApiKeys();
  const [model, setModel] = useState<string>(DEFAULT_MODEL);
  const [destination, setDestination] = useState<AdaptDestination>("copy");
  const [applied, setApplied] = useState<AdaptDestination>("copy");
  const provider: AIProvider = useModelProvider(model);
  const apiKey = keys[provider];
  const [extra, setExtra] = useState("");
  const [status, setStatus] = useState<AdaptStatus>("idle");
  const [error, setError] = useState<ApiError | null>(null);
  // Annulation de l'adaptation ATS en cours.
  const abortRef = useRef<AbortController | null>(null);
  const cancel = useCallback(() => abortRef.current?.abort(), []);
  useEffect(() => cancel, [cancel]);
  // Version active, tenue à jour via une ref pour être lisible à la RÉSOLUTION.
  const versionRef = useRef(versionId);
  useEffect(() => {
    versionRef.current = versionId;
  }, [versionId]);
  // Latest CV content, read when the answer arrives: edits made meanwhile
  // (in the CV view) are never overwritten silently.
  const latestRevisionRef = useRef(cvRevision(cvData));
  useEffect(() => {
    latestRevisionRef.current = cvRevision(cvData);
  }, [cvData]);
  const [held, setHeld] = useState<CVData | null>(null);

  const gaps = hybrid.requirements.filter((r) => isAdaptationGap(r) && !denied.has(r.id));
  const counts = {
    matched: hybrid.requirements.filter((r) => r.status === "matched").length,
    reword: hybrid.requirements.filter(canReword).length,
    gaps: gaps.filter((r) => !confirmed.has(r.id)).length,
  };

  const submit = useCallback(async () => {
    if (!apiKey || !apiKey.trim()) {
      setError(new ApiError("missing_key", { provider }));
      setStatus("error");
      return;
    }
    setStatus("loading");
    onAdaptingChange?.(true);
    setError(null);
    const startVersion = versionRef.current;
    const startRevision = latestRevisionRef.current;
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const data = await fetchJson<{ refinedCV: CVData }>("/api/refine-cv", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          instruction: buildAdaptationInstruction({ analysis: hybrid, report, userInstructions: extra, confirmedIds: confirmed }),
          atsAdaptation: adaptationConstraints(hybrid.requirements, confirmed),
          cvData,
          jobDescription: jobDescription || undefined,
          provider,
          model,
          apiKey,
          backups: aiBackups(provider),
        }),
        signal: controller.signal,
      }, isRefineResponse);
      if (controller.signal.aborted) return;
      // Profil/version changé pendant l'adaptation → on n'applique pas au CV
      // désormais actif (anti-corruption inter-profils).
      if (versionRef.current !== startVersion) {
        setStatus("stale");
        onAdaptingChange?.(false);
        return;
      }
      onAdaptingChange?.(false);
      // The CV was edited while the request was in flight: hold the result and
      // let the user decide.
      if (latestRevisionRef.current !== startRevision) {
        setHeld(data.refinedCV);
        setStatus("conflict");
        return;
      }
      setStatus("success");
      setExtra("");
      // Applies the adapted CV where the user chose, and shows it (parent).
      setApplied(destination);
      onApplied(data.refinedCV, destination);
    } catch (err) {
      const e = toApiError(err);
      // Annulation utilisateur : on revient à l'état initial, pas d'erreur.
      if (e.code === "cancelled") {
        setStatus("cancelled");
        onAdaptingChange?.(false);
        return;
      }
      setError(e);
      setStatus("error");
      onAdaptingChange?.(false);
    } finally {
      abortRef.current = null;
    }
  }, [extra, confirmed, hybrid, report, cvData, jobDescription, provider, model, apiKey, onApplied, onAdaptingChange, destination]);

  const applyHeld = () => {
    if (held) {
      setApplied(destination);
      onApplied(held, destination);
    }
    setHeld(null);
    setExtra("");
    setStatus("success");
  };

  const opState: OperationState | null =
    status === "loading"
      ? { phase: "running", label: t("adapt_running") }
      : status === "cancelled"
        ? { phase: "cancelled", label: tOp("cancelled"), detail: tOp("cancelled_detail") }
        : status === "stale"
          ? { phase: "cancelled", label: tErr("stale_profile") }
          : status === "conflict"
            ? { phase: "error", label: tOp("conflict"), detail: tOp("conflict_detail") }
            : null;

  if (status === "error" && error) {
    return (
      <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-2">
        {/* Retry reruns the same adaptation: instructions and confirmed gaps are kept. */}
        <ATSAIError error={error} onRetry={() => void submit()} onOpenKeys={onOpenKeys} />
      </div>
    );
  }

  if (status === "success") {
    return (
      <div role="status" className="flex items-center justify-between gap-3 rounded-lg border border-divider bg-panel p-5">
        <div className="flex items-center gap-3">
          <CheckCircle2 size={18} className="shrink-0" style={{ color: "var(--ats-excellent)" }} />
          <div className="flex flex-col">
            <span className="text-sm font-semibold text-foreground">{t(applied === "copy" ? "adapt_success_copy_title" : "adapt_success_title")}</span>
            <span className="text-xs text-muted-foreground">{t(applied === "copy" ? "adapt_success_copy_hint" : "adapt_success_hint")}</span>
          </div>
        </div>
        <Button variant="outline" onClick={() => setStatus("idle")}>
          <Wand2 size={13} />
          {t("adapt_again")}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 rounded-lg border border-divider bg-panel p-5">
      <div className="flex items-start gap-3">
        <WandSparkles size={20} strokeWidth={1.75} className="mt-0.5 text-primary" />
        <div className="flex flex-col gap-0.5 min-w-0 flex-1">
          <h3 className="text-base font-semibold text-foreground">{t("adapt_title")}</h3>
          <p className="text-sm text-muted-foreground leading-relaxed">{t("adapt_subtitle")}</p>
        </div>
      </div>

      <div className="flex flex-col gap-2 border-y border-divider py-3">
        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t("adapt_context_title")}</span>
        <p className="text-sm text-foreground/85">
          {t("adapt_context_body", { matched: String(counts.matched), reword: String(counts.reword), gaps: String(counts.gaps) })}
        </p>
        {gaps.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-muted-foreground">{t("adapt_gaps_title")}</span>
            <div className="flex flex-wrap gap-1.5">
              {gaps.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  disabled={status === "loading"}
                  aria-pressed={confirmed.has(r.id)}
                  onClick={() => onToggleConfirmed(r.id)}
                  className="rounded-md border border-dashed border-[color-mix(in_oklab,var(--ats-poor)_45%,transparent)] px-2 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted aria-pressed:border-solid aria-pressed:bg-muted disabled:opacity-60"
                >
                  {r.name}
                  <span className="ml-1.5 text-muted-foreground">{confirmed.has(r.id) ? t("adapt_gap_confirmed") : `+ ${t("adapt_gap_add")}`}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Where the adapted CV goes, decided before the action (U9). */}
      <div className="flex flex-col gap-1.5">
        <span id="ats-adapt-destination" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t("adapt_destination")}</span>
        <SegmentedControl
          value={destination}
          aria-label={t("adapt_destination")}
          options={[
            { value: "copy", label: t("adapt_destination_copy"), disabled: status === "loading" },
            { value: "replace", label: t("adapt_destination_replace"), disabled: status === "loading" },
          ]}
          onChange={setDestination}
        />
        <span className="text-xs text-muted-foreground">{t(destination === "copy" ? "adapt_destination_copy_hint" : "adapt_destination_replace_hint")}</span>
      </div>

      {/* Même PromptInput que le sidebar : consignes optionnelles + modèle (icône
          à gauche) + action d'adaptation (icône qui s'agrandit au survol) à droite. */}
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {t("adapt_extra_label")}
        </span>
        <PromptInput>
          <PromptInputTextarea
            value={extra}
            onChange={(e) => setExtra(e.target.value)}
            placeholder={t("adapt_extra_placeholder")}
            disabled={status === "loading"}
            minHeight={88}
            maxHeight={220}
          />
          <PromptInputToolbar className="justify-between">
            <ModelSelect compact model={model} onModelChange={setModel} disabled={status === "loading"} />
            {status === "loading" ? (
              /* Travail en cours → bouton d'annulation. */
              <PromptInputAction variant="outline" label={t("adapt_cancel")} icon={<X className="size-4" />} onClick={cancel} />
            ) : (
              <PromptInputAction
                variant="outline"
                className={PRIMARY_OUTLINE}
                label={t(destination === "copy" ? "adapt_cta_copy" : "adapt_cta_replace")}
                icon={<WandSparkles className="size-4" />}
                onClick={submit}
              />
            )}
          </PromptInputToolbar>
        </PromptInput>
        <OperationStatus
          state={opState}
          className="min-h-7"
          onDismiss={status === "cancelled" || status === "stale" ? () => setStatus("idle") : undefined}
          dismissLabel={tOp("dismiss")}
          actions={
            status === "conflict" ? (
              <>
                <Button size="sm" className="h-7 px-2.5 text-xs" onClick={applyHeld}>{tOp("apply_anyway")}</Button>
                <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => { setHeld(null); setStatus("idle"); }}>{tOp("keep_edits")}</Button>
              </>
            ) : null
          }
        />
        {!apiKey && (
          <span className="text-xs text-warning">{tErr("missing_key")}</span>
        )}
        <span className="text-xs text-muted-foreground">{t("adapt_extra_hint")}</span>
      </div>
    </div>
  );
}

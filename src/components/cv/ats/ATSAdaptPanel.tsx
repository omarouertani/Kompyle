"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Wand2, WandSparkles, CheckCircle2, X } from "@/components/icons";
import { PRIMARY_OUTLINE } from "@/lib/ui-styles";
import { Button } from "@/components/ui/button";
import { PromptInput, PromptInputTextarea, PromptInputToolbar, PromptInputAction } from "@/components/ui/prompt-input";
import { ModelSelect } from "@/components/ai/ModelSelect";
import { providerForModel, DEFAULT_MODEL } from "@/hooks/use-ai-provider-config";
import { useApiKeys } from "@/hooks/use-api-keys";
import type { ATSReport, AIProvider, CVData } from "@/types/cv";
import type { ProviderFailure } from "@/lib/ai-orchestrator";
import { ATSAIError } from "./ATSAIError";
import { aiBackups } from "@/lib/ai-fallback";
import type { HybridATSAnalysis } from "@/lib/ats/types";
import { buildAdaptationInstruction, confirmedByUser } from "@/lib/ats/adaptation-context";

interface ATSAdaptPanelProps {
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
  /** Appelé avec le CV raffiné — le parent doit le poser dans le state (auto-save). */
  onApplied: (refinedCV: CVData) => void;
  /** Remonte l'état « adaptation en cours » pour piloter l'overlay de progression. */
  onAdaptingChange?: (adapting: boolean) => void;
}

type AdaptStatus = "idle" | "loading" | "success" | "error";

interface RefineErrorBody {
  error?: string;
  details?: string | string[];
  failures?: ProviderFailure[];
}

/**
 * Bloc d'action « Adapter le CV avec ces recommandations » — affiché APRÈS un
 * audit ATS réussi. Réutilise /api/refine-cv (édition surgicale, mêmes garde-fous
 * que le bouton « Modifier le CV » du sidebar) en injectant les reco ATS dans
 * l'instruction, plus une zone libre optionnelle pour des consignes additionnelles.
 *
 * Le CV sélectionné est REMPLACÉ via `onApplied()` ; côté parent, le `setCurrentCV`
 * du profile-manager déclenche l'auto-save sur la même ligne DB (pas de nouvelle
 * version créée).
 */
export function ATSAdaptPanel({ cvData, jobDescription, report, hybrid, versionId, onApplied, onAdaptingChange }: ATSAdaptPanelProps) {
  const t = useTranslations("ATS");
  const tAdapt = useTranslations("AIAdapt");
  const tErr = useTranslations("AIErrors");
  const { keys } = useApiKeys();
  const [model, setModel] = useState<string>(DEFAULT_MODEL);
  const provider: AIProvider = providerForModel(model);
  const apiKey = keys[provider];
  const [extra, setExtra] = useState("");
  const [status, setStatus] = useState<AdaptStatus>("idle");
  const [error, setError] = useState<{ msg: string | null; details: string | string[] | null; failures: ProviderFailure[] | null }>({ msg: null, details: null, failures: null });
  // Annulation de l'adaptation ATS en cours.
  const abortRef = useRef<AbortController | null>(null);
  const cancel = useCallback(() => abortRef.current?.abort(), []);
  // Version active, tenue à jour via une ref pour être lisible à la RÉSOLUTION.
  const versionRef = useRef(versionId);
  useEffect(() => {
    versionRef.current = versionId;
  }, [versionId]);

  // Contexte d'adaptation construit depuis l'analyse hybride complète (exigences,
  // preuves, lacunes, recommandations) — aucune ré-analyse, aucun appel IA de plus.
  const buildInstruction = useCallback(
    (userExtra: string) => buildAdaptationInstruction({ analysis: hybrid, report, userInstructions: userExtra }),
    [hybrid, report],
  );

  // Lacunes qui demandent une info de l'utilisateur : jamais ajoutées sans sa confirmation.
  const confirmed = confirmedByUser(hybrid.requirements, extra);
  const gaps = hybrid.requirements.filter(
    (r) => (r.status === "missing" || r.status === "unverified") && r.category !== "experience",
  );
  const counts = {
    matched: hybrid.requirements.filter((r) => r.status === "matched").length,
    reword: hybrid.requirements.filter((r) => (r.status === "partial" || r.status === "contextual") && r.cvEvidence.length > 0).length,
    gaps: gaps.filter((r) => !confirmed.has(r.id)).length,
  };
  const addGap = (name: string) =>
    setExtra((prev) => `${prev.trim() ? `${prev.trimEnd()}\n` : ""}${t("adapt_gap_template", { requirement: name })}`);

  const submit = useCallback(async () => {
    if (!apiKey || !apiKey.trim()) {
      setError({ msg: tErr("missing_key"), details: null, failures: null });
      setStatus("error");
      toast.error(tErr("missing_key"));
      return;
    }
    setStatus("loading");
    onAdaptingChange?.(true);
    setError({ msg: null, details: null, failures: null });
    const startVersion = versionRef.current;
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const res = await fetch("/api/refine-cv", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          instruction: buildInstruction(extra),
          cvData,
          jobDescription: jobDescription || undefined,
          provider,
          model,
          apiKey,
          backups: aiBackups(provider),
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        const errData = (await res.json()) as RefineErrorBody;
        setError({ msg: errData.error ?? null, details: errData.details ?? null, failures: errData.failures ?? null });
        setStatus("error");
        onAdaptingChange?.(false);
        return;
      }
      const data = (await res.json()) as { refinedCV: CVData };
      // Profil/version changé pendant l'adaptation → on n'applique pas au CV
      // désormais actif (anti-corruption inter-profils).
      if (versionRef.current !== startVersion) {
        setStatus("idle");
        onAdaptingChange?.(false);
        toast.info(tErr("stale_profile"));
        return;
      }
      setStatus("success");
      setExtra("");
      onAdaptingChange?.(false);
      toast.success(tAdapt("toast_ats_adapt_success"));
      // Applique le CV adapté ET ouvre directement son aperçu (côté parent).
      onApplied(data.refinedCV);
    } catch (err) {
      const e = err as { message?: string; name?: string };
      // Annulation utilisateur : on revient à l'état initial, pas d'erreur.
      if (e?.name === "AbortError") {
        setStatus("idle");
        onAdaptingChange?.(false);
        return;
      }
      setError({ msg: e.message ?? "Network error", details: null, failures: null });
      setStatus("error");
      onAdaptingChange?.(false);
    } finally {
      abortRef.current = null;
    }
  }, [extra, cvData, jobDescription, provider, model, apiKey, onApplied, onAdaptingChange, tAdapt, tErr, buildInstruction]);

  if (status === "error") {
    return (
      <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-2">
        <ATSAIError
          message={error.msg}
          details={error.details}
          failures={error.failures}
          onRetry={() => { setStatus("idle"); setError({ msg: null, details: null, failures: null }); }}
        />
      </div>
    );
  }

  if (status === "success") {
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-5">
        <div className="flex items-center gap-3">
          <div className="size-9 rounded-full flex items-center justify-center" style={{ color: "var(--ats-excellent)", backgroundColor: "color-mix(in oklab, var(--ats-excellent) 12%, transparent)" }}>
            <CheckCircle2 size={18} />
          </div>
          <div className="flex flex-col">
            <span className="text-sm font-semibold text-foreground">{t("adapt_success_title")}</span>
            <span className="text-xs text-muted-foreground">{t("adapt_success_hint")}</span>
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
    <div className="flex flex-col gap-4 rounded-xl border border-border/70 bg-card p-5 shadow-sm">
      <div className="flex items-start gap-3">
        <WandSparkles size={20} strokeWidth={1.75} className="mt-0.5 text-primary" />
        <div className="flex flex-col gap-0.5 min-w-0 flex-1">
          <h3 className="text-base font-semibold text-foreground">{t("adapt_title")}</h3>
          <p className="text-sm text-muted-foreground leading-relaxed">{t("adapt_subtitle")}</p>
        </div>
      </div>

      <div className="flex flex-col gap-2 rounded-lg border border-border/70 bg-muted/30 px-4 py-3">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{t("adapt_context_title")}</span>
        <p className="text-sm text-foreground/85">
          {t("adapt_context_body", { matched: String(counts.matched), reword: String(counts.reword), gaps: String(counts.gaps) })}
        </p>
        {gaps.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-muted-foreground">{t("adapt_gaps_title")}</span>
            <div className="flex flex-wrap gap-1.5">
              {gaps.slice(0, 12).map((r) => (
                <button
                  key={r.id}
                  type="button"
                  disabled={status === "loading" || confirmed.has(r.id)}
                  onClick={() => addGap(r.name)}
                  title={t("adapt_gap_add")}
                  className="rounded-md border border-dashed border-[color-mix(in_oklab,var(--ats-poor)_45%,transparent)] px-2 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:cursor-default disabled:border-solid disabled:opacity-60"
                >
                  {r.name}
                  {!confirmed.has(r.id) && <span className="ml-1.5 text-muted-foreground">+ {t("adapt_gap_add")}</span>}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Même PromptInput que le sidebar : consignes optionnelles + modèle (icône
          à gauche) + action d'adaptation (icône qui s'agrandit au survol) à droite. */}
      <div className="flex flex-col gap-1.5">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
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
                label={t("adapt_cta")}
                icon={<WandSparkles className="size-4" />}
                onClick={submit}
              />
            )}
          </PromptInputToolbar>
        </PromptInput>
        {!apiKey && (
          <span className="text-[10px] text-warning">{tErr("missing_key")}</span>
        )}
        <span className="text-[10px] text-muted-foreground">{t("adapt_extra_hint")}</span>
      </div>
    </div>
  );
}

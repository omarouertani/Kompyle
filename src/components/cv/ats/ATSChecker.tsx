"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { RotateCcw, ShieldCheck } from "@/components/icons";
import { CONTROL_BAR, PRIMARY_OUTLINE } from "@/lib/ui-styles";
import { cn } from "@/lib/utils";
import type { CVData } from "@/types/cv";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { useATSCheck } from "@/hooks/use-ats-check";
import { providerForModel, DEFAULT_MODEL } from "@/hooks/use-ai-provider-config";
import { useApiKeys } from "@/hooks/use-api-keys";
import { AIProgressInline, AIProgressOverlay } from "@/components/cv/AIProgress";
import { ATSEmptyState } from "./ATSEmptyState";
import { ATSSkeleton } from "./ATSSkeleton";
import { ATSResultsView } from "./ATSResultsView";
import { ATSJobDialog } from "./ATSJobDialog";
import { ATSAdaptPanel } from "./ATSAdaptPanel";
import { ATSAIError } from "./ATSAIError";

interface ATSCheckerProps {
  active: boolean;
  cvData: CVData;
  /** Nom long du CV courant : « Prénom Nom — Rôle · nom-de-version ». */
  cvDisplayName: string;
  /** ID de la version DB du CV courant — sert au marquage « déjà audité ». */
  cvVersionId: string | null;
  jobDescription: string;
  /** Compteur incrémenté par le parent quand l'utilisateur ouvre l'ATS Checker. */
  triggerKey: number;
  /** Notifie le parent qu'un audit s'est terminé avec succès (pour le marquage). */
  onChecked: (versionId: string | null) => void;
  /** Le panneau « Adapter ce CV » applique le CV raffiné via cette callback. */
  onApplyRefinedCV: (cv: CVData) => void;
}

/**
 * Panneau central ATS Checker — orchestre dialogue → loading skeleton → résultats.
 * Le CV analysé est celui actuellement sélectionné côté CVPreview (via la version
 * du sélecteur d'historique). L'offre d'emploi vient soit du sidebar, soit d'une
 * saisie dans le dialog. L'audit s'exécute via /api/ats-check avec fallback
 * automatique de providers IA (zéro choix exposé à l'utilisateur).
 */
export function ATSChecker({
  active,
  cvData,
  cvDisplayName,
  cvVersionId,
  jobDescription,
  triggerKey,
  onChecked,
  onApplyRefinedCV,
}: ATSCheckerProps) {
  const t = useTranslations("ATS");

  const [adapting, setAdapting] = useState(false);
  // Modèle IA propre à l'audit ATS (indépendant du sélecteur global du sidebar).
  const { keys } = useApiKeys();
  const [model, setModel] = useState<string>(DEFAULT_MODEL);
  const provider = providerForModel(model);
  const apiKey = keys[provider];
  const {
    status,
    report,
    hybrid,
    errorMessage,
    errorDetails,
    errorFailures,
    lastJobDescription,
    run,
    cancel,
    reset,
  } = useATSCheck();

  const [dialogOpen, setDialogOpen] = useState(false);
  const lastTriggerRef = useRef(triggerKey);
  const notifiedReportRef = useRef<typeof hybrid>(null);
  const lastVersionRef = useRef(cvVersionId);
  const auditVersionRef = useRef(cvVersionId);

  // Changement de profil/version : un audit affiché ne concerne plus le CV
  // courant. On annule un audit en vol et on réinitialise l'affichage pour
  // éviter d'attribuer par erreur un rapport à un autre CV.
  useEffect(() => {
    if (lastVersionRef.current !== cvVersionId) {
      lastVersionRef.current = cvVersionId;
      cancel();
      reset();
    }
  }, [cvVersionId, cancel, reset]);

  // Ouvre le dialog quand le parent incrémente la clé (bouton ATS de la toolbar).
  useEffect(() => {
    if (triggerKey !== lastTriggerRef.current) {
      lastTriggerRef.current = triggerKey;
      setDialogOpen(true);
    }
  }, [triggerKey]);

  // Notifie le parent UNE seule fois par audit réussi (pas à chaque re-render).
  useEffect(() => {
    if (status === "success" && hybrid && auditVersionRef.current === cvVersionId && notifiedReportRef.current !== hybrid) {
      notifiedReportRef.current = hybrid;
      onChecked(cvVersionId);
    }
    if (status !== "success") notifiedReportRef.current = null;
  }, [status, hybrid, cvVersionId, onChecked]);

  const handleConfirm = useCallback(
    (jd: string) => {
      auditVersionRef.current = cvVersionId;
      void run({ cvData, jobDescription: jd, provider, model, apiKey });
    },
    [run, cvData, cvVersionId, provider, model, apiKey],
  );

  const openDialog = useCallback(() => setDialogOpen(true), []);

  return (
    <div className="relative flex-1 flex flex-col h-full w-full min-h-0">
      {/* Toolbar */}
      <div className={cn(CONTROL_BAR, "mb-4 min-h-[50px]")}>
        <div className="flex min-w-0 items-center gap-2.5 pl-1">
          <ShieldCheck size={18} strokeWidth={1.75} className="text-primary" />
          <div className="flex min-w-0 flex-col">
            <span className="text-sm font-semibold leading-tight text-foreground">{t("header_title")}</span>
            <span className="truncate text-[11px] text-muted-foreground" title={cvDisplayName}>
              {t("header_subtitle", { name: cvDisplayName })}
            </span>
          </div>
        </div>

        {/* Actions UNIQUEMENT après un audit : secondaire (réinitialiser) puis
            principale (relancer). En idle, seul le CTA central lance l'audit. */}
        {status === "success" && (
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" className="h-8 rounded-lg text-xs text-muted-foreground" onClick={reset}>
              {t("btn_reset")}
            </Button>
            <Button variant="outline" size="sm" className={cn("h-8 rounded-lg text-xs", PRIMARY_OUTLINE)} onClick={openDialog}>
              <RotateCcw />
              {t("btn_run_again")}
            </Button>
          </div>
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto pr-1">
        {status === "idle" && <ATSEmptyState onStart={openDialog} />}

        {/* Audit en cours : étapes au premier plan, squelette du rapport derrière. */}
        {status === "loading" && (
          <div className="relative min-h-full">
            <div className="opacity-50">
              <ATSSkeleton />
            </div>
            <div className="absolute inset-x-0 top-10 flex justify-center px-4">
              <AIProgressInline active kind="ats" onCancel={cancel} />
            </div>
          </div>
        )}

        {status === "error" && (
          <ATSAIError
            message={errorMessage}
            details={errorDetails}
            failures={errorFailures}
            onRetry={() => { reset(); openDialog(); }}
          />
        )}

        {status === "success" && hybrid && (
          <div className="flex flex-col gap-5 pb-4">
            <ATSResultsView report={report} hybrid={hybrid} />
            <Separator />
            <ATSAdaptPanel
              cvData={cvData}
              jobDescription={lastJobDescription || jobDescription}
              report={report}
              hybrid={hybrid}
              versionId={cvVersionId}
              onApplied={onApplyRefinedCV}
              onAdaptingChange={setAdapting}
            />
          </div>
        )}
      </div>

      <ATSJobDialog
        open={active && dialogOpen}
        onOpenChange={setDialogOpen}
        existingJobDescription={lastJobDescription || jobDescription}
        model={model}
        onModelChange={setModel}
        onConfirm={handleConfirm}
      />

      <AIProgressOverlay active={active && adapting} kind="ats_adapt" />
    </div>
  );
}

"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { FileSearch, ScanText } from "@/components/icons";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { PRIMARY_OUTLINE } from "@/lib/ui-styles";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { PromptInput, PromptInputTextarea } from "@/components/ui/prompt-input";
import { Separator } from "@/components/ui/separator";
import { ModelSelect } from "@/components/ai/ModelSelect";
import { useApiKeys } from "@/hooks/use-api-keys";
import { providerForModel } from "@/hooks/use-ai-provider-config";

interface ATSJobDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Offre déjà saisie dans le sidebar (peut être vide). */
  existingJobDescription: string;
  /** Modèle IA sélectionné pour l'audit. */
  model: string;
  /** Change le modèle IA de l'audit. */
  onModelChange: (model: string) => void;
  /** Lance l'audit avec l'offre choisie. */
  onConfirm: (jobDescription: string) => void;
}

/**
 * Dialogue d'amorçage de l'ATS check.
 * Toujours affiché avant un audit : si une offre existe déjà, propose de la
 * réutiliser ; sinon, ouvre un formulaire de saisie. Le corps interne (avec
 * son state local) n'est monté que pendant que `open === true` — donc l'état
 * se resync naturellement à chaque ouverture, sans useEffect → setState.
 */
export function ATSJobDialog({ open, onOpenChange, existingJobDescription, model, onModelChange, onConfirm }: ATSJobDialogProps) {
  const trimmed = existingJobDescription.trim();
  const hasExisting = trimmed.length >= 20;

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <ATSJobDialogBody
          existingJobDescription={trimmed}
          hasExisting={hasExisting}
          model={model}
          onModelChange={onModelChange}
          onConfirm={(jd) => { onConfirm(jd); onOpenChange(false); }}
          onCancel={() => onOpenChange(false)}
        />
      )}
    </AlertDialog>
  );
}

interface BodyProps {
  existingJobDescription: string;
  hasExisting: boolean;
  model: string;
  onModelChange: (model: string) => void;
  onConfirm: (jd: string) => void;
  onCancel: () => void;
}

function ATSJobDialogBody({ existingJobDescription, hasExisting, model, onModelChange, onConfirm, onCancel }: BodyProps) {
  const t = useTranslations("ATS");
  const { keys } = useApiKeys();
  const [text, setText] = useState(existingJobDescription);
  const [mode, setMode] = useState<"reuse" | "new">(hasExisting ? "reuse" : "new");

  // Le menu des modèles est porté DANS le dialogue : rendu hors de celui-ci, le
  // verrou de défilement du dialogue bloquait la molette sur la liste.
  const [dialogEl, setDialogEl] = useState<HTMLElement | null>(null);

  const hasKey = !!keys[providerForModel(model)];
  // Sans clé, l'audit reste possible : seul le moteur déterministe tourne (aucun appel IA).
  const canSubmit = text.trim().length >= 20;

  const submit = () => {
    if (!canSubmit) return;
    onConfirm(text.trim());
  };

  return (
    <AlertDialogContent ref={setDialogEl} className="max-w-lg gap-3">
      <AlertDialogHeader>
        <AlertDialogTitle className="flex items-center gap-2 text-base">
          <FileSearch size={16} className="text-primary" />
          {t("dialog_title")}
        </AlertDialogTitle>
        <AlertDialogDescription>
          {hasExisting ? t("dialog_desc_existing") : t("dialog_desc_new")}
        </AlertDialogDescription>
      </AlertDialogHeader>

      {hasExisting && (
        <>
          <div className="flex flex-col gap-2 rounded-lg border border-border/70 bg-card p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {t("dialog_existing_label")}
              </span>
              <SegmentedControl
                value={mode}
                onChange={(m) => { setMode(m); setText(m === "reuse" ? existingJobDescription : ""); }}
                aria-label={t("dialog_existing_label")}
                options={[
                  { value: "reuse", label: t("dialog_use_existing") },
                  { value: "new", label: t("dialog_use_new") },
                ]}
              />
            </div>
            {mode === "reuse" && (
              <p className="text-xs leading-relaxed text-foreground/80 line-clamp-4 whitespace-pre-line">
                {existingJobDescription}
              </p>
            )}
          </div>
          <Separator className="my-1" />
        </>
      )}

      {(mode === "new" || !hasExisting) && (
        <div className="flex flex-col gap-1.5">
          <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {t("dialog_input_label")}
          </label>
          {/* Même PromptInput que le sidebar (bordure thème + auto-grandissement). */}
          <PromptInput>
            <PromptInputTextarea
              autoFocus
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={t("dialog_input_placeholder")}
              minHeight={140}
              maxHeight={260}
            />
          </PromptInput>
          <span className="text-[10px] text-muted-foreground">
            {t("dialog_input_hint")}
          </span>
        </div>
      )}

      <Separator className="my-1" />

      {/* Modèle IA pour cet audit — même sélecteur compact (icône + nom). Affiché
          quel que soit le mode (réutilisation ou nouvelle offre). `elevated` pour
          que le menu passe au-dessus de l'overlay du dialog. */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground shrink-0">
            {t("dialog_model_label")}
          </span>
          <ModelSelect compact elevated menuContainer={dialogEl} model={model} onModelChange={onModelChange} />
        </div>
        {!hasKey && (
          <span className="text-[10px] text-warning text-right leading-tight">
            {t("dialog_no_key_deterministic")}
          </span>
        )}
      </div>

      <AlertDialogFooter>
        <Button variant="outline" size="sm" onClick={onCancel}>
          {t("dialog_cancel")}
        </Button>
        <Button
          variant="outline"
          size="sm"
          className={PRIMARY_OUTLINE}
          onClick={submit}
          disabled={!canSubmit}
        >
          <ScanText size={14} />
          {t("dialog_confirm")}
        </Button>
      </AlertDialogFooter>
    </AlertDialogContent>
  );
}

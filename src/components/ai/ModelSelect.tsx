"use client";

import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { AUTO_MODEL } from "@/lib/ai-models";
import { useApiKeys, useModelProvider } from "@/hooks/use-api-keys";
import { PROVIDER_META, PROVIDER_MODELS, providerForModel } from "@/hooks/use-ai-provider-config";
import type { AIProvider } from "@/types/cv";

/** Model id → display name, so the trigger shows the name, not the id. */
const MODEL_LABELS: Record<string, string> = Object.fromEntries(
  (Object.values(PROVIDER_MODELS) as { model: string; name: string }[][]).flat().map((m) => [m.model, m.name]),
);

interface ModelSelectProps {
  /** Identifiant de modèle sélectionné (le provider en découle). */
  model: string;
  /** Appelé avec le nouvel identifiant de modèle. */
  onModelChange: (model: string) => void;
  disabled?: boolean;
  /** Libellé optionnel affiché au-dessus du sélecteur. */
  label?: string;
  /** Classes du conteneur (label + sélecteur). */
  className?: string;
  /** Élève le menu au-dessus d'un dialog (z-index > overlay). */
  elevated?: boolean;
  /** Nœud de portail du menu — à passer dans un dialog modal pour que le
   *  popup reste dans le focus-trap (clic + clavier fonctionnels). */
  menuContainer?: HTMLElement | null;
  /** Mode icône seule (pour intégrer dans une barre de PromptInput) : déclencheur
   *  réduit à la pastille du provider, menu compact ouvert vers le bas. */
  compact?: boolean;
}

/**
 * Sélecteur unifié fournisseur + modèle IA (pastille de marque + groupes par
 * provider). Source unique — réutilisé par le sidebar IA, l'adaptation ATS et
 * le dialogue d'audit ATS pour ne JAMAIS dupliquer ce markup.
 */
export function ModelSelect({ model, onModelChange, disabled, label, className, elevated, menuContainer, compact }: ModelSelectProps) {
  const provider = useModelProvider(model);
  const tKeys = useTranslations("ApiKeys");
  const { hasKey } = useApiKeys();
  const isAuto = model === AUTO_MODEL;
  const labels = { ...MODEL_LABELS, [AUTO_MODEL]: tKeys("auto") };
  const selectedModel = isAuto || hasKey(provider) ? model : null;
  const missingKeyHint = tKeys("model_key_missing");
  const chooseModel = tKeys("choose_model");
  const changeModel = (value: string | null) => {
    if (value && (value === AUTO_MODEL || hasKey(providerForModel(value)))) onModelChange(value);
  };

  // Liste de groupes provider/modèles — identique aux deux modes (source unique).
  const groups = (Object.keys(PROVIDER_MODELS) as AIProvider[]).map((prov) => {
    const unavailable = !hasKey(prov);
    return (
      <SelectGroup key={prov}>
        <SelectLabel className="flex items-center gap-1.5">
          <span className="size-1.5 rounded-full" style={{ backgroundColor: PROVIDER_META[prov].color }} />
          {PROVIDER_META[prov].label}
          {PROVIDER_META[prov].free && (
            <span className="ml-auto rounded px-1 text-xs font-normal text-muted-foreground">
              {tKeys("free_badge")}
            </span>
          )}
        </SelectLabel>
        {PROVIDER_MODELS[prov].map((m) => (
          <SelectItem
            key={m.model}
            value={m.model}
            disabled={unavailable}
            title={unavailable ? missingKeyHint : undefined}
            aria-description={unavailable ? missingKeyHint : undefined}
            className={unavailable ? "data-disabled:pointer-events-auto data-disabled:cursor-not-allowed" : undefined}
          >
            {m.name}
          </SelectItem>
        ))}
      </SelectGroup>
    );
  });
  const options = <>
    <SelectItem value={AUTO_MODEL} title={tKeys("auto_desc")}>{tKeys("auto")}</SelectItem>
    {groups}
  </>;

  // ── Mode icône seule (barre de PromptInput) ──
  if (compact) {
    return (
      <Select value={selectedModel} items={labels} onValueChange={changeModel} disabled={disabled}>
        <SelectTrigger
          size="xs"
          className={cn("min-w-[5.5rem] max-w-[150px]", className)}
          title={isAuto ? tKeys("auto_desc") : selectedModel ? PROVIDER_META[provider].label : missingKeyHint}
          aria-label={chooseModel}
        >
          {selectedModel && !isAuto && <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: PROVIDER_META[provider].color }} />}
          {/* Nom du modèle sélectionné, tronqué si trop long. */}
          <SelectValue className="truncate" placeholder={chooseModel} />
        </SelectTrigger>
        <SelectContent
          side="top"
          align="start"
          sideOffset={6}
          alignItemWithTrigger={false}
          container={menuContainer ?? undefined}
          positionerClassName={elevated ? "z-[110] pointer-events-auto" : undefined}
          className="w-60 max-h-80"
        >
          {options}
        </SelectContent>
      </Select>
    );
  }

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      {label && (
        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground pl-0.5">
          {label}
        </span>
      )}
      <Select value={selectedModel} items={labels} onValueChange={changeModel} disabled={disabled}>
        <SelectTrigger className="h-10 w-full px-3" aria-label={label ?? chooseModel}
          title={selectedModel ? undefined : missingKeyHint}>
          <span className="flex items-center gap-2.5 min-w-0">
            {selectedModel && !isAuto && <span
              className="size-2 shrink-0 rounded-full"
              style={{ backgroundColor: PROVIDER_META[provider].color }}
            />}
            <span className="flex flex-col items-start min-w-0 leading-tight">
              {selectedModel && !isAuto && <span className="text-xs text-muted-foreground truncate">{PROVIDER_META[provider].label}</span>}
              <SelectValue className="text-[13px] font-medium" placeholder={chooseModel} />
            </span>
          </span>
        </SelectTrigger>
        <SelectContent
          alignItemWithTrigger={false}
          container={menuContainer ?? undefined}
          positionerClassName={elevated ? "z-[110] pointer-events-auto" : undefined}
          className="max-h-80"
        >
          {options}
        </SelectContent>
      </Select>
    </div>
  );
}

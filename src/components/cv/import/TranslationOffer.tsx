"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import type { AIProvider } from "@/types/cv";
import { aiBackups } from "@/lib/ai-fallback";
import { ApiError, fetchJson } from "@/lib/api-error";
import { useProviderNames } from "@/hooks/use-ai-provider-config";
import { useErrorText } from "@/hooks/use-error-text";
import { importWarnings, type ImportedCV, type ImportResult } from "@/lib/cv-import/schema";
import { translatedCopy, translationFields } from "@/lib/cv-import/translation";
import { Button } from "@/components/ui/button";
import { ImportReview } from "./ImportReview";
import type { ImportTarget } from "./CVImportView";

interface Props {
  fromAssistant?: boolean;
  source: ImportedCV;
  provider: AIProvider;
  model: string;
  apiKey?: string;
  separateProfile: boolean;
  onSettings: () => void;
  onClose: () => void;
  onSave: (cv: ImportedCV, target: ImportTarget) => Promise<void>;
}

export function TranslationOffer({ fromAssistant, source, provider, model, apiKey, separateProfile, onSettings, onClose, onSave }: Props) {
  const t = useTranslations("CVImport");
  const destinations = useProviderNames(provider);
  const describe = useErrorText();
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const canTranslate = translationFields(source).length > 0;
  const target = source.language === "fr" ? "en" : "fr";
  const lang = t(target === "en" ? "lang_en" : "lang_fr");

  useEffect(() => {
    heading.current?.focus();
    return () => request.current?.abort();
  }, [preview]);

  const run = async (action: () => Promise<void>) => {
    setError("");
    setBusy(true);
    try { await action(); }
    catch (failure) { setError(describe(failure).message); }
    finally { setBusy(false); }
  };

  const translate = () => run(async () => {
    const controller = new AbortController();
    request.current = controller;
    const fields = translationFields(source);
    if (!fields.length) throw new ApiError("too_short");
    const result = await fetchJson("/api/translate-cv", {
      method: "POST", signal: controller.signal, headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fields, target, provider, model, apiKey, backups: aiBackups(provider) }),
    }, (v): v is { fields: string[] } => {
      const values = (v as { fields?: unknown })?.fields;
      return Array.isArray(values) && values.every((value) => typeof value === "string");
    });
    if (controller.signal.aborted) return;
    const cv = translatedCopy(source, target, result.fields);
    if (!cv) {
      throw new ApiError("invalid_output");
    }
    setPreview({ cv, warnings: importWarnings(cv) });
  });

  return (
    <section className="absolute inset-0 overflow-y-auto bg-workspace p-4 sm:p-8" aria-labelledby="import-title"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented && !(busy && preview)) {
          event.preventDefault();
          onClose();
        }
      }}>
      <div className={`mx-auto flex flex-col gap-4 rounded-lg border border-divider bg-elevated p-5 ${preview ? "max-w-3xl" : "mt-[10vh] max-w-lg"}`}>
        <h2 id="import-title" ref={heading} tabIndex={-1} className="text-base font-semibold outline-none">
          {canTranslate ? t(preview ? "translation_review" : fromAssistant ? "translation_current" : "translation_offer", { lang }) : t(fromAssistant ? "translation_empty" : "toast_applied")}
        </h2>
        {preview ? (
          <ImportReview result={preview} translation canCreateProfile={separateProfile} applying={busy}
            onRestart={onClose} onApply={(cv, destination) => void run(() => onSave(cv, destination))} />
        ) : (
          <>
            <p className="text-sm text-muted-foreground">{canTranslate ? t("translation_privacy", { provider: destinations }) : t("translation_empty")}</p>
            {canTranslate && <p className="text-sm">{t(separateProfile ? "translation_separate" : "translation_language")}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" onClick={onClose}>{t(busy ? "translation_cancel" : fromAssistant ? "cancel" : "translation_skip")}</Button>
              {canTranslate && <Button disabled={busy} onClick={apiKey ? translate : onSettings}>
                {t(busy ? "translation_running" : apiKey ? "translation_action" : "translation_settings", { lang })}
              </Button>}
            </div>
          </>
        )}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </div>
    </section>
  );
}

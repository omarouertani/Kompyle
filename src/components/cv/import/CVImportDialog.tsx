"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import {
  AlertTriangle,
  Check,
  ClipboardPaste,
  FileText,
  FileUp,
  RotateCcw,
  ScanText,
  ShieldCheck,
  X,
} from "@/components/icons";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/motion";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { ApiKeysDialog } from "@/components/ApiKeysDialog";
import { cn } from "@/lib/utils";
import { PRIMARY_OUTLINE } from "@/lib/ui-styles";
import type { AIProvider } from "@/types/cv";
import { defaultModelFor, getModelName } from "@/lib/ai-models";
import { backupProvidersFor } from "@/lib/ai-fallback";
import { PROVIDER_META } from "@/hooks/use-ai-provider-config";
import { useApiKeys } from "@/hooks/use-api-keys";
import { useCVImport, type ImportErrorState } from "@/hooks/use-cv-import";
import { IMPORT_ACCEPT } from "@/lib/cv-import/limits";
import type { ImportedCV } from "@/lib/cv-import/schema";
import { ImportReview } from "./ImportReview";

export type ImportTarget = { mode: "replace" } | { mode: "new"; profileName: string };

interface CVImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Fichier déposé sur l'éditeur : lu dès l'ouverture (localement). */
  initialFile?: File | null;
  provider: AIProvider;
  model: string;
  apiKey: string | undefined;
  /** Création d'un nouveau profil possible (base de données disponible). */
  canCreateProfile: boolean;
  /** Applique le CV importé ; renvoie false si l'application a échoué (dialog laissé ouvert). */
  onApply: (cv: ImportedCV, target: ImportTarget, pageCount?: number) => Promise<boolean> | boolean;
}

/** Raisons d'échec pour lesquelles un autre provider a une vraie chance de réussir. */
const RETRYABLE_ELSEWHERE = new Set(["rate_limit", "quota", "model_unavailable", "timeout", "server", "network", "empty", "unknown", "auth"]);

/**
 * Import d'un CV existant en trois temps : choisir (fichier ou texte collé, lu
 * dans le navigateur) → analyse par le provider IA choisi (après avertissement
 * explicite) → vérification des champs extraits avant de remplacer le CV.
 */
export function CVImportDialog({ open, onOpenChange, initialFile, provider, model, apiKey, canCreateProfile, onApply }: CVImportDialogProps) {
  const t = useTranslations("CVImport");
  const tErr = useTranslations("AIErrors");
  const imp = useCVImport({ provider, model, apiKey });
  const { readFile, reset } = imp;
  const { keys } = useApiKeys();
  const [source, setSource] = useState<"file" | "paste">("file");
  const [pasted, setPasted] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [applying, setApplying] = useState(false);
  // Provider réellement utilisé pour la dernière analyse (après « Réessayer avec… »).
  const [activeProvider, setActiveProvider] = useState<AIProvider>(provider);
  const inputRef = useRef<HTMLInputElement>(null);

  // Fichier déposé sur l'éditeur : lu (localement) dès l'ouverture.
  useEffect(() => {
    if (open && initialFile) void readFile(initialFile);
  }, [open, initialFile, readFile]);

  const providerLabel = PROVIDER_META[provider]?.label ?? provider;
  const modelLabel = getModelName(model);
  const busy = imp.phase === "reading" || imp.phase === "analyzing" || applying;
  const others = backupProvidersFor(provider);

  // Fermeture : requête abandonnée et texte du CV oublié.
  const close = () => {
    reset();
    setSource("file");
    setPasted("");
    setActiveProvider(provider);
    onOpenChange(false);
  };

  const restart = () => {
    imp.reset();
    setPasted("");
    setActiveProvider(provider);
  };

  const errorMessage = (e: ImportErrorState): string => {
    if (e.code === "missing_key") return tErr("missing_key");
    if (e.failure) {
      if (e.failure.reason === "rate_limit" && e.failure.retryAfterSeconds !== undefined) {
        return tErr("rate_limit_retry", { seconds: e.failure.retryAfterSeconds });
      }
      return tErr(e.failure.reason);
    }
    return t.has(`error_${e.code}`) ? t(`error_${e.code}`) : t("error_ai_failed");
  };

  /** Relance l'analyse chez un autre provider dont l'utilisateur a la clé. */
  const retryWith = (p: AIProvider) => {
    setActiveProvider(p);
    void imp.analyze({ provider: p, model: defaultModelFor(p), apiKey: keys[p] ?? "" });
  };

  const canRetryElsewhere =
    !!imp.error && imp.phase === "ready" && others.length > 0 &&
    (imp.error.code === "ai_failed" || imp.error.code === "invalid_output" || imp.error.code === "network" || RETRYABLE_ELSEWHERE.has(imp.error.failure?.reason ?? ""));

  const apply = async (cv: ImportedCV, target: ImportTarget) => {
    setApplying(true);
    try {
      const ok = await onApply(cv, target, imp.source?.pageCount);
      if (ok) close();
    } finally {
      setApplying(false);
    }
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void imp.readFile(file);
  };

  const analyzingLabel = PROVIDER_META[activeProvider]?.label ?? activeProvider;

  return (
    <AlertDialog open={open} onOpenChange={(o) => (o ? onOpenChange(true) : close())}>
      <AlertDialogContent
        className="sm:max-w-xl max-h-[90vh] overflow-y-auto"
        onEscapeKeyDown={(e) => { if (applying) e.preventDefault(); }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2 text-base">
            <FileUp size={18} strokeWidth={1.75} className="text-primary" />
            {t("title")}
          </AlertDialogTitle>
          <AlertDialogDescription>{imp.phase === "review" ? t("review_subtitle") : t("subtitle")}</AlertDialogDescription>
        </AlertDialogHeader>

        {/* ── 1. Choisir un fichier ou coller le texte ─────────────────────── */}
        {(imp.phase === "choose" || imp.phase === "reading") && (
          <div className="flex flex-col gap-3">
            <SegmentedControl
              fullWidth
              value={source}
              onChange={setSource}
              aria-label={t("title")}
              options={[
                { value: "file", label: t("tab_file"), icon: <FileUp size={13} /> },
                { value: "paste", label: t("tab_paste"), icon: <ClipboardPaste size={13} /> },
              ]}
            />

            {source === "file" ? (
              <label
                onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                onDragLeave={() => setDragOver(false)}
                onDrop={onDrop}
                data-icon-trigger
                className={cn(
                  "group flex cursor-pointer flex-col items-center justify-center gap-2.5 rounded-xl border-2 border-dashed bg-card px-4 py-9 text-center transition-colors",
                  dragOver ? "border-primary bg-primary/[0.06]" : "border-border hover:border-primary/50",
                  imp.phase === "reading" && "pointer-events-none opacity-70",
                )}
              >
                {imp.phase === "reading" ? (
                  <>
                    <Spinner size={22} className="text-primary" />
                    <span className="text-sm font-medium">{t("reading")}</span>
                  </>
                ) : (
                  <>
                    <FileUp size={30} strokeWidth={1.5} className="text-primary" />
                    <span className="text-sm font-semibold text-foreground">{t("drop_title")}</span>
                    <span className="text-xs text-muted-foreground">{t("drop_formats")}</span>
                    <span className={cn("mt-1 inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors", PRIMARY_OUTLINE)}>
                      <FileText size={13} />
                      {t("choose_file")}
                    </span>
                  </>
                )}
                <input
                  ref={inputRef}
                  type="file"
                  accept={IMPORT_ACCEPT}
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void imp.readFile(file);
                    e.target.value = "";
                  }}
                />
              </label>
            ) : (
              <div className="flex flex-col gap-2">
                <textarea
                  autoFocus
                  value={pasted}
                  onChange={(e) => setPasted(e.target.value)}
                  placeholder={t("paste_placeholder")}
                  className="min-h-44 w-full resize-y rounded-xl border border-border bg-card px-3.5 py-3 text-sm leading-relaxed shadow-xs focus:border-primary/50 focus:outline-none focus:ring-2 focus:ring-ring/30"
                />
                <Button
                  variant="outline"
                  size="sm"
                  className={cn("h-8 self-end rounded-lg text-xs", PRIMARY_OUTLINE)}
                  disabled={!pasted.trim() || busy}
                  onClick={() => imp.submitPastedText(pasted)}
                >
                  <Check size={13} />
                  {t("paste_use")}
                </Button>
              </div>
            )}

            <p className="text-[11px] leading-relaxed text-muted-foreground">{t("scanned_hint")}</p>
            {imp.error && <ErrorBox message={errorMessage(imp.error)} />}
          </div>
        )}

        {/* ── 2. Texte prêt : confidentialité, puis envoi au provider ────────── */}
        {(imp.phase === "ready" || imp.phase === "analyzing") && imp.source && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-3 rounded-xl border border-border/70 bg-card px-3.5 py-3 shadow-xs">
              <FileText size={20} strokeWidth={1.75} className="shrink-0 text-primary" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{imp.source.fileName ?? t("pasted_text")}</p>
                <p className="text-xs text-muted-foreground">
                  {t("chars_read", { count: imp.source.text.length })}
                  {imp.source.truncated && ` · ${t("truncated")}`}
                </p>
              </div>
              {imp.phase === "ready" && (
                <Button variant="ghost" size="sm" className="h-8 rounded-lg text-xs text-muted-foreground" onClick={restart}>
                  <RotateCcw size={13} />
                  {t("change_file")}
                </Button>
              )}
            </div>

            {imp.phase === "ready" ? (
              <>
                <div className="flex gap-2.5 rounded-xl border border-border/70 bg-card px-3.5 py-3 text-xs leading-relaxed text-foreground">
                  <ShieldCheck size={16} strokeWidth={1.75} className="mt-0.5 shrink-0 text-primary" />
                  <p>{t("privacy_notice", { provider: providerLabel, model: modelLabel })}</p>
                </div>
                {!apiKey?.trim() && (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-warning">
                    <span className="flex-1">{tErr("missing_key")}</span>
                    <ApiKeysDialog />
                  </div>
                )}
                {imp.error && (
                  <ErrorBox message={errorMessage(imp.error)}>
                    {canRetryElsewhere && (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] text-muted-foreground">{t("retry_elsewhere")}</span>
                        {others.map((p) => (
                          <button
                            key={p}
                            type="button"
                            onClick={() => retryWith(p)}
                            className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 text-[11px] font-semibold text-foreground shadow-xs transition-colors hover:border-primary/40 hover:text-primary"
                          >
                            <span className="size-2 rounded-full" style={{ backgroundColor: PROVIDER_META[p].color }} />
                            {PROVIDER_META[p].label}
                          </button>
                        ))}
                      </div>
                    )}
                  </ErrorBox>
                )}
              </>
            ) : (
              <ol className="flex flex-col gap-2.5 rounded-xl border border-border/70 bg-card px-3.5 py-3 text-sm" aria-live="polite">
                <Step done label={t("step_read")} />
                <Step active label={t("step_analyze", { provider: analyzingLabel })} />
                <Step label={t("step_review")} />
                <p className="pl-6 text-xs text-muted-foreground">{t("analyze_hint")}</p>
              </ol>
            )}
          </div>
        )}

        {/* ── 3. Vérification avant d'appliquer ───────────────────────────────── */}
        {imp.phase === "review" && imp.result && (
          <ImportReview
            result={imp.result}
            canCreateProfile={canCreateProfile}
            applying={applying}
            onRestart={restart}
            onApply={apply}
          />
        )}

        {imp.phase !== "review" && (
          <AlertDialogFooter>
            {imp.phase === "analyzing" ? (
              <Button variant="outline" size="sm" className="h-8 rounded-lg text-xs" onClick={imp.cancelAnalysis}>
                <X size={13} />
                {t("cancel_analysis")}
              </Button>
            ) : (
              <Button variant="ghost" size="sm" className="h-8 rounded-lg text-xs text-muted-foreground" onClick={close}>
                {t("cancel")}
              </Button>
            )}
            {(imp.phase === "ready" || imp.phase === "analyzing") && (
              <Button
                variant="outline"
                size="sm"
                className={cn("h-8 rounded-lg text-xs", PRIMARY_OUTLINE)}
                onClick={() => { setActiveProvider(provider); void imp.analyze(); }}
                disabled={imp.phase === "analyzing" || !apiKey?.trim()}
              >
                {imp.phase === "analyzing" ? <Spinner size={13} /> : <ScanText size={14} />}
                {t("analyze", { provider: providerLabel })}
              </Button>
            )}
          </AlertDialogFooter>
        )}
      </AlertDialogContent>
    </AlertDialog>
  );
}

function ErrorBox({ message, children }: { message: string; children?: React.ReactNode }) {
  return (
    <div role="alert" className="rounded-xl border border-destructive/30 bg-card px-3.5 py-2.5 text-xs">
      <div className="flex gap-2 text-destructive">
        <AlertTriangle size={14} className="mt-0.5 shrink-0" />
        <p className="leading-relaxed">{message}</p>
      </div>
      {children}
    </div>
  );
}

function Step({ label, done, active }: { label: string; done?: boolean; active?: boolean }) {
  return (
    <li className={cn("flex items-center gap-2", !done && !active && "text-muted-foreground")}>
      <span className="flex size-4 items-center justify-center">
        {done ? <Check size={14} className="text-success" /> : active ? <Spinner size={13} className="text-primary" /> : <span className="size-1.5 rounded-full bg-border" />}
      </span>
      {label}
    </li>
  );
}

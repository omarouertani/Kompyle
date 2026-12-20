"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowLeft, ChevronRight, RotateCcw, ScanText, Sparkles } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { useProviderNames } from "@/hooks/use-ai-provider-config";
import { useErrorText } from "@/hooks/use-error-text";
import type { useCVImport } from "@/hooks/use-cv-import";
import type { Crop } from "@/lib/cv-import/images";
import type { Correction } from "@/lib/cv-import/corrections";
import { MAX_IMPORT_TEXT_CHARS } from "@/lib/cv-import/limits";
import { aiBackups } from "@/lib/ai-fallback";
import { fetchJson } from "@/lib/api-error";
import type { AIProvider } from "@/types/cv";
import { cn } from "@/lib/utils";

export type ImportAI = { provider: AIProvider; model: string; apiKey?: string };
type ImportState = ReturnType<typeof useCVImport>;

function Preview({ image, className }: { image: Blob; className: string }) {
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(image);
    if (ref.current) ref.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [image]);
  // eslint-disable-next-line @next/next/no-img-element
  return <img alt="" ref={ref} className={className} />;
}

export function PageStrip({ imp }: { imp: ImportState }) {
  const t = useTranslations("CVImport");
  const { index, select, source, phase } = imp;
  const pages = source!.pages;
  const current = pages[index];
  const missing = pages.flatMap((p, i) => p.text.trim() ? [] : [i + 1]);
  const small = pages.flatMap((p, i) => p.lowResolution && p.text.trim() ? [i + 1] : []);
  const [crop, setCrop] = useState<Crop | null>(null);
  const ready = phase === "ready";
  const move = (to: number) => {
    const next = [...pages];
    next.splice(to, 0, ...next.splice(index, 1));
    imp.updatePages(next);
    select(to);
  };
  return <div className="flex flex-col gap-2">
    {missing.length > 0 && <p role="status" className="rounded-md border border-warning-border bg-warning-bg text-warning p-2 text-xs leading-relaxed">
      {t("unread_pages", { pages: missing.join(", ") })}
    </p>}
    {small.length > 0 && <p role="status" className="rounded-md border border-warning-border bg-warning-bg text-warning p-2 text-xs leading-relaxed">
      {t("small_pages", { pages: small.join(", ") })}
    </p>}
    {pages.length > 1 && <div className="flex items-center gap-2">
      {ready && <Button size="xs" variant="outline" aria-label={t("earlier")} disabled={!index} onClick={() => move(index - 1)}><ArrowLeft /></Button>}
      <div className="flex flex-1 gap-2 overflow-x-auto py-1">
        {pages.map((page, i) => <button key={i} aria-label={t("page", { n: i + 1 })} aria-pressed={index === i}
          className={cn("relative shrink-0 overflow-hidden rounded border-2 bg-panel", index === i ? "border-primary" : "border-divider hover:border-primary/60")}
          onClick={() => { setCrop(null); select(i); }}>
          {page.image && <Preview image={page.image} className="h-12 w-10 object-cover object-top" />}
          <span className={cn("block px-2 text-xs tabular-nums", page.lowResolution || !page.text.trim() || (page.confidence ?? 100) < 75 ? "bg-warning-bg text-warning" : "bg-selected")}>{i + 1}</span>
        </button>)}
      </div>
      {ready && <Button size="xs" variant="outline" aria-label={t("later")} disabled={index === pages.length - 1} onClick={() => move(index + 1)}><ChevronRight /></Button>}
    </div>}
    {current.image && <div className="flex justify-center rounded-lg border border-divider bg-workspace p-2">
      <div className="relative overflow-hidden rounded-sm shadow-sm">
        <Preview image={current.image} className="block max-h-[45vh] max-w-full" />
        {crop && <div className="absolute border-2 border-primary shadow-[0_0_0_100vmax_rgb(0_0_0/0.5)]"
          style={{ inset: [crop[1],crop[2],crop[3],crop[0]].map(v => v + "%").join(" ") }} />}
      </div>
    </div>}
    {ready && current.image && <>
      {crop && <div className="grid grid-cols-2 gap-3 rounded-md border border-divider bg-panel p-3">
        {(["left","top","right","bottom"] as const).map((key, i) => <label key={key} className="flex flex-col gap-1 text-xs text-muted-foreground">
          {t(key)} · {crop[i]}%
          <input type="range" className="h-2 w-full cursor-pointer accent-[var(--primary)]" max={45} value={crop[i]} onChange={e => {
            const next: Crop = [...crop]; next[i] = Number(e.target.value); setCrop(next);
          }} />
        </label>)}
      </div>}
      <div className="flex flex-wrap gap-1">
        {current.original && !crop && <Button size="xs" variant="ghost" onClick={() =>
          imp.updatePages(pages.map(p => p === current ? current.original! : p))}>{t("restore_scan")}</Button>}
        {!crop && <Button size="xs" variant="ghost" onClick={() => imp.retry(-90, [0,0,0,0])}><RotateCcw />{t("rotate")}</Button>}
        <Button size="xs" variant="ghost" onClick={() => setCrop(crop ? null : [0,0,0,0])}>{t(crop ? "cancel" : "crop")}</Button>
        <Button size="xs" variant="outline" onClick={() => imp.retry(0, crop ?? [0,0,0,0])}><ScanText />{t(crop ? "crop_scan" : "rescan")}</Button>
      </div>
    </>}
    {phase === "review" && <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-muted-foreground">{current.text}</p>}
  </div>;
}

export function ScanEditor({ imp, ai, onSettings }: { imp: ImportState; ai: ImportAI; onSettings: () => void }) {
  const t = useTranslations("CVImport");
  const destinations = useProviderNames(ai.provider);
  const describe = useErrorText();
  const pages = imp.source!.pages;
  const current = pages[imp.index];
  const { text, confidence } = current;
  const sensitive = current.lowResolution ? text.match(/[^\s]+@[^\s]+|\b(?:19|20)\d{2}\b/g) ?? [] : [];
  const uncertain = [...new Set([...sensitive, ...(current.uncertain ?? [])])];
  const field = useRef<HTMLTextAreaElement>(null);
  const request = useRef<AbortController | null>(null);
  const [edits, setEdits] = useState<Correction[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => () => request.current?.abort(), []);
  const update = (value: string) => {
    setEdits(null);
    setError("");
    imp.updatePages(pages.map(p => p === current ? { ...p, text: value } : p));
  };
  const correct = async () => {
    const controller = request.current = new AbortController();
    setBusy(true);
    setError("");
    try {
      const response = await fetchJson("/api/correct-scan", {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
        body: JSON.stringify({ text, ...ai, backups: aiBackups(ai.provider) }),
      }, (v): v is { edits: Correction[] } => Array.isArray((v as { edits?: unknown })?.edits));
      if (!controller.signal.aborted) setEdits(response.edits);
    } catch (e) {
      if (!controller.signal.aborted) setError(describe(e).message);
    } finally {
      if (request.current === controller) setBusy(false);
    }
  };
  return <div className="flex flex-col gap-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <label htmlFor="scan-editor" className="text-sm font-medium">{t("preview_excerpt")}</label>
      {confidence !== undefined && <span className={cn("rounded-full px-2 py-1 text-xs font-medium", confidence < 75 ? "bg-warning-bg text-warning" : "bg-selected text-primary")}>
        {t("confidence", { n: confidence })}
      </span>}
    </div>
    {confidence !== undefined && (confidence < 75 || !text.trim()) && <p className="text-xs text-muted-foreground">{t("low")}</p>}
    <textarea id="scan-editor" ref={field} value={text} disabled={busy || imp.phase !== "ready"} onChange={e => update(e.target.value)}
      className="min-h-64 h-[38vh] resize-y rounded-lg border border-input bg-elevated p-4 text-sm leading-relaxed" />
    {uncertain.some(word => text.includes(word)) && <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <span className="text-muted-foreground">{t("uncertain")}</span>
      {uncertain.filter(word => text.includes(word)).map(word => <button key={word}
        className="max-w-full truncate rounded-md bg-warning-bg text-warning px-2 py-1 hover:bg-warning-border"
        onClick={() => {
          const pos = text.indexOf(word);
          field.current?.focus();
          field.current?.setSelectionRange(pos, pos + word.length);
        }}>{word}</button>)}
    </div>}
    {confidence !== undefined && text.trim() && text.length <= MAX_IMPORT_TEXT_CHARS && <div className="space-y-2 rounded-lg border border-divider bg-elevated p-3 text-xs">
      <p className="leading-relaxed text-muted-foreground">{t("correct_notice", { provider: destinations })}</p>
      {!ai.apiKey ? <Button size="xs" variant="outline" onClick={onSettings}>{t("translation_settings")}</Button>
        : busy ? <Button size="xs" variant="outline" onClick={() => { request.current?.abort(); setBusy(false); }}>{t("cancel")}</Button>
        : edits === null ? <Button size="sm" variant="outline" onClick={correct}><Sparkles />{t("correct")}</Button>
        : <>
          {!edits.length && <p>{t("no_change")}</p>}
          {edits.map(edit => <div key={edit.before} className="flex flex-wrap items-center gap-2 break-all">
            <del className="text-muted-foreground">{edit.before}</del><ChevronRight size={12} />
            <ins className="whitespace-pre-wrap text-primary">{edit.after}</ins>
          </div>)}
          {!!edits.length && <Button size="xs" onClick={() => {
            let next = text;
            for (const { before, after } of [...edits].sort((a,b) => text.indexOf(b.before) - text.indexOf(a.before))) {
              const pos = text.indexOf(before);
              next = next.slice(0, pos) + after + next.slice(pos + before.length);
            }
            update(next);
          }}>{t("accept_edits")}</Button>}
          <Button size="xs" variant="ghost" onClick={() => setEdits(null)}>{t("cancel")}</Button>
        </>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
    </div>}
  </div>;
}

"use client";

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { LayoutTemplate, Plus, Trash2, Upload, X } from "@/components/icons";
import { toolbarPill } from "./canvas/toolbar-styles";
import type { CoverLetterData, CoverLetterTemplateId, CVTheme, PersonalInfo } from "@/types/cv";
import { defaultLetterDate } from "./CoverLetterTemplate";
import { displayUrl, fillNamePlaceholders, letterSender } from "@/lib/letter-content";
import { HEADER_LINE_GAP, SHORT_RULE, letterLayout } from "@/lib/letter-layout";
import { FONT_FAMILIES } from "./canvas/ThemePanel";
import { resizeImageToDataUrl } from "@/utils/resize-image";
import { cn } from "@/lib/utils";

/** Largeur d'une page A4 en px CSS (595,28 pt). Les mesures ci-dessous
 *  reprennent celles du PDF (CoverLetterTemplate) converties pt → px. */
const PT = 96 / 72;
const A4_W = 595.28 * PT;
const A4_H = 841.89 * PT;
const pt = (v: number) => `${v * PT}px`;

/**
 * Champ de texte éditable SUR la page (texte brut uniquement : le PDF de la
 * lettre n'interprète pas le HTML). Le DOM n'est réécrit qu'hors édition, pour
 * ne jamais déplacer le curseur pendant la frappe.
 */
function LetterField({
  value,
  onChange,
  placeholder,
  className,
  style,
  multiline = false,
  ariaLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
  style?: React.CSSProperties;
  multiline?: boolean;
  ariaLabel?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const focused = useRef(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (el && !focused.current && el.innerText !== value) el.innerText = value;
  }, [value]);

  return (
    <div
      ref={ref}
      role="textbox"
      aria-label={ariaLabel ?? placeholder}
      aria-multiline={multiline}
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      data-placeholder={placeholder}
      spellCheck
      onFocus={() => (focused.current = true)}
      onBlur={(e) => {
        focused.current = false;
        const text = e.currentTarget.innerText.replace(/\n+$/, "");
        if (text !== value) onChange(text);
      }}
      onInput={(e) => onChange(e.currentTarget.innerText)}
      onKeyDown={(e) => {
        if (!multiline && e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      className={cn(
        "rounded-sm outline-none whitespace-pre-wrap break-words transition-shadow",
        "hover:ring-1 hover:ring-primary/30 focus:ring-2 focus:ring-primary/50",
        "empty:before:content-[attr(data-placeholder)] empty:before:text-zinc-400 empty:before:italic",
        className
      )}
      style={style}
    />
  );
}

interface CoverLetterCanvasProps {
  data: CoverLetterData;
  onChange: (data: CoverLetterData) => void;
  personalInfo: PersonalInfo;
  theme?: CVTheme;
  locale: string;
  subjectPrefix: string;
}

/**
 * Éditeur « canvas » de la lettre de motivation : la page A4 telle qu'elle sera
 * exportée, éditable directement (texte, modèle, signature, paragraphes). Plus
 * limité que le canvas du CV : une lettre n'a pas de blocs libres à placer.
 */
export function CoverLetterCanvas({ data, onChange, personalInfo, theme, locale, subjectPrefix }: CoverLetterCanvasProps) {
  const t = useTranslations("LetterBuilder");
  const hostRef = useRef<HTMLDivElement>(null);
  const signatureInput = useRef<HTMLInputElement>(null);
  const [scale, setScale] = useState(1);
  const [signatureError, setSignatureError] = useState(false);

  // La page s'adapte à la largeur disponible (jamais agrandie au-delà de 100 %).
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const ro = new ResizeObserver(([entry]) => setScale(Math.min(1, (entry.contentRect.width - 32) / A4_W)));
    ro.observe(host);
    return () => ro.disconnect();
  }, []);

  const set = <K extends keyof CoverLetterData>(key: K, value: CoverLetterData[K]) => onChange({ ...data, [key]: value });
  const setParagraph = (i: number, v: string) => set("paragraphs", data.paragraphs.map((p, j) => (j === i ? v : p)));

  const variant = (data.template ?? "classic") as CoverLetterTemplateId;
  const L = letterLayout(variant, theme);
  const H = L.header;
  const C = L.colors;
  const fontFamily = FONT_FAMILIES[variant === "folio" ? "serif" : theme?.fontFamily ?? "sans"]?.stack;
  const onBand = H.band;
  // Mêmes lignes d'en-tête que le PDF (lib/letter-content).
  const sender = letterSender(personalInfo);
  const centered = H.align === "center";
  const headerDetail = [sender.name, data.recipientCompany?.trim()].filter(Boolean).join(" · ");

  // Hauteur réelle du contenu → repères de saut de page (même zone utile que le PDF).
  const pageRef = useRef<HTMLDivElement>(null);
  const [contentH, setContentH] = useState(A4_H);
  useEffect(() => {
    const el = pageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setContentH(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const usable = (A4_H / PT - L.margin.top - L.margin.bottom) * PT;
  const pages = Math.max(1, Math.ceil((contentH - (L.margin.top + L.margin.bottom) * PT) / usable - 0.001));

  return (
    <div className="@container flex min-h-0 flex-1 justify-center bg-workspace p-3 @3xl:p-6">
      {/* One centred composition, like the ATS view: shared header, the
          letter tools, then the page. */}
      <section
        aria-labelledby="letter-title"
        className="flex min-h-0 w-full max-w-[1180px] flex-col overflow-hidden rounded-lg border border-divider bg-elevated"
      >
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-divider bg-chrome px-4">
        <h2 id="letter-title" className="shrink-0 text-sm font-semibold text-foreground">{t("title")}</h2>
        {headerDetail && (
          <>
            <span className="h-4 w-px shrink-0 bg-divider" aria-hidden />
            <span className="min-w-0 truncate text-xs text-muted-foreground" title={headerDetail}>{headerDetail}</span>
          </>
        )}
      </header>
      <div
        role="toolbar"
        aria-label={t("toolbar_label")}
        className="w-full shrink-0 border-b border-divider bg-elevated"
      >
        <div className="flex min-h-11 min-w-0 flex-wrap items-center gap-1 px-3 py-1 @3xl:px-4">
          <div role="group" aria-label={t("template")} className="flex shrink-0 items-center gap-0.5">
            <LayoutTemplate size={14} className="mr-1 shrink-0 text-muted-foreground" aria-hidden />
            {(["classic", "modern", "folio"] as CoverLetterTemplateId[]).map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={variant === id}
                onClick={() => set("template", id)}
                className={toolbarPill(variant === id)}
              >
                {t(`template_${id}`)}
              </button>
            ))}
          </div>

          <span className="mx-1 h-4 w-px shrink-0 bg-divider" aria-hidden />

          <button
            type="button"
            onClick={() => set("paragraphs", [...data.paragraphs, t("new_paragraph")])}
            className={toolbarPill(false)}
            title={t("add_paragraph")}
          >
            <Plus size={14} />
            <span className="truncate">{t("add_paragraph")}</span>
          </button>

          <button
            type="button"
            onClick={() => signatureInput.current?.click()}
            className={toolbarPill(false)}
            title={t("signature_hint")}
          >
            <Upload size={14} />
            <span className="truncate">{data.signature ? t("signature_change") : t("signature_add")}</span>
          </button>
          {data.signature && (
            <button
              type="button"
              onClick={() => set("signature", undefined)}
              className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
              title={t("signature_remove")}
              aria-label={t("signature_remove")}
            >
              <X size={14} />
            </button>
          )}
          <input
            ref={signatureInput}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              try {
                setSignatureError(false);
                set("signature", await resizeImageToDataUrl(file, 400, 0.9, "png"));
              } catch {
                setSignatureError(true);
              }
            }}
          />
          {signatureError && <span role="alert" className="ml-2 truncate text-xs text-destructive">{t("signature_error")}</span>}
        </div>
      </div>

      {/* Page A4 éditable : mêmes marges, tailles et espacements que le PDF (lib/letter-layout). */}
      <div ref={hostRef} className="scrollbar-thin min-h-0 flex-1 overflow-auto bg-panel py-6">
        <div className="mx-auto" style={{ width: A4_W * scale, height: Math.max(A4_H, contentH) * scale }}>
          <div
            ref={pageRef}
            className="cv-page-shadow relative origin-top-left"
            style={{
              width: A4_W,
              minHeight: A4_H,
              transform: `scale(${scale})`,
              fontFamily,
              fontSize: pt(L.fontSize),
              lineHeight: L.lineHeight,
              color: C.text,
              backgroundColor: C.page,
              padding: `${pt(L.margin.top)} ${pt(L.margin.x)} ${pt(L.margin.bottom)}`,
            }}
          >
            {/* Repères de saut de page (jamais dans le PDF) */}
            {Array.from({ length: pages - 1 }, (_, i) => (
              <div
                key={i}
                aria-hidden
                className="pointer-events-none absolute inset-x-0 border-t border-dashed border-zinc-400/70"
                style={{ top: L.margin.top * PT + usable * (i + 1) }}
              >
                <span className="absolute right-2 -top-2.5 rounded bg-zinc-100 px-1.5 text-[10px] font-medium text-zinc-500">{t("page_break", { page: i + 2 })}</span>
              </div>
            ))}

            {/* Expéditeur — repris du CV (non éditable ici) */}
            <div
              title={t("sender_hint_canvas")}
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: centered ? "center" : "flex-start",
                textAlign: H.align,
                marginBottom: pt(H.gapAfter),
                ...(onBand
                  ? {
                      backgroundColor: C.accent,
                      margin: `-${pt(L.margin.top)} -${pt(L.margin.x)} ${pt(H.gapAfter)}`,
                      padding: `${pt(H.bandPadding.top)} ${pt(L.margin.x)} ${pt(H.bandPadding.bottom)}`,
                    }
                  : {}),
              }}
            >
              <div style={{ fontSize: pt(H.nameSize), fontWeight: 700, lineHeight: 1.2, letterSpacing: pt(H.nameLetterSpacing), textTransform: H.nameUppercase ? "uppercase" : "none", color: onBand ? "#ffffff" : C.accent }}>
                {sender.name || t("sender_no_name")}
              </div>
              {sender.role && (
                <div style={{ fontSize: pt(H.roleSize), lineHeight: 1.3, marginTop: pt(HEADER_LINE_GAP), color: onBand ? "#ffffff" : C.text }}>{sender.role}</div>
              )}
              {[sender.contact, sender.links.map(displayUrl).join(" • ")].filter(Boolean).map((line, i) => (
                <div key={i} style={{ fontSize: pt(H.contactSize), lineHeight: 1.35, marginTop: pt(HEADER_LINE_GAP), color: onBand ? "#ffffff" : C.muted }}>{line}</div>
              ))}
              {H.rule !== "none" && (
                <div
                  style={
                    H.rule === "short"
                      ? { width: pt(SHORT_RULE), borderBottom: `${pt(H.ruleWidth)} solid ${C.accent}`, marginTop: pt(12) }
                      : { alignSelf: "stretch", borderBottom: `${pt(H.ruleWidth)} solid ${C.accent}`, marginTop: pt(10) }
                  }
                />
              )}
            </div>

            {/* Destinataire & date */}
            <div className={cn("flex justify-between", L.recipientRow ? "gap-6" : "flex-col")} style={{ marginBottom: pt(L.gaps.afterRecipient) }}>
              <div className={cn("flex flex-col", L.recipientRow && "flex-1")}>
                <LetterField value={data.recipientName} onChange={(v) => set("recipientName", v)} placeholder={t("recipient_name_ph")} className="font-bold" />
                <LetterField value={data.recipientCompany} onChange={(v) => set("recipientCompany", v)} placeholder={t("recipient_company_ph")} className="font-bold" />
                <LetterField value={data.recipientAddress ?? ""} onChange={(v) => set("recipientAddress", v)} placeholder={t("recipient_address_ph")} />
              </div>
              {/* Date vide → date du jour, comme dans le PDF (modifiable). */}
              <LetterField
                value={data.date || defaultLetterDate(locale)}
                onChange={(v) => set("date", v)}
                ariaLabel={t("date")}
                className={L.recipientRow ? "text-right" : "text-left"}
                style={{ color: C.muted, marginTop: L.recipientRow ? 0 : pt(10) }}
              />
            </div>

            {/* Objet (absent du PDF tant qu'il est vide) */}
            <div
              className="flex gap-1 font-bold"
              style={{
                marginBottom: pt(L.gaps.afterSubject),
                color: C.accent,
                ...(L.subjectRules ? { paddingBlock: pt(7), borderBlock: `${pt(0.75)} solid ${C.accent}` } : {}),
              }}
            >
              <span className={cn("shrink-0", !data.subject && "opacity-50")}>{subjectPrefix}</span>
              <LetterField value={data.subject} onChange={(v) => set("subject", v)} placeholder={t("subject")} className="flex-1" />
            </div>

            <LetterField value={data.salutation} onChange={(v) => set("salutation", v)} placeholder={t("salutation_ph")} style={{ marginBottom: pt(L.gaps.afterSalutation) }} />

            {/* Corps : un paragraphe = un bloc, supprimable au survol */}
            {data.paragraphs.map((para, i) => (
              <div key={i} className="group/para relative" style={{ marginBottom: pt(L.gaps.paragraph) }}>
                <LetterField value={fillNamePlaceholders(para, sender.name)} onChange={(v) => setParagraph(i, v)} multiline className="text-justify" ariaLabel={`${t("paragraphs")} ${i + 1}`} />
                <button
                  type="button"
                  onClick={() => set("paragraphs", data.paragraphs.filter((_, j) => j !== i))}
                  className="absolute -right-7 top-0 rounded p-1 text-zinc-400 opacity-0 transition-opacity hover:bg-red-50 hover:text-red-600 group-hover/para:opacity-100"
                  title={t("remove_paragraph")}
                  aria-label={t("remove_paragraph")}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}

            {/* Formule de politesse + signature */}
            <div style={{ marginTop: pt(L.gaps.beforeSignOff) }}>
              <LetterField value={fillNamePlaceholders(data.signOff, sender.name)} onChange={(v) => set("signOff", v)} placeholder={t("signoff_ph")} multiline style={{ marginBottom: pt(data.signature ? 4 : 24) }} />
              {data.signature && (
                // eslint-disable-next-line @next/next/no-img-element -- data URL
                <img src={data.signature} alt={t("signature")} style={{ width: pt(L.signature.width), maxHeight: pt(L.signature.maxHeight), objectFit: "contain", marginBottom: pt(4) }} />
              )}
              <div className="font-bold">{sender.name}</div>
            </div>
          </div>
        </div>
      </div>
      </section>
    </div>
  );
}

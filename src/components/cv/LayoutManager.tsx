"use client";

import { useTranslations } from "next-intl";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import React, { useState } from "react";
import type { CVData, LayoutPage } from "@/types/cv";
import {
  defaultLayout,
  emptyLayoutPage,
  ALL_SECTION_IDS,
  getSectionLabel,
  addCustomSection,
  removeCustomSection,
  renameSection,
  dedupePages,
} from "@/lib/cv-layout";
import { stripHtml } from "@/utils/strip-html";
import { cvDocText, cvLanguage } from "@/lib/cv-i18n";
import {
  LANGUAGE_LEVELS,
  formatLanguage,
  insertSectionInOrder,
  isPromptedSection,
  isSectionEmpty,
  languageSuggestions,
  withFirstEntry,
  type LanguageLevel,
} from "@/lib/section-entry";
import { Eye, EyeOff, Trash2, SquarePlus } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Gestion des SECTIONS uniquement : visibilité, renommage, sections libres.
 * Tout le reste (réordonner, changer de colonne/page, thème, pages) se fait
 * directement dans le canvas — glisser-déposer, clic droit, bouton "Thème".
 */
export default function LayoutManager({
  data,
  onChange,
}: {
  data: CVData;
  onChange: (data: CVData) => void;
}) {
  const tu = useTranslations("UI");
  const tf = useTranslations("CanvasFields");
  // Section vide en attente de son premier élément (formulaire ouvert sous la ligne).
  const [pending, setPending] = useState<string | null>(null);
  const layout = data.layout ?? defaultLayout();
  const pages: LayoutPage[] = layout.pages.length > 0 ? layout.pages : [emptyLayoutPage()];

  const commitPages = (nextPages: LayoutPage[]) =>
    onChange({ ...data, layout: { ...layout, pages: dedupePages(nextPages) } });

  const visible = new Set<string>();
  for (const p of pages) {
    for (const id of p.main) visible.add(id);
    for (const id of p.sidebar) visible.add(id);
  }

  const hide = (id: string) =>
    commitPages(
      pages.map((p) => ({
        main: p.main.filter((s) => s !== id),
        sidebar: p.sidebar.filter((s) => s !== id),
      }))
    );

  // Sections qui vivent naturellement dans la barre latérale (mise en page à deux
  // colonnes). Réafficher l'une d'elles la remet dans la SIDEBAR plutôt qu'en
  // colonne principale — avant, tout revenait toujours en colonne principale,
  // même une section qui était en barre latérale.
  const SIDEBAR_SECTIONS = new Set(["contact", "skills", "languages", "education", "certifications", "interests"]);
  const hasSidebar = pages.some((p) => p.sidebar.length > 0);

  // Réaffichage à la place naturelle de la section (ordre standard d'un CV) ;
  // le canvas ré-empile ensuite les blocs à partir de leurs hauteurs mesurées.
  const showWith = (id: string, next: CVData) => {
    const toSidebar = hasSidebar && SIDEBAR_SECTIONS.has(id);
    const nextPages = dedupePages(insertSectionInOrder(pages, id, toSidebar));
    onChange({ ...next, layout: { ...layout, pages: nextPages } });
  };

  const show = (id: string) => {
    if (!isSectionEmpty(data, id)) return showWith(id, data);
    // Section vide : on demande son premier élément (langue + niveau, texte)
    // ou on ajoute un élément vierge éditable directement sur le canvas.
    if (isPromptedSection(id)) return setPending(id);
    showWith(id, withFirstEntry(data, id));
  };

  // Sections affichées dans le panneau : built-in + customs, visibles d'abord
  const customIds = (data.customSections ?? []).map((c) => `custom_${c.id}`);
  const allIds = [...ALL_SECTION_IDS, ...customIds];
  const sortedIds = [...allIds].sort((a, b) => Number(visible.has(b)) - Number(visible.has(a)));

  return (
    <div className="flex flex-col gap-1">
      <p className="mb-1.5 text-[11px] leading-snug text-muted-foreground">{tu("sections_hint")}</p>
      {sortedIds.map((id) => {
        const isVisible = visible.has(id);
        const isCustom = id.startsWith("custom_");
        return (
          <div
            key={id}
            className={cn(
              "flex flex-wrap items-center gap-1 rounded-lg border border-border/60 bg-card px-2 py-1 transition-opacity",
              !isVisible && "opacity-55"
            )}
          >
            <input
              value={stripHtml(getSectionLabel(id, data))}
              onChange={(e) => onChange(renameSection(data, id, e.target.value))}
              className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 py-0.5 text-xs font-medium transition-colors hover:border-border/70 focus:border-ring/40 focus:bg-input-bg focus:outline-none"
              title={tu("rename_section")}
              spellCheck={false}
            />
            <Button
              variant="ghost"
              size="icon"
              className="size-6 text-muted-foreground"
              title={isVisible ? tu("hide") : tu("show")}
              aria-label={isVisible ? tu("hide") : tu("show")}
              onClick={() => (isVisible ? hide(id) : pending === id ? setPending(null) : show(id))}
            >
              {isVisible ? <Eye size={12} /> : <EyeOff size={12} />}
            </Button>
            {isCustom && (
              <Button
                variant="ghost"
                size="icon"
                className="size-6 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                title={tu("delete_section")}
                aria-label={tu("delete_section")}
                onClick={() => onChange(removeCustomSection(data, id))}
              >
                <Trash2 size={12} />
              </Button>
            )}
            {pending === id && (
              <FirstEntryForm
                sectionId={id}
                data={data}
                placeholder={id === "languages" ? "" : tf(id as "certifications" | "interests")}
                onCancel={() => setPending(null)}
                onSubmit={(text) => {
                  setPending(null);
                  showWith(id, withFirstEntry(data, id, text));
                }}
              />
            )}
          </div>
        );
      })}
      <Button
        variant="outline"
        size="sm"
        className="mt-1 w-full gap-1.5 border-dashed text-xs text-muted-foreground hover:text-foreground"
        title={tu("add_custom_hint")}
        onClick={() => onChange(addCustomSection(data))}
      >
        <SquarePlus size={13} /> {tu("add_custom_section")}
      </Button>
    </div>
  );
}

/** Premier élément d'une section vide : langue + niveau (CECRL) ou texte libre.
 *  Le texte inséré suit la langue du CV, pas celle de l'interface. */
function FirstEntryForm({
  sectionId,
  data,
  placeholder,
  onSubmit,
  onCancel,
}: {
  sectionId: string;
  data: CVData;
  placeholder: string;
  onSubmit: (text: string) => void;
  onCancel: () => void;
}) {
  const tu = useTranslations("UI");
  const lang = cvLanguage(data);
  const doc = cvDocText(lang);
  const [text, setText] = useState("");
  const [level, setLevel] = useState<LanguageLevel>("c1");
  const isLanguage = sectionId === "languages";
  const value = text.trim();
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (value) onSubmit(isLanguage ? formatLanguage(lang, value, level) : value);
  };
  const field = "h-7 min-w-0 rounded-md border border-border/70 bg-input-bg px-2 text-xs focus:border-ring/40 focus:outline-none";
  return (
    <form onSubmit={submit} className="basis-full flex flex-col gap-1.5 border-t border-border/50 mt-1 pt-2 pb-1">
      <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{tu("entry_title")}</span>
      {isLanguage ? (
        <div className="flex gap-1.5">
          <input
            autoFocus
            list="kompyle-language-suggestions"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={tu("entry_language")}
            aria-label={tu("entry_language")}
            className={cn(field, "flex-1")}
          />
          <datalist id="kompyle-language-suggestions">
            {languageSuggestions(lang).map((n) => <option key={n} value={n} />)}
          </datalist>
          <Select value={level} onValueChange={(v) => v && setLevel(v as LanguageLevel)}>
            <SelectTrigger size="sm" aria-label={tu("entry_level")} title={tu("entry_level")} className="h-7 w-[132px] text-xs">
              <SelectValue>{doc.language_levels[level]}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {LANGUAGE_LEVELS.map((l) => <SelectItem key={l} value={l} className="text-xs">{doc.language_levels[l]}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      ) : (
        <input
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={placeholder}
          aria-label={tu("entry_text")}
          className={field}
        />
      )}
      <div className="flex justify-end gap-1.5">
        <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={onCancel}>{tu("entry_cancel")}</Button>
        <Button type="submit" size="sm" className="h-7 text-xs" disabled={!value}>{tu("entry_add")}</Button>
      </div>
    </form>
  );
}

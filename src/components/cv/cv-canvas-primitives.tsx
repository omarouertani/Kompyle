"use client";

import React, { useState, useRef, useEffect, useCallback, createContext, useContext } from "react";
import { PAGE_SIZES, type PageDims } from "@/lib/page-size";
import { cn } from "@/lib/utils";
import { useCanvasFormat } from "./canvas/use-canvas-format";
import { sanitizeRichHtml } from "@/utils/sanitize-html";
import { TYPING_COMMIT_IDLE_MS } from "./canvas/constants";
import { registerActiveEditorCommit, setPendingTyping } from "@/lib/editor-commit";
import type { Editor } from "@tiptap/core";
import type { RichEditorHandle } from "./canvas/format-types";
import { isRichTextValue, storedToEditorHtml } from "./canvas/tiptap/stored-html";
import { createEditorHandle, createFieldEditor, readStoredValue, readTextCaret } from "./canvas/tiptap/field-editor";

// Conversion EXACTE des points PDF (72 dpi) en pixels CSS (96 dpi) : 96/72.
// Le rendu PDF (react-pdf) place les blocs en points ; le canvas applique ce
// même facteur → un bloc à (x, y) pt tombe au même endroit dans les deux.
export const PT_TO_PX = 96 / 72;
// Dimensions NATIVES d'une page A4 PDF (595.28 × 841.89 pt) converties en
// pixels. La page du canvas a ainsi EXACTEMENT la taille d'une page PDF : ce
// que tu vois en édition correspond au rendu PDF final.
export const A4_WIDTH_PX = 595.28 * PT_TO_PX;  // ≈ 793.7
export const A4_HEIGHT_PX = 841.89 * PT_TO_PX; // ≈ 1122.5

/** Format de page actif du canvas (A4 par défaut, Letter possible), fourni par
 *  CVInteractiveCanvas à partir de `layout.pageSize`. */
export const PageDimsContext = createContext<PageDims>(PAGE_SIZES.A4);
export const usePageDims = () => useContext(PageDimsContext);

/** Couleur de sélection du canvas (survol, sélection, poignées, repères) :
 *  la couleur principale du thème de l'interface (pas celle du CV), pour
 *  rester cohérente avec le reste de l'app en clair comme en sombre. */
export const SELECTION_COLOR = "var(--primary)";

/** Teinte translucide de la couleur de sélection (`pct` = opacité en %). */
export const selectionTint = (pct: number) => `color-mix(in oklab, var(--primary) ${pct}%, transparent)`;

export function ptsToPx(pts: number): string {
  return `${pts * PT_TO_PX}px`;
}

export type BlockPosition = { x: number; y: number; w: number };

interface CVPageScaleWrapperProps {
  children: React.ReactNode;
  zoom?: number;
  pageIndex?: number;
  onScaleChange?: (finalScale: number) => void;
  fitToContainer?: boolean;
  /** Hauteur minimale forcée du contenu (px, avant scale). */
  minContentHeightPx?: number;
}

/** Visible width after scrollbars and workspace padding. */
export function availablePageWidth(container: HTMLElement) {
  const style = getComputedStyle(container);
  return Math.max(1, container.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight));
}

export function CVPageScaleWrapper({
  children,
  zoom = 1,
  pageIndex = 0,
  onScaleChange,
  fitToContainer = true,
  minContentHeightPx,
}: CVPageScaleWrapperProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const page = usePageDims();
  const PAGE_WIDTH_PX = page.widthPt * PT_TO_PX;
  const PAGE_HEIGHT_PX = page.heightPt * PT_TO_PX;
  const [baseScale, setBaseScale] = useState(1);
  const onScaleChangeRef = useRef(onScaleChange);
  useEffect(() => {
    onScaleChangeRef.current = onScaleChange;
  }, [onScaleChange]);

  const updateScale = useCallback(() => {
    const el = containerRef.current;
    if (!el?.parentElement) return;

    const parent = el.parentElement;
    // Measure the scrollport inside its responsive gutters.
    const parentWidth = availablePageWidth(parent);
    // On ajuste UNIQUEMENT sur la largeur, exactement comme le viewer PDF de
    // l'iframe : ce qui dépasse en hauteur défile en scroll vertical natif.
    // Ajuster aussi sur la hauteur rapetissait la page par rapport au PDF
    // (perception de « page plus petite »).
    const scaleW = parentWidth / PAGE_WIDTH_PX;
    const nextBase = fitToContainer ? Math.min(1, scaleW) : 1;
    setBaseScale(nextBase);
    onScaleChangeRef.current?.(nextBase * zoom);
  }, [zoom, fitToContainer, PAGE_WIDTH_PX]);

  useEffect(() => {
    updateScale();
    const parent = containerRef.current?.parentElement;
    const ro = parent ? new ResizeObserver(updateScale) : null;
    if (parent && ro) ro.observe(parent);
    window.addEventListener("resize", updateScale);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", updateScale);
    };
  }, [updateScale]);

  const finalScale = baseScale * zoom;
  const pageHeightPx = Math.max(PAGE_HEIGHT_PX, minContentHeightPx ?? PAGE_HEIGHT_PX);

  return (
    <div
      ref={containerRef}
      className="flex items-start py-2 shrink-0 w-full"
      style={{ height: `${pageHeightPx * finalScale + 24}px` }}
    >
      <div
        data-page-index={pageIndex}
        data-tour={pageIndex === 0 ? "cv-page" : undefined}
        className="cv-page-shadow bg-paper text-paper-ink shrink-0 cv-a4-page relative mx-auto overflow-hidden"
        style={{
          width: `${PAGE_WIDTH_PX * finalScale}px`,
          height: `${pageHeightPx * finalScale}px`,
        }}
      >
        <div
          data-cv-page-content
          style={{
            transform: `scale(${finalScale})`,
            transformOrigin: "top left",
            width: `${PAGE_WIDTH_PX}px`,
            minHeight: `${pageHeightPx}px`,
            position: "absolute",
            left: 0,
            top: 0,
          }}
          className="w-full overflow-hidden"
        >
          {children}
        </div>
        {pageHeightPx > PAGE_HEIGHT_PX && (
          <div
            className="absolute left-0 right-0 border-t border-dashed border-warning/70 pointer-events-none z-50"
            style={{ top: `${PAGE_HEIGHT_PX * finalScale}px` }}
            title={`Limite page ${page.id === "LETTER" ? "Letter" : "A4"}`}
          />
        )}
      </div>
    </div>
  );
}

interface EditableTextProps {
  value: string;
  onChange: (val: string) => void;
  className?: string;
  placeholder?: string;
  multiline?: boolean;
  style?: React.CSSProperties;
}

/** Static (non-editing) rendering of a stored value: sanitized innerHTML for
 *  rich text, textContent for plain strings (XSS-safe by default). */
function renderStaticValue(el: HTMLElement, value: string) {
  const next = value || "";
  if (isRichTextValue(next)) {
    // SECURITY: values may originate from AI output derived from an untrusted
    // job posting. Sanitize before innerHTML injection (strict allowlist) so
    // no executable markup (script, event handlers, <img onerror>…) survives.
    const safe = sanitizeRichHtml(next);
    if (el.innerHTML !== safe) el.innerHTML = safe;
  } else if (next.includes("\n")) {
    // Texte brut AVEC retours à la ligne (CV importé, texte collé) : on les
    // affiche comme l'éditeur TipTap et le PDF (react-pdf respecte `\n`). En
    // `white-space: normal` ils devenaient des espaces : le bloc mesuré était
    // plus court que dans le PDF, qui chevauchait alors la section suivante.
    const html = storedToEditorHtml(next); // texte échappé, `\n` → <br>
    if (el.innerHTML !== html) el.innerHTML = html;
  } else if (el.innerText !== next || el.childElementCount > 0) {
    // Compare via innerText so an unchanged value doesn't clobber the caret.
    el.textContent = next;
  }
}

export function EditableText({
  value,
  onChange,
  className,
  placeholder,
  multiline = false,
  style,
}: EditableTextProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const [isFocused, setIsFocused] = useState(false);
  const format = useCanvasFormat();

  // TipTap (D2) : l'éditeur n'existe que pendant l'édition de CE champ.
  const editorRef = useRef<Editor | null>(null);
  const handleRef = useRef<RichEditorHandle | null>(null);
  // Dernière valeur écrite par ce champ : un retour de `value` identique est
  // l'écho de notre propre commit (on garde l'éditeur) ; toute autre valeur
  // vient de l'extérieur (annuler, formatage de bloc) → on repasse en statique.
  const lastCommittedRef = useRef<string | null>(null);
  const pointerDownRef = useRef(false);
  // Valeur chargée dans l'éditeur et sa forme normalisée par TipTap (ex.
  // `<span style="font-style: italic">` → `<em>`) : contenu inchangé = on garde
  // la chaîne d'origine (ni réécriture ni faux pas d'historique).
  const baselineRef = useRef<{ stored: string; normalized: string } | null>(null);

  // Sync incoming value → DOM (static rendering when not editing).
  useEffect(() => {
    const host = ref.current;
    if (!host) return;
    const ed = editorRef.current;
    if (ed) {
      if (value === lastCommittedRef.current) return;
      if (ed.isFocused) {
        // Formatage de bloc (ou annuler) pendant l'édition : on recharge la
        // valeur dans l'éditeur, sinon son ancien contenu l'écraserait au blur.
        lastCommittedRef.current = value;
        const { from, to } = ed.state.selection;
        ed.commands.setContent(storedToEditorHtml(value), { emitUpdate: false });
        const max = ed.state.doc.content.size;
        ed.commands.setTextSelection({ from: Math.min(from, max), to: Math.min(to, max) });
        baselineRef.current = { stored: value, normalized: readStoredValue(ed) };
        return;
      }
      // Valeur changée de l'extérieur : l'éditeur (non focalisé) est obsolète.
      editorRef.current = null;
      const h = handleRef.current;
      handleRef.current = null;
      ed.destroy();
      host.contentEditable = "true";
      if (h) format.releaseEditor(h);
    }
    if (isFocused) return;
    renderStaticValue(host, value);
  }, [value, isFocused, format]);

  // Unmount: tear the editor down (pending text was committed on blur).
  useEffect(() => () => {
    const ed = editorRef.current;
    editorRef.current = null;
    ed?.destroy();
  }, []);

  const commit = useCallback((): string => {
    const ed = editorRef.current;
    if (!ed) return value;
    // `readStoredValue` : texte brut sans mise en forme, sinon HTML assaini.
    let next = readStoredValue(ed);
    const base = baselineRef.current;
    if (base && next === base.normalized) next = base.stored;
    if (next !== value) {
      lastCommittedRef.current = next;
      onChange(next);
    }
    return next;
  }, [onChange, value]);

  // Regroupement de frappe : un commit après TYPING_COMMIT_IDLE_MS d'inactivité
  // → chaque rafale devient UN pas de l'historique unifié (Ctrl+Z du canvas).
  const commitRef = useRef(commit);
  useEffect(() => {
    commitRef.current = commit;
  }, [commit]);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Explicit save (Ctrl+S, desktop close): commits this field synchronously,
  // without blurring it. Registered while the field has the caret.
  const unregisterCommit = useRef<(() => void) | null>(null);
  const releaseSaveCommit = () => {
    unregisterCommit.current?.();
    unregisterCommit.current = null;
  };
  useEffect(() => () => releaseSaveCommit(), []);
  const clearIdle = () => {
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = null;
  };
  useEffect(() => clearIdle, []);

  const scheduleCommit = () => {
    clearIdle();
    setPendingTyping(true);
    idleTimer.current = setTimeout(() => {
      idleTimer.current = null;
      commitRef.current();
      setPendingTyping(false);
    }, TYPING_COMMIT_IDLE_MS);
  };

  /** Commit (optionnel) puis destruction de l'éditeur ; le champ redevient un
   *  span statique. Appelé quand un autre champ prend la main. */
  const destroyEditor = (withCommit: boolean) => {
    const ed = editorRef.current;
    const host = ref.current;
    if (!ed) return;
    clearIdle();
    releaseSaveCommit();
    const finalValue = withCommit ? commitRef.current() : value;
    editorRef.current = null;
    const h = handleRef.current;
    handleRef.current = null;
    ed.destroy();
    if (host) {
      host.contentEditable = "true";
      renderStaticValue(host, finalValue);
    }
    setIsFocused(false);
    if (h) format.releaseEditor(h);
  };

  /** Monte TipTap dans le span au focus, caret au même caractère. */
  const activateTiptap = () => {
    const host = ref.current;
    if (!host || editorRef.current) return;
    const caret = readTextCaret(host);
    lastCommittedRef.current = value;
    host.contentEditable = "false";
    let handle: RichEditorHandle | null = null;
    const editor = createFieldEditor({
      host,
      value,
      multiline,
      placeholder,
      caret,
      onUpdate: () => {
        format.refresh();
        scheduleCommit();
      },
      onSelectionChange: () => format.refresh(),
      onFocus: () => {
        if (!handle) return;
        releaseSaveCommit();
        unregisterCommit.current = registerActiveEditorCommit(() => {
          clearIdle();
          commitRef.current();
        });
        setIsFocused(true);
        format.registerActiveEditor(handle.dom, handle);
      },
      onBlur: () => {
        clearIdle();
        releaseSaveCommit();
        setIsFocused(false);
        format.registerActiveEditor(null);
        commitRef.current();
      },
    });
    editorRef.current = editor;
    baselineRef.current = { stored: value, normalized: readStoredValue(editor) };
    handle = createEditorHandle(editor, () => destroyEditor(true));
    handleRef.current = handle;
    releaseSaveCommit();
    unregisterCommit.current = registerActiveEditorCommit(() => {
      clearIdle();
      commitRef.current();
    });
    setIsFocused(true);
    format.registerActiveEditor(handle.dom, handle);
    editor.view.focus();
  };

  return (
    // Hors édition : span statique, éditable seulement pour recevoir le focus et
    // le caret du clic ; l'éditeur TipTap y est monté aussitôt.
    <span
      ref={ref}
      contentEditable
      suppressContentEditableWarning
      spellCheck={false}
      onPointerDown={() => {
        pointerDownRef.current = true;
      }}
      onFocus={(e) => {
        if (editorRef.current || e.target !== ref.current) return;
        // Au clic, le navigateur place le caret APRÈS l'événement focus : on
        // monte l'éditeur au relâchement (caret ou sélection à la souris alors
        // connus). Au clavier (Tab), tout de suite.
        if (pointerDownRef.current) {
          window.addEventListener("pointerup", () => {
            pointerDownRef.current = false;
            activateTiptap();
          }, { once: true, capture: true });
        } else {
          activateTiptap();
        }
      }}
      // Avant le montage (entre l'appui et le relâchement) : rien ne s'écrit
      // dans le span statique.
      onBeforeInput={(e) => {
        if (!editorRef.current) e.preventDefault();
      }}
      data-placeholder={placeholder}
      className={cn(
        "outline-none transition-colors duration-100 cursor-text select-text inline-block min-w-[20px]",
        isFocused
          ? "bg-primary/5 ring-1 ring-primary/20 rounded px-0.5"
          : "hover:bg-primary/5 hover:ring-1 hover:ring-primary/10 rounded px-0.5",
        !value && "text-muted-foreground/40 italic empty:before:content-[attr(data-placeholder)]",
        className
      )}
      style={style}
    />
  );
}

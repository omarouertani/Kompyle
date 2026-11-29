import type { CVTheme } from "@/types/cv";

/** Current single-column CV presets. Saved profiles retain their content when migrated. */
export type TemplateEngine = "classic" | "modern" | "canadian";

export interface TemplateDef {
  /** Identifiant enregistré en base (`cv_profiles.template`). */
  id: string;
  engine: TemplateEngine;
  /** Thème de départ (CV vierge, vignette, changement de modèle). */
  theme: CVTheme;

}

export const DEFAULT_TEMPLATE = "sillage";

export const TEMPLATES: readonly TemplateDef[] = [
  { id: DEFAULT_TEMPLATE, engine: "canadian",
    theme: { primaryColor: "#203d63", fontFamily: "lato", skillMode: "text", sectionMargin: 12 } },
  { id: "aurore", engine: "canadian",
    theme: { primaryColor: "#195746", fontFamily: "sans", skillMode: "text", sectionMargin: 15 } },
  { id: "atlas", engine: "canadian",
    theme: { primaryColor: "#473344", fontFamily: "merriweather", skillMode: "text", sectionMargin: 9 } },
];

export const isCollectionTemplate = (id: string) => TEMPLATES.some(template => template.id === id);

export function getTemplateDef(id?: string | null): TemplateDef {
  return TEMPLATES.find(template => template.id === id) ?? TEMPLATES[0];
}

export const getTemplateEngine = (id?: string | null): TemplateEngine => getTemplateDef(id).engine;

/**
 * Thème après un changement de modèle `from` → `to`. On retire d'abord les
 * valeurs du thème de l'ancien modèle que l'utilisateur n'a pas modifiées,
 * puis on applique celui du nouveau. Les réglages propres à l'utilisateur
 * (tailles, couleurs de marque, récentes…) sont conservés.
 */
export function applyTemplateTheme(theme: CVTheme | undefined, from: string, to: string): CVTheme | undefined {
  const fromDef = getTemplateDef(from);
  const toDef = getTemplateDef(to);
  if (from === toDef.id) return theme;
  const next: CVTheme = { ...theme };
  if (isCollectionTemplate(from)) {
    for (const key of Object.keys(fromDef.theme) as (keyof CVTheme)[]) {
      if (next[key] === fromDef.theme[key]) delete next[key];
    }
  }
  return { ...next, ...toDef.theme };
}

/**
 * Styles partagés de l'interface (pour que toutes les barres se ressemblent).
 */

/** Action principale sans aplat : contour et texte de la marque, teinte au survol.
 *  À combiner avec `variant="outline"` sur un `Button` / `PromptInputAction`. */
export const PRIMARY_OUTLINE =
  "border-primary/45 bg-transparent text-primary hover:border-primary hover:bg-primary/10 hover:text-primary";

/** Barre de contrôles en tête d'onglet (CV, lettre, ATS). */
export const CONTROL_BAR =
  "flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-xl border border-border/70 bg-card px-2.5 py-2 shadow-sm";

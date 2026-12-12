import type { CVFontFamily } from "@/types/cv";

/** Polices disponibles sur le canvas (la clé est persistée dans theme.fontFamily). */
// Stacks alignées sur les polices PDF (src/utils/pdf-fonts.ts) pour que les
// métriques (chasse, ascendants/descendants) soient identiques canvas ↔ PDF :
//   sans  → Carlito          (PDF: Carlito ; @font-face auto-hébergé dans globals.css)
//   serif → Times New Roman  (PDF: Times-Roman, standard PDF)
//   modern → Inter           (PDF: Inter — préchargée via next/font dans le layout)
//   mono  → Courier New      (PDF: Courier, standard PDF)
export const FONT_FAMILIES: Record<CVFontFamily, { label: string; stack: string }> = {
  sans: { label: "Sans", stack: "'Carlito', sans-serif" },
  serif: { label: "Serif", stack: "'Times New Roman', Times, serif" },
  modern: { label: "Modern", stack: "var(--font-inter), 'Inter', system-ui, sans-serif" },
  mono: { label: "Mono", stack: "'Courier New', Courier, monospace" },
  // Pack pro : la pile référence la variable next/font (canvas) ET le nom
  // gstatic (repli) — identique à la famille enregistrée côté PDF.
  lato: { label: "Lato", stack: "var(--font-lato), 'Lato', sans-serif" },
  montserrat: { label: "Montserrat", stack: "var(--font-montserrat), 'Montserrat', sans-serif" },
  poppins: { label: "Poppins", stack: "var(--font-poppins), 'Poppins', sans-serif" },
  opensans: { label: "Open Sans", stack: "var(--font-opensans), 'Open Sans', sans-serif" },
  sourcesans: { label: "Source Sans", stack: "var(--font-sourcesans), 'Source Sans 3', sans-serif" },
  merriweather: { label: "Merriweather", stack: "var(--font-merriweather), 'Merriweather', serif" },
  playfair: { label: "Playfair", stack: "var(--font-serif), 'Playfair Display', serif" },
  georgia: { label: "Georgia", stack: "var(--font-gelasio), Georgia, serif" },
};

/** Noms de famille reconnus dans une pile CSS calculée → clé de police. Ordre :
 *  du plus spécifique au plus générique (aucun repli générique « sans/serif »). */
const FONT_KEY_MATCHERS: Array<[RegExp, CVFontFamily]> = [
  [/montserrat/, "montserrat"],
  [/poppins/, "poppins"],
  [/open ?sans/, "opensans"],
  [/source ?sans/, "sourcesans"],
  [/merriweather/, "merriweather"],
  [/playfair/, "playfair"],
  [/gelasio|georgia/, "georgia"],
  [/lato/, "lato"],
  [/carlito|calibri/, "sans"],
  [/times/, "serif"],
  [/(^|[^a-z])inter([^a-z]|$)/, "modern"], // aussi « __Inter_abc123 » (next/font)
  [/courier/, "mono"],
];

/** Clé de police (FONT_FAMILIES) correspondant à une pile CSS `font-family`
 *  (valeur calculée ou inline), ou null si aucune n'est reconnue. */
export function fontKeyFromStack(css: string): CVFontFamily | null {
  const s = css.toLowerCase();
  for (const [re, key] of FONT_KEY_MATCHERS) if (re.test(s)) return key;
  return null;
}

import { bakeFreeElementPositions, freePositionsOf } from "@/lib/free-elements";
import type { BlockState, CVData, CVLayout, ElementPosition, LayoutPage, SectionId } from "@/types/cv";
import { getPageDims, PAGE_BOTTOM_MARGIN_PT } from "@/lib/page-size";
import { applyTemplateTheme, DEFAULT_TEMPLATE, isCollectionTemplate, getTemplateDef, getTemplateEngine } from "@/lib/cv-templates";
import { builtInSectionTitle, cvDocText, cvLanguage, sectionLabels } from "@/lib/cv-i18n";

/** Vrai pour les modèles du moteur « Moderne » (photo + colonne latérale),
 *  y compris l'ancien identifiant "chaima" des CV déjà enregistrés. */
export const isModernTemplate = (template: string): boolean =>
  getTemplateEngine(template) === "modern";

/** Vrai pour les modèles du moteur « Canadien » : CV sobre, sans photo,
 *  mono-colonne, optimisé pour la lecture par les logiciels ATS. */
export const isCanadianTemplate = (template: string): boolean =>
  getTemplateEngine(template) === "canadian";

/** Normalise un identifiant de template (legacy "chaima", inconnu → "default"). */
export const normalizeTemplate = (template?: string | null): string =>
  getTemplateDef(template).id;

/**
 * Métadonnées des sections "built-in" + layout par défaut.
 * Partagé entre le template (rendu), le builder (gestionnaire de sections) et
 * la page (initialisation). Modèle inspiré de Reactive Resume (layout.pages).
 */

/**
 * Libellés de sections en anglais, formulés EXACTEMENT comme les en-têtes que
 * les ATS anglophones recherchent ("Experience", "Education", "Skills"…).
 * Utilisé par /api/adapt-cv pour aligner les titres de section sur la langue de
 * l'offre quand celle-ci est en anglais. Source : messages/en.json (CVDocument).
 */
export const SECTION_LABELS_EN: Record<SectionId, string> = sectionLabels("en");

/** Toutes les sections connues (sert à lister les sections masquées). */
export const ALL_SECTION_IDS: SectionId[] = [
  "summary",
  "experience",
  "projects",
  "contact",
  "skills",
  "languages",
  "education",
  "certifications",
  "interests",
];

/** Largeur par défaut de la colonne latérale (points). */
export const DEFAULT_SIDEBAR_WIDTH = 165;

/**
 * Layout par défaut = reproduit EXACTEMENT la mise en page actuelle de Kompyle :
 * sidebar (contact / skills / langues / formations) + main (résumé / exp / projets),
 * sur une seule page.
 */
export function defaultLayout(): CVLayout {
  return {
    sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
    pages: [
      {
        sidebar: ["contact", "skills", "languages", "education"],
        main: ["summary", "experience", "projects"],
      },
    ],
  };
}

/**
 * Layout du CV canadien (nord-américain) : une SEULE colonne pleine largeur,
 * sections empilées de haut en bas dans l'ordre attendu par les recruteurs et
 * les ATS canadiens — Résumé professionnel, Compétences clés, Expériences,
 * Éducation. Aucune barre latérale, aucune photo. Les coordonnées (téléphone,
 * email, LinkedIn, ville/province) sont rendues dans l'en-tête via le bloc
 * `contactLine`, pas dans une section dédiée.
 */
export function canadianLayout(): CVLayout {
  return {
    sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
    pages: [
      {
        sidebar: [],
        main: ["summary", "skills", "experience", "education"],
      },
    ],
    // Titres propres au CV canadien : résolus dans la langue du CV
    // (messages/*.json → CVDocument.sections_canadian), jamais stockés ici.
    theme: { skillMode: "text" },
  };
}

/** Initial document order for the gallery, independent of the legacy engines. */
export function layoutForTemplate(template: string): CVLayout {
  const def = getTemplateDef(template);
  const main = def.id === "aurore"
    ? ["summary", "education", "projects", "skills", "experience"]
    : ["summary", "experience", "skills", "education", "projects"];
  return { pages: [{ sidebar: [], main: [...main, "languages", "certifications", "interests"] }], theme: { ...def.theme } };
}

/** Vrai si le layout est mono-colonne (signature du CV canadien) : aucune
 *  section en barre latérale sur l'ensemble des pages. */
export function isCanadianLayout(layout: CVLayout): boolean {
  return layout.pages.length > 0 && layout.pages.every((p) => p.sidebar.length === 0);
}

/**
 * Aligne la structure du layout sur le template choisi lors d'un changement de
 * modèle. Le passage de/vers le CV canadien change radicalement la mise en page
 * (mono-colonne ↔ deux colonnes) : on réinitialise la structure des pages tout
 * en préservant le thème et les titres de sections renommés. Les positions
 * absolues éventuelles sont effacées (elles n'ont plus de sens dans la nouvelle
 * structure). Les bascules entre templates de MÊME structure (default ↔ modern)
 * ne touchent à rien.
 */
export function migrateLayoutForTemplate(data: CVData, template: string): CVData {
  const layout = data.layout ?? defaultLayout();
  if (isCollectionTemplate(template)) {
    const base = layoutForTemplate(template);
    const visible = new Set(layout.pages.flatMap(page => [...page.main, ...page.sidebar]));
    visible.delete("contact");
    const main = [...new Set([...base.pages[0].main.filter(id => visible.has(id)), ...visible])];
    return { ...data, layout: { ...layout, pages: [{ sidebar: [], main }] } };
  }
  const wantsCanadian = isCanadianTemplate(template);
  const isCanadian = isCanadianLayout(layout);

  if (wantsCanadian === isCanadian) return data;

  const base = wantsCanadian ? canadianLayout() : defaultLayout();
  return {
    ...data,
    layout: {
      ...base,
      theme: layout.theme ?? base.theme,
      sectionTitles: { ...base.sectionTitles, ...layout.sectionTitles },
    },
  };
}

/** Convert retired CV templates when loading an existing profile or export. */
export function currentTemplateData(data: CVData, template: string): CVData {
  return isCollectionTemplate(template) ? data : switchCVTemplate(data, template, DEFAULT_TEMPLATE);
}

/**
 * Model change: the content, section order, free elements and every block's
 * own settings (hidden, locked, groups, alignment, text size, stacking) are
 * kept; only the geometry is reset, and recomputed by the canvas from measured
 * heights (`buildPaginatedLayout` re-applies `pendingBlockState`).
 */
export function switchCVTemplate(data: CVData, from: string, to: string): CVData {
  const migrated = migrateLayoutForTemplate(data, to);
  const layout = migrated.layout ?? layoutForTemplate(to);
  const source = data.layout ?? layout;
  return { ...migrated, layout: {
    ...layout,
    theme: applyTemplateTheme(layout.theme, from, to),
    freeElements: bakeFreeElementPositions(source),
    pendingBlockState: collectBlockState(source),
    absolutePositions: undefined,
    useAbsolutePositioning: undefined,
    autoPaginated: false,
    template: to,
  } };
}

/** Re-measure automatic layouts when the portrait changes the header width.
 * In a manually positioned CV only the header's photo clearance changes. */
export function withProfilePhoto(data: CVData, photo: string): CVData {
  const next = { ...data, personalInfo: { ...data.personalInfo, photo } };
  const layout = data.layout;
  if (!layout?.absolutePositions || Boolean(photo) === Boolean(data.personalInfo.photo)) return next;
  if (layout.autoPaginated) {
    return { ...next, layout: { ...layout, freeElements: bakeFreeElementPositions(layout), pendingBlockState: collectBlockState(layout), absolutePositions: undefined } };
  }
  const positions = { ...layout.absolutePositions };
  const portrait = getDefaultPhotoPosition(DEFAULT_TEMPLATE, layout.sidebarWidth, getPageDims(layout).widthPt);
  for (const id of ["name", "role", "contactLine"]) {
    const pos = positions[id];
    if (!pos?.w) continue;
    const available = Math.max(1, portrait.x - pos.x - 12);
    if (photo && pos.w > available) positions[id] = { ...pos, w: available };
    if (!photo && pos.w === available) positions[id] = { ...pos, w: 547 };
  }
  delete positions.photo;
  return { ...next, layout: { ...layout, absolutePositions: positions } };
}

/** Page de layout vide (pour l'ajout de page en Phase C). */
export function emptyLayoutPage(): LayoutPage {
  return { main: [], sidebar: [] };
}

/**
 * Dé-duplique les références de sections dans les pages : chaque id de section
 * ne doit apparaître qu'UNE fois (sur une seule page, une seule colonne).
 * La 1re occurrence l'emporte. Évite les clés React dupliquées et les blocs
 * empilés (positions recalculées deux fois pour le même id).
 */
export function dedupePages(pages: LayoutPage[]): LayoutPage[] {
  const seen = new Set<string>();
  const keepUnseen = (id: string): boolean => {
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  };
  return pages.map((p) => ({
    main: p.main.filter(keepUnseen),
    sidebar: p.sidebar.filter(keepUnseen),
  }));
}

/** Vrai si au moins un id de section est référencé plusieurs fois. */
export function hasDuplicateSections(pages: LayoutPage[]): boolean {
  const seen = new Set<string>();
  for (const p of pages) {
    for (const id of [...p.main, ...p.sidebar]) {
      if (seen.has(id)) return true;
      seen.add(id);
    }
  }
  return false;
}

/**
 * CV vierge — utilisé quand la base de données est indisponible (plus aucune
 * donnée codée en dur : les profils réels vivent en BD). L'utilisateur peut
 * éditer ce squelette ou repartir d'un template.
 */
export function emptyCV(template = DEFAULT_TEMPLATE): CVData {
  return {
    personalInfo: {
      name: "",
      role: "",
      techLine: "",
      email: "",
      phone: "",
      location: "",
      linkedin: "",
      summary: "",
    },
    skills: [],
    spokenLanguages: [],
    education: [],
    experiences: [],
    projects: [],
    layout: layoutForTemplate(template),
  };
}

// ─── Sections personnalisées ──────────────────────────────────────────────

/** Libellé d'une section, built-in ou personnalisée.
 *  Priorité au renommage utilisateur (layout.sectionTitles) pour les built-in. */
export function getSectionLabel(sectionId: string, data?: CVData): string {
  if (sectionId.startsWith("custom_")) {
    const cs = data?.customSections?.find((c) => `custom_${c.id}` === sectionId);
    return cs?.title || cvDocText(data ? cvLanguage(data) : "fr").custom_section;
  }
  if (!data) return sectionLabels("fr")[sectionId as SectionId] ?? sectionId;
  return builtInSectionTitle(data, sectionId);
}

/** Renomme une section (built-in via sectionTitles, custom via customSections). */
export function renameSection(data: CVData, sectionId: string, title: string): CVData {
  if (sectionId.startsWith("custom_")) {
    return {
      ...data,
      customSections: (data.customSections ?? []).map((c) =>
        `custom_${c.id}` === sectionId ? { ...c, title } : c
      ),
    };
  }
  const layout = data.layout ?? defaultLayout();
  return {
    ...data,
    layout: { ...layout, sectionTitles: { ...layout.sectionTitles, [sectionId]: title } },
  };
}

/** Crée une section libre et l'ajoute à la colonne principale de la 1re page. */
export function addCustomSection(data: CVData): CVData {
  const id = crypto.randomUUID();
  const doc = cvDocText(cvLanguage(data));
  const layout = data.layout ?? defaultLayout();
  const pages = layout.pages.length > 0 ? layout.pages : [emptyLayoutPage()];
  const first = pages[0];
  return {
    ...data,
    customSections: [
      ...(data.customSections ?? []),
      { id, title: doc.new_section_title, content: doc.new_section_content },
    ],
    layout: {
      ...layout,
      pages: [{ ...first, main: [...first.main, `custom_${id}`] }, ...pages.slice(1)],
    },
  };
}

/** Supprime une section libre (données + références dans le layout). */
export function removeCustomSection(data: CVData, sectionId: string): CVData {
  const layout = data.layout ?? defaultLayout();
  return {
    ...data,
    customSections: (data.customSections ?? []).filter((c) => `custom_${c.id}` !== sectionId),
    layout: {
      ...layout,
      pages: layout.pages.map((p) => ({
        main: p.main.filter((s) => s !== sectionId),
        sidebar: p.sidebar.filter((s) => s !== sectionId),
      })),
    },
  };
}

const A4_PAGE_HEIGHT_PT = 842;

/** Hauteur minimale de page (pt) pour afficher tous les blocs en mode absolu. */
export function estimateAbsolutePageHeightPt(
  positions: Record<string, { x: number; y: number; w?: number; h?: number }>,
  data: { personalInfo?: { summary?: string }; experiences?: { bullets?: string[] }[]; projects?: { description?: string; stack?: string }[] }
): number {
  let maxBottom = A4_PAGE_HEIGHT_PT;

  for (const [id, pos] of Object.entries(positions)) {
    let h = 28;
    if (pos.h) h = pos.h; // hauteur explicite (redimensionnement manuel)
    else if (id === "photo") h = pos.w ?? 60;
    else if (id.startsWith("title_")) h = 18;
    else if (id === "content_contact") h = 95;
    else if (id === "content_languages") h = Math.max(28, (data as { spokenLanguages?: string[] }).spokenLanguages?.length ?? 1) * 14;
    else if (id === "content_summary") h = Math.ceil(((data.personalInfo?.summary?.length ?? 100) / 58)) * 13 + 12;
    else if (id.startsWith("skill_")) h = 32;
    else if (id.startsWith("education_")) h = 34;
    else if (id.startsWith("experience_")) {
      const idx = parseInt(id.split("_")[1]);
      const bullets = data.experiences?.[idx]?.bullets?.length ?? 2;
      h = 24 + bullets * 14;
    } else if (id.startsWith("project_")) {
      const idx = Number(id.split("_")[1]);
      const desc = data.projects?.[idx]?.description?.length ?? 80;
      h = 18 + Math.ceil(desc / 52) * 13 + (data.projects?.[idx]?.stack ? 12 : 0);
    } else if (id === "name") h = 22;
    else if (id === "role") h = 16;
    else if (id === "techLine" || id === "contactLine") h = 14;

    maxBottom = Math.max(maxBottom, pos.y + h);
  }

  return maxBottom + 20;
}

/** Portrait position in page coordinates (pt). */
export function getDefaultPhotoPosition(
  template: string,
  sidebarWidth = DEFAULT_SIDEBAR_WIDTH,
  pageWidth = getPageDims().widthPt,
): { x: number; y: number; w: number } {
  if (isCollectionTemplate(template)) return { x: pageWidth - 24 - 64, y: 14, w: 64 };
  if (isModernTemplate(template)) {
    return { x: 40, y: 24, w: 65 };
  }
  const photoSize = 60;
  const pagePadding = 24;
  return {
    x: pagePadding + Math.round((sidebarWidth - photoSize) / 2),
    y: 95,
    w: photoSize,
  };
}

/** Positions absolues calculées dynamiquement pour le Mode Canva */
export function computeDefaultPositions(template: string, data: CVData): Record<string, { x: number; y: number; w: number }> {
  const isChaima = isModernTemplate(template);
  const isCanadian = isCanadianTemplate(template);
  const layout: Partial<CVLayout> = data?.layout ?? {};
  const sidebarWidth = layout.sidebarWidth ?? (isChaima ? 175 : 165);
  const defaultPages: LayoutPage[] = isCanadian
    ? canadianLayout().pages
    : [{ sidebar: ["contact", "skills", "languages", "education"], main: ["summary", "experience", "projects"] }];
  const pages: LayoutPage[] = layout.pages ?? defaultPages;

  // Pleine largeur de contenu (page A4 moins les marges latérales de 24 pt).
  const CANADIAN_X = 24;
  const CANADIAN_W = 547;

  const positions: Record<string, { x: number; y: number; w: number }> = {};

  // Default header heights — alignés sur le rendu colonnes / PDF
  if (isCanadian) {
    const photo = data.personalInfo.photo && isCollectionTemplate(template)
      ? getDefaultPhotoPosition(template, sidebarWidth, getPageDims(layout).widthPt)
      : undefined;
    if (photo) positions.photo = photo;
    const headerWidth = photo ? photo.x - CANADIAN_X - 12 : CANADIAN_W;
    positions["name"] = { x: CANADIAN_X, y: 12, w: headerWidth };
    positions["role"] = { x: CANADIAN_X, y: 44, w: headerWidth };
    positions["contactLine"] = { x: CANADIAN_X, y: 64, w: headerWidth };
  } else if (isChaima) {
    positions["photo"] = getDefaultPhotoPosition("modern", sidebarWidth);
    positions["name"] = { x: 200, y: 20, w: 370 };
    positions["role"] = { x: 200, y: 48, w: 370 };
    positions["techLine"] = { x: 200, y: 66, w: 370 };
  } else {
    // Classique « sans photo » : en-tête pleine largeur, aucune photo.
    positions["name"] = { x: 24, y: 12, w: 547 };
    positions["role"] = { x: 24, y: 42, w: 547 };
    positions["techLine"] = { x: 24, y: 60, w: 547 };
  }

  // Iterate through pages
  pages.forEach((page, pageIndex) => {
    // Stack sidebar:
    // Marges internes (gauche/droite) pour que le contenu reste CONTENU dans la
    // largeur de la barre latérale (et son fond) au lieu de déborder à droite.
    // Classique et moderne alignés sur le même principe d'encart.
    let sidebarY = pageIndex === 0 ? (isChaima ? 100 : 95) : 20;
    const sidebarX = isChaima ? 12 : 16;
    const sidebarW = isChaima ? sidebarWidth - 24 : sidebarWidth - 32;

    page.sidebar.forEach((sectionId: string) => {
      // 1. Title
      positions[`title_${sectionId}`] = { x: sidebarX, y: sidebarY, w: sidebarW };
      sidebarY += 22; // title height + spacing

      // 2. Content
      if (sectionId === "contact") {
        positions["content_contact"] = { x: sidebarX, y: sidebarY, w: sidebarW };
        let count = 4;
        if (data?.personalInfo?.portfolio) count++;
        if (data?.personalInfo?.birthDate) count++;
        sidebarY += count * 15 + 10;
      } else if (sectionId === "skills") {
        const skillGroups = data?.skills ?? [];
        skillGroups.forEach((group, idx) => {
          positions[`skill_${idx}`] = { x: sidebarX, y: sidebarY, w: sidebarW };
          const itemsLen = group.items?.length ?? 0;
          sidebarY += 14 + Math.ceil(itemsLen / 35) * 12 + 10;
        });
      } else if (sectionId === "languages") {
        positions["content_languages"] = { x: sidebarX, y: sidebarY, w: sidebarW };
        const langsCount = data?.spokenLanguages?.length ?? 1;
        sidebarY += langsCount * 14 + 10;
      } else if (sectionId === "education") {
        const eduList = data?.education ?? [];
        eduList.forEach((edu, idx) => {
          positions[`education_${idx}`] = { x: sidebarX, y: sidebarY, w: sidebarW };
          sidebarY += 28 + (edu.customMarginBottom ?? 4) + 6;
        });
      } else if (sectionId === "certifications") {
        positions["content_certifications"] = { x: sidebarX, y: sidebarY, w: sidebarW };
        const certsCount = data?.personalInfo?.certifications?.split(",").length ?? 1;
        sidebarY += certsCount * 14 + 10;
      } else if (sectionId === "interests") {
        positions["content_interests"] = { x: sidebarX, y: sidebarY, w: sidebarW };
        const interestsCount = data?.personalInfo?.interests?.split(/[·,]/).length ?? 1;
        sidebarY += interestsCount * 14 + 10;
      } else if (sectionId === "summary") {
        positions["content_summary"] = { x: sidebarX, y: sidebarY, w: sidebarW };
        const summaryLen = data?.personalInfo?.summary?.length ?? 100;
        sidebarY += Math.ceil(summaryLen / 45) * 12 + 15;
      } else if (sectionId === "experience") {
        // Expériences / projets placés en colonne latérale (panneau Sections) :
        // sans position de base ici, la remise en page les ignorait et ils
        // restaient empilés les uns sur les autres.
        (data?.experiences ?? []).forEach((exp, idx) => {
          positions[`experience_${idx}`] = { x: sidebarX, y: sidebarY, w: sidebarW };
          const bulletChars = (exp.bullets ?? []).reduce((n, b) => n + (b?.length ?? 0), 0);
          sidebarY += 30 + Math.ceil(bulletChars / 35) * 12 + (exp.customMarginBottom ?? 5) + 10;
        });
      } else if (sectionId === "projects") {
        (data?.projects ?? []).forEach((proj, idx) => {
          positions[`project_${idx}`] = { x: sidebarX, y: sidebarY, w: sidebarW };
          const descLen = proj.description?.length ?? 100;
          sidebarY += 18 + Math.ceil(descLen / 35) * 12 + (proj.stack ? 14 : 0) + (proj.customMarginBottom ?? 5) + 10;
        });
      } else if (sectionId.startsWith("custom_")) {
        positions[`content_${sectionId}`] = { x: sidebarX, y: sidebarY, w: sidebarW };
        const cs = data?.customSections?.find((c) => `custom_${c.id}` === sectionId);
        sidebarY += Math.ceil((cs?.content.length ?? 60) / 45) * 12 + 15;
      }
    });

    // Stack main:
    let mainY = pageIndex === 0 ? (isChaima ? 100 : 95) : 20;
    const mainX = isCanadian ? CANADIAN_X : isChaima ? sidebarWidth + 20 : sidebarWidth + 30;
    const mainW = isCanadian ? CANADIAN_W : isChaima ? 595 - sidebarWidth - 35 : 595 - sidebarWidth - 54;

    page.main.forEach((sectionId: string) => {
      // 1. Title
      positions[`title_${sectionId}`] = { x: mainX, y: mainY, w: mainW };
      mainY += 22;

      // 2. Content
      if (sectionId === "summary") {
        positions["content_summary"] = { x: mainX, y: mainY, w: mainW };
        const summaryLen = data?.personalInfo?.summary?.length ?? 100;
        mainY += Math.ceil(summaryLen / 60) * 13 + 15;
      } else if (sectionId === "experience") {
        const expList = data?.experiences ?? [];
        expList.forEach((exp, idx) => {
          positions[`experience_${idx}`] = { x: mainX, y: mainY, w: mainW };
          const bulletsCount = exp.bullets?.length ?? 2;
          const bulletChars = (exp.bullets ?? []).reduce((n, b) => n + (b?.length ?? 0), 0);
          const bulletLines = Math.max(bulletsCount, Math.ceil(bulletChars / 90));
          mainY += 22 + bulletLines * 15 + (exp.customMarginBottom ?? 5) + 12;
        });
      } else if (sectionId === "projects") {
        const projList = data?.projects ?? [];
        projList.forEach((proj, idx) => {
          positions[`project_${idx}`] = { x: mainX, y: mainY, w: mainW };
          const descLen = proj.description?.length ?? 100;
          let height = 18 + Math.ceil(descLen / 50) * 14;
          if (proj.stack) height += 14;
          mainY += height + (proj.customMarginBottom ?? 5) + 12;
        });
      } else if (sectionId === "contact") {
        positions["content_contact"] = { x: mainX, y: mainY, w: mainW };
        let count = 4;
        if (data?.personalInfo?.portfolio) count++;
        if (data?.personalInfo?.birthDate) count++;
        mainY += count * 15 + 10;
      } else if (sectionId === "skills") {
        const skillGroups = data?.skills ?? [];
        skillGroups.forEach((group, idx) => {
          positions[`skill_${idx}`] = { x: mainX, y: mainY, w: mainW };
          const itemsLen = group.items?.length ?? 0;
          mainY += 14 + Math.ceil(itemsLen / 50) * 12 + 10;
        });
      } else if (sectionId === "languages") {
        positions["content_languages"] = { x: mainX, y: mainY, w: mainW };
        const langsCount = data?.spokenLanguages?.length ?? 1;
        mainY += langsCount * 14 + 10;
      } else if (sectionId === "education") {
        const eduList = data?.education ?? [];
        eduList.forEach((edu, idx) => {
          positions[`education_${idx}`] = { x: mainX, y: mainY, w: mainW };
          mainY += 28 + (edu.customMarginBottom ?? 4) + 6;
        });
      } else if (sectionId === "certifications") {
        positions["content_certifications"] = { x: mainX, y: mainY, w: mainW };
        const certsCount = data?.personalInfo?.certifications?.split(",").length ?? 1;
        mainY += certsCount * 14 + 10;
      } else if (sectionId === "interests") {
        positions["content_interests"] = { x: mainX, y: mainY, w: mainW };
        const interestsCount = data?.personalInfo?.interests?.split(/[·,]/).length ?? 1;
        mainY += interestsCount * 14 + 10;
      } else if (sectionId.startsWith("custom_")) {
        positions[`content_${sectionId}`] = { x: mainX, y: mainY, w: mainW };
        const cs = data?.customSections?.find((c) => `custom_${c.id}` === sectionId);
        mainY += Math.ceil((cs?.content.length ?? 60) / 60) * 13 + 15;
      }
    });
  });

  return positions;
}

/**
 * Reflow des positions à partir des hauteurs RÉELLES des blocs.
 *
 * `computeDefaultPositions` empile les blocs avec des hauteurs *estimées*
 * (ex : `Math.ceil(len / 60) * 13`). Dès que le contenu change de longueur
 * (typiquement après une adaptation IA), ces estimations dérivent et les
 * sections se chevauchent. Cette fonction réutilise les colonnes (x / largeur)
 * de `computeDefaultPositions` mais recalcule les `y` en empilant chaque bloc
 * sous le précédent selon sa hauteur MESURÉE dans le DOM — zéro chevauchement,
 * quelle que soit la longueur du texte.
 *
 * `measureHeightPt(blockId)` doit renvoyer la hauteur réelle du bloc en points
 * (offsetHeight / PT_TO_PX), ou `null` si le bloc n'est pas dans le DOM.
 */
export function computeFlowPositions(
  template: string,
  data: CVData,
  measureHeightPt: (blockId: string) => number | null
): Record<string, { x: number; y: number; w: number; h?: number }> {
  const base = computeDefaultPositions(template, data);
  const positions: Record<string, { x: number; y: number; w: number; h?: number }> = {};
  for (const [k, v] of Object.entries(base)) positions[k] = { ...v };

  const isChaima = isModernTemplate(template);
  const isCanadian = isCanadianTemplate(template);
  const layout = data.layout ?? defaultLayout();
  const BLOCK_GAP = 3; // espacement entre blocs d'une même section (pt)
  // Espacement entre sections : piloté par le thème (slider "Espacement des sections")
  const SECTION_GAP = layout.theme?.sectionMargin ?? 8;

  const stackColumn = (sectionIds: string[], startY: number) => {
    let y = startY;
    sectionIds.forEach((sectionId) => {
      const blockIds = getSectionBlockIds(sectionId, data);
      blockIds.forEach((blockId) => {
        if (!positions[blockId]) return;
        positions[blockId] = { ...positions[blockId], y: Math.round(y), h: undefined };
        const h = measureHeightPt(blockId);
        y += (h ?? 20) + BLOCK_GAP;
      });
      if (blockIds.length > 0) y += SECTION_GAP - BLOCK_GAP;
    });
  };

  // En-tête : empilé par hauteur mesurée. Sans ça, un nom ou un titre sur 2
  // lignes chevauche la ligne suivante. Le CV canadien remplace techLine par
  // la ligne de coordonnées (contactLine).
  let headerY = positions["name"]?.y ?? (isChaima ? 20 : 12);
  for (const id of getHeaderStackIds(isCanadian)) {
    if (!positions[id]) continue;
    positions[id] = { ...positions[id], y: Math.round(headerY), h: undefined };
    const h = measureHeightPt(id);
    headerY += (h ?? 16) + 3;
  }

  const firstStart = isChaima ? 100 : 95;
  const starts = firstPageColumnStarts(template, data, positions, headerY, firstStart);
  layout.pages.forEach((page, pageIndex) => {
    stackColumn(page.sidebar, pageIndex === 0 ? starts.sidebar : 20);
    stackColumn(page.main, pageIndex === 0 ? starts.main : 20);
  });

  return positions;
}

/** Espace entre le bas de l'en-tête et la première section. */
const HEADER_GAP_PT = 10;

/**
 * Haut des colonnes sur la PREMIÈRE page. Par défaut une valeur fixe (sous un
 * en-tête d'une ligne par champ) ; mais un titre ou une ligne de mots-clés
 * sur deux lignes allonge l'en-tête, qui recouvrait alors la première section
 * (« Résumé » sous « Core expertise… »), à l'écran comme dans le PDF. Chaque
 * colonne que l'en-tête recouvre horizontalement commence donc sous son bas
 * RÉEL (`headerBottom`, issu des hauteurs mesurées).
 */
function firstPageColumnStarts(
  template: string,
  data: CVData,
  positions: Record<string, { x: number; w: number }>,
  headerBottom: number,
  firstStart: number,
): { sidebar: number; main: number } {
  const isChaima = isModernTemplate(template);
  const sidebarWidth = data.layout?.sidebarWidth ?? (isChaima ? 175 : 165);
  const ids = getHeaderStackIds(isCanadianTemplate(template)).filter((id) => positions[id]);
  if (ids.length === 0) return { sidebar: firstStart, main: firstStart };
  const left = Math.min(...ids.map((id) => positions[id].x));
  const right = Math.max(...ids.map((id) => positions[id].x + positions[id].w));
  const below = Math.max(firstStart, Math.round(headerBottom + HEADER_GAP_PT));
  return {
    sidebar: left < sidebarWidth ? below : firstStart,
    main: right > sidebarWidth ? below : firstStart,
  };
}

/** Sections présentes dans chaque colonne, dans l'ordre, dédupliquées sur
 *  l'ensemble des pages. Sert de source d'ordre unique pour la pagination. */
export function getColumnSections(layout: CVLayout): { sidebar: string[]; main: string[] } {
  const sidebar: string[] = [];
  const main: string[] = [];
  for (const page of layout.pages) {
    for (const s of page.sidebar) if (!sidebar.includes(s)) sidebar.push(s);
    for (const s of page.main) if (!main.includes(s)) main.push(s);
  }
  return { sidebar, main };
}

/**
 * Pagination au niveau BLOC à partir des hauteurs RÉELLES mesurées.
 *
 * Empile chaque colonne (sidebar / main) en partant du haut de la page 1 ;
 * dès qu'un bloc dépasserait le bas de la page A4 utilisable, il (et les
 * suivants) basculent sur une nouvelle page, `y` repart en haut. La page de
 * chaque bloc est stockée dans `position.page`. Garantit qu'AUCUN bloc ne
 * dépasse la hauteur d'une page → plus de boucle infinie au rendu PDF.
 */
/** Position written by the pagination. */
export type FlowPos = { x: number; y: number; w: number; h?: number; page: number; contentScale?: number; bulletCuts?: number[] };

/** An entry taller than this share of a page continues on the next page
 *  rather than moving whole. */
export const LONG_ENTRY_RATIO = 0.5;

/** Full height of an entry from its measured parts (pt). */
export function entryHeight(parts: EntryParts): number {
  return parts.head + parts.bullets.reduce((t, b) => t + b, 0) + BULLET_GAP_PT * Math.max(0, parts.bullets.length - 1);
}

export function computePaginatedFlow(
  template: string,
  data: CVData,
  measureHeightPt: (blockId: string) => number | null,
  fitSinglePage = false,
  /** Measured heading and bullets of an experience (all its parts), to
   *  continue a long entry on the next page at a bullet boundary. */
  measureParts?: (blockId: string) => EntryParts | null,
): { positions: Record<string, FlowPos>; pageCount: number } {
  const base = computeDefaultPositions(template, data);
  const positions: Record<string, FlowPos> = {};
  // Continuations are recomputed below: the previous ones are dropped.
  for (const [k, v] of Object.entries(base)) if (!isFragmentId(k)) positions[k] = { ...v, page: 0 };

  const isChaima = isModernTemplate(template);
  const isCanadian = isCanadianTemplate(template);
  const layout = data.layout ?? defaultLayout();
  const { sidebar: sidebarSections, main: mainSections } = getColumnSections(layout);

  const BLOCK_GAP = 3;
  // Espacement entre sections : piloté par le thème (slider "Espacement des sections")
  const SECTION_GAP = layout.theme?.sectionMargin ?? 8;
  // Plancher de compression : pour faire tenir un CV sur UNE seule page, on
  // resserre l'espacement inter-sections jusqu'à cette valeur avant d'accepter
  // un saut de page. On privilégie un document compact mais aéré.
  const MIN_SECTION_GAP = 4;
  const FIRST_START = isChaima ? 100 : 95; // sous le header / la photo
  const NEXT_START = 24; // haut des pages suivantes
  const PAGE_BOTTOM = getPageDims(layout).heightPt - PAGE_BOTTOM_MARGIN_PT; // marge basse (A4 ou Letter)
  // Tolérance de débordement : un dépassement inférieur à ce seuil ne déclenche
  // PAS de saut de page (évite d'exiler une section pour quelques points).
  const OVERFLOW_TOL = 16;

  // En-tête (page 0 uniquement) : empilé par hauteur mesurée.
  let headerY = positions["name"]?.y ?? (isChaima ? 20 : 12);
  const header = getHeaderStackIds(isCanadian).filter(id => positions[id])
    .map(id => ({ id, height: (measureHeightPt(id) ?? 16) + 3 }));
  const headerHeight = header.reduce((total, block) => total + block.height, 0);
  const headerScale = fitSinglePage && headerHeight > 0
    ? Math.min(1, (PAGE_BOTTOM / 2 - headerY) / headerHeight)
    : 1;
  for (const { id, height } of header) {
    positions[id] = { ...positions[id], y: Math.round(headerY), h: undefined, page: 0,
      ...(headerScale < 1 ? { contentScale: headerScale } : {}),
    };
    headerY += height * headerScale;
  }
  if (positions["photo"]) positions["photo"].page = 0;
  const starts = firstPageColumnStarts(template, data, positions, headerY, FIRST_START);

  let maxPage = 0;

  const paginate = (sectionIds: string[], firstStart: number) => {
    const blocks: { id: string; h: number; parts: EntryParts | null }[] = [];
    sectionIds.forEach((sectionId) => {
      getSectionBlockIds(sectionId, data).forEach((id) => {
        if (isFragmentId(id) || !positions[id]) return;
        const parts = id.startsWith("experience_") ? measureParts?.(id) ?? null : null;
        // A split entry is measured from all its parts (its first block only
        // holds the first bullets).
        const h = parts && parts.bullets.length ? entryHeight(parts) : measureHeightPt(id) ?? 20;
        blocks.push({ id, h, parts });
      });
    });
    if (blocks.length === 0) return;

    // Espace AVANT le bloc i : marge de section si on change de section, sinon
    // simple interligne de bloc. Le 1er bloc n'a pas de marge supérieure.
    const gapBefore = (i: number, sectionGap: number) => {
      if (i === 0) return 0;
      return getParentSectionId(blocks[i].id) !== getParentSectionId(blocks[i - 1].id) ? sectionGap : BLOCK_GAP;
    };
    const columnHeight = (sectionGap: number) => {
      let h = 0;
      for (let i = 0; i < blocks.length; i++) h += gapBefore(i, sectionGap) + blocks[i].h;
      return h;
    };

    const capacityFirst = PAGE_BOTTOM - firstStart;
    const freshCapacity = PAGE_BOTTOM - NEXT_START;

    // Compression adaptative : si la colonne déborde d'une page, on resserre
    // l'espacement inter-sections (jusqu'à MIN_SECTION_GAP) pour tenter de
    // rester sur une seule page avant de paginer.
    let sectionGap = SECTION_GAP;
    if (columnHeight(sectionGap) > capacityFirst + OVERFLOW_TOL && sectionGap > MIN_SECTION_GAP) {
      let best = MIN_SECTION_GAP;
      for (let g = sectionGap; g >= MIN_SECTION_GAP; g--) {
        if (columnHeight(g) <= capacityFirst) { best = g; break; }
      }
      sectionGap = best;
    }

    const height = columnHeight(sectionGap);
    // Pagination choices stored on the blocks (page break, start page, keep with next).
    const choice = (id: string) => blockStateOf(layout, id);
    const forcedBreaks = blocks.some((blk) => choice(blk.id)?.breakBefore || (choice(blk.id)?.startPage ?? 0) > 0);
    const fitsOnePage = !forcedBreaks && height <= capacityFirst + OVERFLOW_TOL;
    // Preserve the entire column of a dense one-page original, including its gaps.
    const scale = fitSinglePage && !fitsOnePage ? Math.min(1, capacityFirst / height) : 1;

    let page = 0;
    let y = firstStart;
    const startOf = (p: number) => (p === 0 ? firstStart : NEXT_START);
    const limit = PAGE_BOTTOM + OVERFLOW_TOL;
    /** A long entry (over half a page) continues on the next page instead of
     *  leaving a large gap; a shorter one moves whole. */
    const splittable = (blk: { h: number; parts: EntryParts | null }) =>
      !!blk.parts && blk.parts.bullets.length >= 2 && blk.h > freshCapacity * LONG_ENTRY_RATIO;
    /** Heading + first bullet: the least an entry keeps together. */
    const minimalHead = (blk: { h: number; parts: EntryParts | null }) =>
      blk.parts && splittable(blk) ? blk.parts.head + blk.parts.bullets[0] : blk.h;

    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      let gb = gapBefore(i, sectionGap);

      // Page break asked by the user: new page (or the chosen page) first.
      const st = choice(b.id);
      const target = st?.startPage ?? 0;
      if ((st?.breakBefore && y > startOf(page)) || target > page) {
        page = Math.max(page + (st?.breakBefore && y > startOf(page) ? 1 : 0), target);
        y = NEXT_START;
        gb = 0;
      }

      // Saut de page uniquement si la colonne ne tient PAS sur une page.
      if (!fitsOnePage && !fitSinglePage) {
        const isTitle = b.id.startsWith("title_");
        // Anti-orphelin : un titre entraîne le bloc suivant (ou, pour une longue
        // expérience, son intitulé et sa 1re puce) sur la même page. Any block
        // can ask for it ("keep with next"); a title can opt out.
        const keepNext = st?.keepWithNext ?? isTitle;
        let needed = gb + b.h;
        if (keepNext && i + 1 < blocks.length) needed += BLOCK_GAP + minimalHead(blocks[i + 1]);

        if (y + needed > limit && splittable(b)) {
          const parts = b.parts!;
          // The heading stays with at least its first bullet: new page if even
          // that does not fit here.
          // Bullets stop at the bottom margin (no overflow tolerance: the rest
          // continues on the next page).
          const splitLimit = PAGE_BOTTOM;
          if (y + gb + parts.head + parts.bullets[0] > splitLimit && y > startOf(page)) {
            page++;
            y = NEXT_START;
          } else {
            y += gb;
          }
          const cuts: number[] = [];
          const x = positions[b.id].x;
          const w = positions[b.id].w;
          positions[b.id] = { ...positions[b.id], y: Math.round(y), h: undefined, page };
          let k = 0;
          let used = parts.head;
          while (k < parts.bullets.length) {
            const add = (k > 0 ? BULLET_GAP_PT : 0) + parts.bullets[k];
            if (k > 0 && y + used + add > splitLimit) break;
            used += add;
            k++;
          }
          y += used;
          // Continuations, each starting at the top of a new page. A single
          // bullet taller than a page still gets its own page (it overflows
          // there, flagged by the canvas) and is never dropped.
          while (k < parts.bullets.length) {
            page++;
            y = NEXT_START;
            cuts.push(k);
            const id = `${b.id}${FRAGMENT_SEP}${cuts.length}`;
            used = 0;
            let first = true;
            while (k < parts.bullets.length) {
              const add = (first ? 0 : BULLET_GAP_PT) + parts.bullets[k];
              if (!first && y + used + add > splitLimit) break;
              used += add;
              k++;
              first = false;
            }
            positions[id] = { x, w, y: Math.round(y), page };
            y += used;
          }
          if (cuts.length) positions[b.id].bulletCuts = cuts;
          continue;
        }

        if (y + needed > limit && y > startOf(page)) {
          page++;
          y = NEXT_START;
          positions[b.id] = { ...positions[b.id], y: Math.round(y), h: undefined, page };
          y += b.h;
          continue; // pas de marge supérieure en tête de page
        }
      }

      y += gb * scale;
      positions[b.id] = { ...positions[b.id], y: Math.round(y), h: undefined, page,
        ...(scale < 1 ? { contentScale: scale } : {}),
      };
      y += b.h * scale;
    }
    maxPage = Math.max(maxPage, page);
  };

  paginate(sidebarSections, starts.sidebar);
  paginate(mainSections, starts.main);

  return { positions, pageCount: maxPage + 1 };
}

/** Sections listed on each page of an auto-paginated layout. A section is
 *  listed once, on the page where its first block is (blocks carry their own
 *  page): listing it on every page it spans read as a corrupt layout and
 *  started a dedupe / re-paginate loop. */
export function pagesFromPositions(
  layout: CVLayout,
  data: CVData,
  positions: Record<string, { page?: number }>,
  pageCount: number,
): CVLayout["pages"] {
  const cols = getColumnSections(layout);
  const firstPage = (s: string) => {
    const pages = getSectionBlockIds(s, data)
      .filter((b) => !isFragmentId(b) && positions[b])
      .map((b) => positions[b].page ?? 0);
    return pages.length ? Math.min(...pages) : 0;
  };
  return Array.from({ length: pageCount }, (_, p) => ({
    sidebar: cols.sidebar.filter((s) => firstPage(s) === p),
    main: cols.main.filter((s) => firstPage(s) === p),
  }));
}

// ─── Experiences continued across pages ─────────────────────────────────────

/** Separator of a continuation block id: `experience_3~1` continues `experience_3`. */
export const FRAGMENT_SEP = "~";

export const isFragmentId = (id: string): boolean => id.includes(FRAGMENT_SEP);

/** The block a continuation belongs to (itself for an ordinary block). */
export const fragmentBase = (id: string): string => id.split(FRAGMENT_SEP)[0];

export interface EntryFragment {
  id: string;
  /** 0 = the entry itself (heading + first bullets), then continuations. */
  part: number;
  from: number;
  to: number;
}

/**
 * Blocks of experience `i`: the entry, then one continuation per cut stored on
 * it (`bulletCuts`). Ranges are derived from the cuts and clamped to the
 * current bullets, so every bullet is shown exactly once whatever was edited
 * since the last pagination (an added bullet joins the last part).
 */
export function experienceFragments(data: CVData, i: number): EntryFragment[] {
  const base = `experience_${i}`;
  const count = data.experiences[i]?.bullets.length ?? 0;
  const raw = data.layout?.absolutePositions?.[base]?.bulletCuts ?? [];
  const cuts: number[] = [];
  for (const c of raw) if (Number.isInteger(c) && c > (cuts.at(-1) ?? 0) && c < count) cuts.push(c);
  const bounds = [0, ...cuts, count];
  return bounds.slice(0, -1).map((from, part) => ({
    id: part === 0 ? base : `${base}${FRAGMENT_SEP}${part}`,
    part,
    from,
    to: bounds[part + 1],
  }));
}

/** Bullet range a block shows (undefined: not an experience block). */
export function fragmentRange(data: CVData, blockId: string): EntryFragment | undefined {
  const m = /^experience_(\d+)/.exec(blockId);
  if (!m) return undefined;
  return experienceFragments(data, Number(m[1])).find((f) => f.id === blockId);
}

/** Measured parts of an entry, in pt: heading (with its separator) and each bullet. */
export interface EntryParts {
  head: number;
  bullets: number[];
}

/** Space between two bullets of an entry (pt), as rendered. */
export const BULLET_GAP_PT = 1;

/** IDs de blocs (titre + items) à rendre pour une page donnée, par colonne.
 *  En mode `autoPaginated`, filtre par `position.page` ; sinon, conserve le
 *  modèle historique section→page de `layout.pages`. Source unique pour le
 *  canvas ET le rendu PDF. */
export function getPageBlockIds(
  layout: CVLayout,
  data: CVData,
  pageIndex: number
): { sidebar: string[]; main: string[] } {
  const positions = layout.absolutePositions ?? {};
  if (layout.autoPaginated) {
    const pageOf = (b: string) => positions[b]?.page ?? 0;
    const { sidebar, main } = getColumnSections(layout);
    return {
      sidebar: sidebar.flatMap((s) => getSectionBlockIds(s, data)).filter((b) => pageOf(b) === pageIndex),
      main: main.flatMap((s) => getSectionBlockIds(s, data)).filter((b) => pageOf(b) === pageIndex),
    };
  }
  // Mode pages : page d'accueil = page de la section, surchargée par bloc via
  // position.page (déplacement individuel d'un élément vers une autre page).
  const pages = dedupePages(layout.pages);
  const pageOf = (b: string, home: number) => {
    const ov = positions[b]?.page;
    return ov !== undefined && ov >= 0 && ov < pages.length ? ov : home;
  };
  const sidebar: string[] = [];
  const main: string[] = [];
  pages.forEach((pg, pi) => {
    for (const s of pg.sidebar) {
      for (const b of getSectionBlockIds(s, data)) {
        if (pageOf(b, pi) === pageIndex) sidebar.push(b);
      }
    }
    for (const s of pg.main) {
      for (const b of getSectionBlockIds(s, data)) {
        if (pageOf(b, pi) === pageIndex) main.push(b);
      }
    }
  });
  return { sidebar, main };
}

/** Positions absolues par défaut (points) pour le Mode Canva */
export function getDefaultPositions(template: string, data?: CVData): Record<string, { x: number; y: number; w: number }> {
  if (data) {
    return computeDefaultPositions(template, data);
  }
  if (isCanadianTemplate(template)) {
    return {
      name: { x: 24, y: 12, w: 547 },
      role: { x: 24, y: 44, w: 547 },
      contactLine: { x: 24, y: 64, w: 547 },
      title_summary: { x: 24, y: 95, w: 547 },
      content_summary: { x: 24, y: 112, w: 547 },
      title_skills: { x: 24, y: 200, w: 547 },
      title_experience: { x: 24, y: 320, w: 547 },
      title_education: { x: 24, y: 600, w: 547 },
    };
  }
  const isChaima = isModernTemplate(template);
  if (isChaima) {
    return {
      photo: { x: 40, y: 24, w: 65 },
      title_contact: { x: 12, y: 95, w: 151 },
      content_contact: { x: 12, y: 112, w: 151 },
      title_skills: { x: 12, y: 230, w: 151 },
      title_languages: { x: 12, y: 400, w: 151 },
      content_languages: { x: 12, y: 417, w: 151 },
      title_education: { x: 12, y: 520, w: 151 },
      title_certifications: { x: 12, y: 650, w: 151 },
      content_certifications: { x: 12, y: 667, w: 151 },
      title_interests: { x: 12, y: 740, w: 151 },
      content_interests: { x: 12, y: 757, w: 151 },
      name: { x: 200, y: 20, w: 370 },
      role: { x: 200, y: 48, w: 370 },
      techLine: { x: 200, y: 66, w: 370 },
      title_summary: { x: 200, y: 95, w: 370 },
      content_summary: { x: 200, y: 112, w: 370 },
      title_experience: { x: 200, y: 210, w: 370 },
      title_projects: { x: 200, y: 550, w: 370 },
    };
  } else {
    return {
      name: { x: 24, y: 16, w: 547 },
      role: { x: 24, y: 46, w: 547 },
      techLine: { x: 24, y: 64, w: 547 },
      title_contact: { x: 24, y: 95, w: 165 },
      content_contact: { x: 24, y: 112, w: 165 },
      title_skills: { x: 24, y: 230, w: 165 },
      title_languages: { x: 24, y: 400, w: 165 },
      content_languages: { x: 24, y: 417, w: 165 },
      title_education: { x: 24, y: 520, w: 165 },
      title_certifications: { x: 24, y: 650, w: 165 },
      content_certifications: { x: 24, y: 667, w: 165 },
      title_interests: { x: 24, y: 740, w: 165 },
      content_interests: { x: 24, y: 757, w: 165 },
      title_summary: { x: 212, y: 95, w: 360 },
      content_summary: { x: 212, y: 112, w: 360 },
      title_experience: { x: 212, y: 210, w: 360 },
      title_projects: { x: 212, y: 550, w: 360 },
    };
  }
}

/** Ids des blocs d'en-tête empilés verticalement sur la page 0, dans l'ordre.
 *  Le CV canadien remplace la ligne « technologies » (techLine) par une ligne
 *  de coordonnées (contactLine) — convention nord-américaine. */
export function getHeaderStackIds(isCanadian: boolean): string[] {
  return isCanadian ? ["name", "role", "contactLine"] : ["name", "role", "techLine"];
}

export function getSectionBlockIds(sectionId: string, data: CVData): string[] {
  if (sectionId.startsWith("custom_")) {
    const exists = data.customSections?.some((c) => `custom_${c.id}` === sectionId);
    return exists ? [`title_${sectionId}`, `content_${sectionId}`] : [];
  }
  switch (sectionId) {
    case "contact": return ["title_contact", "content_contact"];
    case "summary": return ["title_summary", "content_summary"];
    case "languages": return ["title_languages", "content_languages"];
    case "certifications": return ["title_certifications", "content_certifications"];
    case "interests": return ["title_interests", "content_interests"];
    case "skills": return ["title_skills", ...data.skills.map((_, i) => `skill_${i}`)];
    case "education": return ["title_education", ...data.education.map((_, i) => `education_${i}`)];
    case "experience": return ["title_experience", ...data.experiences.flatMap((_, i) => experienceFragments(data, i).map((f) => f.id))];
    case "projects": return ["title_projects", ...data.projects.map((_, i) => `project_${i}`)];
    default: return [];
  }
}

export function getParentSectionId(blockId: string): string {
  if (blockId.startsWith("title_")) return blockId.substring(6);
  if (blockId.startsWith("content_")) return blockId.substring(8);
  if (blockId.startsWith("skill_")) return "skills";
  if (blockId.startsWith("experience_")) return "experience";
  if (blockId.startsWith("education_")) return "education";
  if (blockId.startsWith("project_")) return "projects";
  return blockId;
}

// ─── Per-block state that survives a geometry reset ─────────────────────────

const BLOCK_STATE_KEYS = ["fontScale", "locked", "groupId", "align", "z", "hidden", "breakBefore", "keepWithNext", "startPage"] as const;

/** Settings of a block that do not depend on where the model puts it. */
export function pickBlockState(pos: ElementPosition | undefined): BlockState | undefined {
  if (!pos) return undefined;
  const out: BlockState = {};
  for (const k of BLOCK_STATE_KEYS) if (pos[k] !== undefined) (out as Record<string, unknown>)[k] = pos[k];
  return Object.keys(out).length ? out : undefined;
}

/**
 * Per-block settings of a layout (visibility, lock, group, alignment, text
 * size, stacking), for every section block. Free elements keep their own
 * settings in the element (`bakeFreeElementPositions`).
 */
export function collectBlockState(layout: CVLayout): Record<string, BlockState> | undefined {
  const source = { ...(layout.pendingBlockState ?? {}), ...(layout.absolutePositions ?? {}) } as Record<string, ElementPosition>;
  const out: Record<string, BlockState> = {};
  for (const [id, pos] of Object.entries(source)) {
    if (id.startsWith("free_")) continue;
    const state = pickBlockState(pos);
    if (state) out[id] = state;
  }
  // Groups are checked once the new positions exist (`buildPaginatedLayout`),
  // with the free elements that may belong to them.
  return Object.keys(out).length ? out : undefined;
}

/** Removes `groupId` from groups that have fewer than two members left. */
export function validateGroups<T extends { groupId?: string }>(positions: Record<string, T>, alive?: (id: string) => boolean): Record<string, T> {
  const members = new Map<string, number>();
  for (const [id, p] of Object.entries(positions)) {
    if (p.groupId && (!alive || alive(id))) members.set(p.groupId, (members.get(p.groupId) ?? 0) + 1);
  }
  const out: Record<string, T> = {};
  for (const [id, p] of Object.entries(positions)) {
    if (p.groupId && (members.get(p.groupId) ?? 0) < 2) {
      const { groupId: _drop, ...rest } = p;
      void _drop;
      out[id] = rest as T;
    } else out[id] = p;
  }
  return out;
}

/** Saved settings of a block, from its position or from the pending state. */
export function blockStateOf(layout: CVLayout | undefined, id: string): BlockState | undefined {
  const own = layout?.absolutePositions?.[id] ?? layout?.pendingBlockState?.[id];
  // A continuation is hidden with the entry it continues.
  if (isFragmentId(id) && blockStateOf(layout, fragmentBase(id))?.hidden) return { ...own, hidden: true };
  return own;
}

/**
 * Deletes page `idx` of a layout. Its sections move to the previous page (the
 * next one when the first page is deleted) and the whole CV is re-paginated by
 * the canvas from measured heights; every block keeps its settings (hidden,
 * locked, groups, alignment, size). Free elements of the deleted page move to
 * that same page at the same place; those of later pages move up one page.
 */
export function removeLayoutPage(layout: CVLayout, idx: number): CVLayout {
  if (layout.pages.length <= 1 || idx < 0 || idx >= layout.pages.length) return layout;
  const removed = layout.pages[idx];
  const survivors = layout.pages.filter((_, i) => i !== idx);
  const mergeInto = idx > 0 ? idx - 1 : 0;
  if (removed && survivors[mergeInto]) {
    survivors[mergeInto] = {
      main: [...survivors[mergeInto].main, ...removed.main],
      sidebar: [...survivors[mergeInto].sidebar, ...removed.sidebar],
    };
  }
  const freeElements = bakeFreeElementPositions(layout)?.map((el) => {
    const page = el.page ?? 0;
    if (page === idx) return { ...el, page: mergeInto };
    if (page > idx) return { ...el, page: page - 1 };
    return el;
  });
  return {
    ...layout,
    pages: dedupePages(survivors),
    freeElements,
    pendingBlockState: collectBlockState(layout),
    absolutePositions: undefined,
    useAbsolutePositioning: false,
    autoPaginated: false,
  };
}

/**
 * New section positions (from `computePaginatedFlow`) with each block's own
 * settings re-applied from the previous layout — its positions, or the
 * `pendingBlockState` kept by a model change / page deletion — plus the free
 * elements at their place. Groups left with one member are dissolved.
 */
export function settleBlockState(
  positions: Record<string, FlowPos>,
  layout: CVLayout,
): Record<string, ElementPosition> {
  const saved = { ...(layout.pendingBlockState ?? {}), ...(layout.absolutePositions ?? {}) } as Record<string, ElementPosition>;
  const out: Record<string, ElementPosition> = {};
  for (const [id, pos] of Object.entries(positions)) {
    const old = saved[id];
    // A continuation shares the settings of its entry (hidden, locked…).
    const state = pickBlockState(isFragmentId(id) ? saved[fragmentBase(id)] : old);
    out[id] = { ...pos, ...(old?.contentScale !== undefined ? { contentScale: old.contentScale } : {}), ...(state ?? {}) };
  }
  return validateGroups({ ...out, ...freePositionsOf(layout) });
}

// ─── Pagination choices (page break, start page, keep with next) ────────────

export type PaginationChoice = Pick<BlockState, "breakBefore" | "keepWithNext" | "startPage">;

/**
 * Stores pagination choices on a block (a continuation stands for its entry).
 * `undefined` removes a choice. Automatic layouts apply them at the next
 * pagination; a layout placed by hand moves the block to the chosen page now.
 */
export function setPaginationChoice(data: CVData, blockId: string, patch: PaginationChoice): CVData {
  const id = fragmentBase(blockId);
  const layout = data.layout ?? defaultLayout();
  const apply = <T extends object>(cur: T): T => {
    const next = { ...cur } as Record<string, unknown>;
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) delete next[k];
      else next[k] = v;
    }
    return next as T;
  };
  const saved = layout.absolutePositions?.[id];
  if (saved) {
    let pos = apply(saved);
    if (!layout.autoPaginated && patch.startPage !== undefined) pos = { ...pos, page: patch.startPage };
    return { ...data, layout: { ...layout, absolutePositions: { ...layout.absolutePositions, [id]: pos } } };
  }
  const pending = layout.pendingBlockState ?? {};
  return { ...data, layout: { ...layout, pendingBlockState: { ...pending, [id]: apply(pending[id] ?? {}) } } };
}

/** Pagination choices of a block (a continuation reports its entry's). */
export function paginationChoiceOf(layout: CVLayout | undefined, blockId: string): PaginationChoice {
  const st = blockStateOf(layout, fragmentBase(blockId));
  return { breakBefore: st?.breakBefore, keepWithNext: st?.keepWithNext, startPage: st?.startPage };
}

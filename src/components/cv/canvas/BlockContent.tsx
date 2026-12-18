"use client";

import React, { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ADD_ENTRY_LABEL, addListEntry, isListSection, isSectionEmpty } from "@/lib/section-entry";
import { toast } from "sonner";
import type { CVData, CVTheme, Experience, Project, Education, SkillGroup, SkillMode } from "@/types/cv";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { cvDocText, cvLanguage } from "@/lib/cv-i18n";
import { Trash2, PlusCircle, Camera } from "@/components/icons";
import { PhotoCropDialog } from "../PhotoCropDialog";
import { EditableText, ptsToPx } from "../cv-canvas-primitives";
import { ExperienceDatePicker } from "../ExperienceDatePicker";
import { CanvasSectionHeading } from "../canvas-section-heading";
import { fragmentRange, getSectionLabel, renameSection, withProfilePhoto } from "@/lib/cv-layout";
import { photoFrame } from "@/lib/photo-frame";
import { SKILL_BAR_CELL_GAP, SKILL_BAR_COLUMNS, SKILL_BAR_ROW_GAP, SKILL_CATEGORY_GAP, SKILL_CATEGORY_WIDTH, SKILL_TAG } from "@/lib/skill-layout";
import { ITEM_SPACING, SEPARATOR_HEIGHT, SEPARATOR_LINE_TOP, separatorSpec } from "@/lib/item-separator";
import { getSkillLevel, renameSkillLevel, setSkillLevel, skillFill } from "@/lib/skill-levels";
import { stripHtml } from "@/utils/strip-html";
import { SkillLevelBar } from "./SkillLevelBar";
import { headingSizeOf, withHeadingSize } from "@/lib/heading-size";
import { canvasTextStyle, DEFAULT_BASE_FONT_SIZE, textStyleOf } from "@/lib/cv-text-styles";

export interface BlockTheme {
  collection?: boolean;
  isChaima: boolean;
  primaryColor: string;
  baseFontSize: number;
  headingFontSize: number;
  lineHeight: number;
  photoSize: number;
  skillMode?: SkillMode;
  /** Thème complet : forme / bordure de la photo (cf. photoFrame). */
  cvTheme?: CVTheme;
}

interface BlockContentProps {
  blockId: string;
  data: CVData;
  theme: BlockTheme;
  onChange: (newData: CVData) => void;
  /** Réaligne le canvas en préservant le placement manuel — appelé après un
   *  changement de taille de titre par section (qui modifie la hauteur). */
  onThemeReflow?: () => void;
}

/** Contenu éditable d'un bloc du canvas, identifié par son blockId
 *  (title_*, content_*, skill_N, experience_N, project_N, education_N,
 *  name, role, techLine, photo). Retourne null si l'id est inconnu. */
export function BlockContent({ blockId, data, theme, onChange, onThemeReflow }: BlockContentProps) {
  const { isChaima, primaryColor, baseFontSize, headingFontSize, lineHeight: lh, photoSize, skillMode, cvTheme } = theme;
  const { personalInfo } = data;
  const toPx = ptsToPx;
  // Reusable CV styles (Theme › Styles); empty objects for CVs that have none.
  const roleStyle = (role: "sectionHeading" | "jobTitle" | "date" | "body") => canvasTextStyle(cvTheme, role, baseFontSize, toPx);
  // Indications de saisie : langue de l'interface. Texte inséré dans le CV : langue du CV.
  const tf = useTranslations("CanvasFields");
  const builder = useTranslations("Builder");
  const doc = cvDocText(cvLanguage(data));
  // Photo choisie, en attente de recadrage (dialogue ouvert tant que non nulle).
  const [cropFile, setCropFile] = useState<File | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);

  const updatePersonalInfo = (field: string, value: string) =>
    onChange(field === "photo" ? withProfilePhoto(data, value) : { ...data, personalInfo: { ...personalInfo, [field]: value } });

  const updateItem = <T,>(list: T[], index: number, patch: Partial<T>): T[] => {
    const next = [...list];
    next[index] = { ...next[index], ...patch };
    return next;
  };

  const updateExperience = <K extends keyof Experience>(idx: number, field: K, value: Experience[K]) =>
    onChange({ ...data, experiences: updateItem(data.experiences, idx, { [field]: value } as Partial<Experience>) });

  const updateBullets = (expIdx: number, bullets: string[]) =>
    onChange({ ...data, experiences: updateItem(data.experiences, expIdx, { bullets }) });

  const updateProject = <K extends keyof Project>(idx: number, field: K, value: Project[K]) =>
    onChange({ ...data, projects: updateItem(data.projects, idx, { [field]: value } as Partial<Project>) });

  const updateEducation = <K extends keyof Education>(idx: number, field: K, value: Education[K]) =>
    onChange({ ...data, education: updateItem(data.education, idx, { [field]: value } as Partial<Education>) });

  const updateSkillGroup = <K extends keyof SkillGroup>(idx: number, field: K, value: SkillGroup[K]) =>
    onChange({ ...data, skills: updateItem(data.skills, idx, { [field]: value } as Partial<SkillGroup>) });

  // --- Header ---
  if (blockId === "name") {
    return (
      <EditableText value={personalInfo.name} onChange={(v) => updatePersonalInfo("name", v)} className={cn("font-bold tracking-tight select-text text-inherit leading-snug", isChaima && "uppercase")} style={{ fontSize: toPx(baseFontSize * 2.4) }} placeholder={tf("full_name")} />
    );
  }

  if (blockId === "role") {
    return (
      <EditableText value={personalInfo.role} onChange={(v) => updatePersonalInfo("role", v)} className={cn("font-bold tracking-wider", isChaima && "uppercase")} style={{ fontSize: toPx(baseFontSize + 2), color: primaryColor, lineHeight: 1.25 }} placeholder={tf("job_title")} />
    );
  }

  if (blockId === "techLine") {
    return (
      <EditableText value={personalInfo.techLine} onChange={(v) => updatePersonalInfo("techLine", v)} className="text-paper-muted leading-snug" style={{ fontSize: toPx(baseFontSize - 1) }} placeholder={tf("key_tech")} />
    );
  }

  // Ligne de coordonnées du CV canadien : téléphone · email · LinkedIn · ville.
  // En-tête minimaliste sans étiquettes, optimisé pour la lecture ATS.
  if (blockId === "contactLine") {
    const items: { field: string; value: string; placeholder: string }[] = [
      { field: "phone", value: personalInfo.phone, placeholder: tf("phone") },
      { field: "email", value: personalInfo.email, placeholder: "Email" },
      { field: "linkedin", value: personalInfo.linkedin, placeholder: "LinkedIn" },
      ...(theme.collection && personalInfo.portfolio ? [{ field: "portfolio", value: personalInfo.portfolio, placeholder: doc.contact_portfolio }] : []),
      { field: "location", value: personalInfo.location, placeholder: tf("city_province") },
    ];
    return (
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-paper-secondary" style={{ fontSize: toPx(baseFontSize - 0.5), lineHeight: lh }}>
        {items.map(({ field, value, placeholder }, i) => (
          <React.Fragment key={field}>
            {i > 0 && <span className="text-paper-rule select-none">·</span>}
            <EditableText
              value={value}
              onChange={(v) => updatePersonalInfo(field, v)}
              placeholder={placeholder}
              className="text-paper-secondary"
            />
          </React.Fragment>
        ))}
        {theme.collection && personalInfo.techLine && (
          <div className="basis-full"><EditableText value={personalInfo.techLine} onChange={(v) => updatePersonalInfo("techLine", v)} placeholder={tf("key_tech")} /></div>
        )}
      </div>
    );
  }

  if (blockId === "photo") {
    const frame = photoFrame(cvTheme, photoSize, isChaima || theme.collection ? primaryColor : "#d4d4d8");
    return (
      <div className="group/photo relative flex justify-center items-center">
        <div
          className="overflow-hidden bg-paper-placeholder flex items-center justify-center shadow-sm"
          style={{
            width: toPx(photoSize),
            height: toPx(photoSize),
            borderRadius: toPx(frame.radius),
            borderStyle: "solid",
            borderWidth: toPx(frame.borderWidth),
            borderColor: frame.borderColor,
          }}
        >
          {personalInfo.photo ? (
            // eslint-disable-next-line @next/next/no-img-element -- data URL / source dynamique, next/image inadapté
            <img src={personalInfo.photo} alt={tf("photo_alt")} className="size-full object-cover" />
          ) : (
            <svg viewBox="0 0 100 100" className="size-full"><circle cx="50" cy="40" r="18" fill="#475569" /><path d="M 22,82 C 22,65 34,58 50,58 C 66,58 78,65 78,82 C 78,85 75,85 50,85 C 25,85 22,85 22,82 Z" fill="#475569" /></svg>
          )}
        </div>
        {/* Changer / retirer la photo (remplace l'ancien formulaire « Éditer le CV »). */}
        <div data-no-print className="absolute inset-x-0 -bottom-1 z-30 flex justify-center gap-1 opacity-0 transition-opacity focus-within:opacity-100 group-hover/photo:opacity-100">
          <button
            type="button"
            onClick={() => photoInputRef.current?.click()}
            className="flex items-center gap-1 rounded-md bg-tooltip px-1.5 py-0.5 text-xs font-medium text-tooltip-foreground shadow hover:bg-tooltip"
            title={tf("photo_change")}
          >
            <Camera size={10} /> {personalInfo.photo ? tf("photo_change") : tf("photo_add")}
          </button>
          {personalInfo.photo && (
            <button
              type="button"
              onClick={() => updatePersonalInfo("photo", "")}
              className="hit-target relative rounded-md bg-tooltip p-0.5 text-tooltip-foreground shadow hover:bg-destructive"
              title={tf("photo_remove")}
              aria-label={tf("photo_remove")}
            >
              <Trash2 size={10} />
            </button>
          )}
        </div>
        <input
          ref={photoInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) setCropFile(file);
            e.target.value = "";
          }}
        />
        <PhotoCropDialog
          file={cropFile}
          onCancel={() => setCropFile(null)}
          onConfirm={(url) => {
            updatePersonalInfo("photo", url);
            setCropFile(null);
          }}
          onError={() => {
            setCropFile(null);
            toast.error(tf("photo_error"));
          }}
        />
      </div>
    );
  }

  // --- Sections personnalisées ---
  if (blockId.startsWith("title_custom_") || blockId.startsWith("content_custom_")) {
    const isTitle = blockId.startsWith("title_");
    const sectionId = blockId.substring(isTitle ? 6 : 8);
    const idx = (data.customSections ?? []).findIndex((c) => `custom_${c.id}` === sectionId);
    const cs = data.customSections?.[idx];
    if (!cs) return null;

    const updateCustom = (patch: Partial<typeof cs>) =>
      onChange({ ...data, customSections: updateItem(data.customSections!, idx, patch) });

    return isTitle ? (
      <EditableText
        value={cs.title}
        onChange={(v) => updateCustom({ title: v })}
        className="font-bold uppercase tracking-wide block w-full border-b pb-0.5"
        style={{ fontSize: toPx(headingFontSize), color: primaryColor, borderColor: primaryColor, ...roleStyle("sectionHeading") }}
        placeholder={tf("section_title")}
      />
    ) : (
      <EditableText
        value={cs.content}
        onChange={(v) => updateCustom({ content: v })}
        className="text-inherit w-full text-left"
        style={{ fontSize: toPx(baseFontSize), lineHeight: lh, ...roleStyle("body") }}
        multiline
        placeholder={tf("section_content")}
      />
    );
  }

  // --- Titres de section (built-in, renommables) ---
  if (blockId.startsWith("title_")) {
    const sectionId = blockId.substring(6);
    const title = getSectionLabel(sectionId, data);
    // Heading style size (scaled with the block); a size set on this title wins.
    const styledSize = textStyleOf(cvTheme, "sectionHeading")?.size;
    const styleSize = styledSize !== undefined ? styledSize * (baseFontSize / (cvTheme?.fontSize ?? DEFAULT_BASE_FONT_SIZE)) : headingFontSize;
    const { fontSize: _ignored, ...headingStyle } = roleStyle("sectionHeading");
    void _ignored;
    return (
      <>
      <CanvasSectionHeading
        title={title}
        blockId={blockId}
        headingFontSize={headingSizeOf(title, styleSize)}
        primaryColor={primaryColor}
        textStyle={headingStyle}
        // −/+ du titre : CE titre seulement (taille de tous les titres : panneau Thème).
        onFontSizeChange={(s) => { onChange(renameSection(data, sectionId, withHeadingSize(title, s))); onThemeReflow?.(); }}
        onTitleChange={(title) => onChange(renameSection(data, sectionId, title))}
      />
      {isListSection(sectionId) && isSectionEmpty(data, sectionId) && (
        <Button data-canvas-toolbar size="xs" variant="outline"
          className="mt-1 max-w-full bg-panel print:hidden"
          onPointerDown={event => event.stopPropagation()}
          onMouseDown={event => event.stopPropagation()}
          onClick={event => { event.stopPropagation(); onChange(addListEntry(data, sectionId)); }}>
          <PlusCircle size={14} />{builder(ADD_ENTRY_LABEL[sectionId])}
        </Button>
      )}
      </>
    );
  }

  // --- Contenus ---
  if (blockId === "content_contact") {
    const fields = [
      { label: doc.contact_email, field: "email", value: personalInfo.email },
      { label: doc.contact_phone, field: "phone", value: personalInfo.phone },
      { label: doc.contact_location, field: "location", value: personalInfo.location },
      { label: doc.contact_linkedin, field: "linkedin", value: personalInfo.linkedin },
      ...(personalInfo.portfolio !== undefined
        ? [{ label: doc.contact_portfolio, field: "portfolio", value: personalInfo.portfolio }]
        : []),
      // La date de naissance n'est imprimée que par le modèle Moderne.
      ...(isChaima && personalInfo.birthDate !== undefined
        ? [{ label: doc.contact_birth, field: "birthDate", value: personalInfo.birthDate }]
        : []),
    ];
    const addable = [
      ...(personalInfo.portfolio === undefined ? [{ field: "portfolio", label: doc.contact_portfolio }] : []),
      ...(isChaima && personalInfo.birthDate === undefined ? [{ field: "birthDate", label: doc.contact_birth }] : []),
    ];
    return (
      <div className="group/contact relative flex flex-col gap-1.5 w-full">
        {fields.map(({ label, field, value }) => (
          <div key={field} className="flex flex-col">
            <span className="uppercase tracking-wider text-paper-muted" style={{ fontSize: toPx(baseFontSize - 2), lineHeight: 1 }}>{label}</span>
            <EditableText value={value ?? ""} onChange={(v) => updatePersonalInfo(field, v)} className="font-medium text-inherit break-all" style={{ fontSize: toPx(baseFontSize), lineHeight: lh }} placeholder={label} />
          </div>
        ))}
        {addable.length > 0 && (
          <div data-no-print className="absolute left-0 top-full z-30 -mt-1 flex gap-1.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover/contact:opacity-100">
            {addable.map(({ field, label }) => (
              <button
                key={field}
                type="button"
                onClick={() => updatePersonalInfo(field, "")}
                className="flex h-6 items-center gap-0.5 text-xs text-paper-muted hover:text-primary"
              >
                <PlusCircle size={10} /> {label}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (blockId.startsWith("skill_")) {
    const idx = parseInt(blockId.split("_")[1]);
    const group = data.skills[idx];
    if (!group) return null;

    const mode = skillMode ?? "text";
    const items = group.items.split(",").map((s) => s.trim()).filter(Boolean);
    const commitItems = (next: string[]) =>
      updateSkillGroup(idx, "items", next.map((s) => s.trim()).filter(Boolean).join(", "));
    const updateItemAt = (i: number, v: string) => {
      const next = [...items];
      next[i] = v;
      // Le niveau (barres) suit la compétence renommée.
      const renamed = renameSkillLevel(group, items[i] ?? "", v);
      onChange({
        ...data,
        skills: updateItem(data.skills, idx, {
          items: next.map((s) => s.trim()).filter(Boolean).join(", "),
          levels: renamed.levels,
        }),
      });
    };
    const setLevelOf = (item: string, level: number) =>
      updateSkillGroup(idx, "levels", setSkillLevel(group, item, level).levels);

    const category = (
      <EditableText value={group.category} onChange={(v) => updateSkillGroup(idx, "category", v)} className="font-bold text-inherit" style={{ fontSize: toPx(baseFontSize), lineHeight: lh }} placeholder={tf("category")} />
    );

    // Tags / barres : catégorie à gauche, compétences sur toute la largeur restante
    // (même géométrie que le PDF, cf. skill-layout).
    if (mode !== "text") {
      return (
        <div className="flex w-full text-left items-start" style={{ gap: toPx(SKILL_CATEGORY_GAP) }}>
          <div className="shrink-0 break-words flex" style={{ width: SKILL_CATEGORY_WIDTH }}>{category}</div>
          {mode === "tags" ? (
            <div className="flex flex-wrap flex-1 min-w-0 group/tags items-center">
              {items.map((item, i) => (
                <span
                  key={`${i}_${item}`}
                  className="inline-flex items-center"
                  style={{
                    fontSize: toPx(baseFontSize - 0.5),
                    lineHeight: lh,
                    padding: `${toPx(SKILL_TAG.padY)} ${toPx(SKILL_TAG.padX)}`,
                    marginRight: toPx(SKILL_TAG.gap),
                    marginBottom: toPx(SKILL_TAG.gap),
                    borderStyle: "solid",
                    borderWidth: toPx(SKILL_TAG.border),
                    borderRadius: toPx(SKILL_TAG.radius),
                    borderColor: primaryColor,
                    color: "#3f3f46",
                  }}
                >
                  <EditableText value={item} onChange={(v) => updateItemAt(i, v)} placeholder={tf("skill")} />
                </span>
              ))}
              {/* Zone de clic 24 px élargie vers la droite seulement : à gauche, le dernier tag est à 3 px. */}
              <button
                type="button"
                onClick={() => commitItems([...items, doc.new_skill])}
                className="relative opacity-0 focus-visible:opacity-100 group-hover/tags:opacity-100 text-paper-muted hover:text-primary transition-opacity z-30 after:absolute after:-inset-y-[6.5px] after:left-0 after:-right-[13px] after:content-['']"
                style={{ marginBottom: toPx(SKILL_TAG.gap) }}
                title={tf("add_skill")}
                aria-label={tf("add_skill")}
              >
                <PlusCircle size={11} />
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap flex-1 min-w-0">
              {items.map((item, i) => (
                <div
                  key={`${i}_${item}`}
                  className="flex items-center"
                  style={{ width: `${100 / SKILL_BAR_COLUMNS}%`, paddingRight: toPx(SKILL_BAR_CELL_GAP), marginBottom: toPx(SKILL_BAR_ROW_GAP) }}
                >
                  <EditableText value={item} onChange={(v) => updateItemAt(i, v)} className="text-inherit flex-1 min-w-0" style={{ fontSize: toPx(baseFontSize - 0.5), lineHeight: lh, paddingRight: toPx(6) }} placeholder={tf("skill")} />
                  <SkillLevelBar
                    fill={skillFill(group, item)}
                    level={getSkillLevel(group, item)}
                    color={primaryColor}
                    label={tf("skill_level", { skill: stripHtml(item) })}
                    onChange={(level) => setLevelOf(item, level)}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      );
    }

    return (
      <div className="flex flex-col w-full text-left">
        {category}

          <EditableText value={group.items} onChange={(v) => updateSkillGroup(idx, "items", v)} className="mt-0.5 break-words" style={{ fontSize: toPx(baseFontSize), lineHeight: lh }} placeholder={tf("skills_list")} />
      </div>
    );
  }

  if (blockId === "content_languages") {
    return (
      <div className="group/langs relative flex flex-col gap-1 w-full text-left">
        {data.spokenLanguages.map((lang, i) => (
          <div key={i} className="group/lang relative">
            <EditableText
              value={lang}
              onChange={(v) => {
                const next = [...data.spokenLanguages];
                next[i] = v;
                onChange({ ...data, spokenLanguages: next });
              }}
              className="text-inherit break-words"
              style={{ fontSize: toPx(baseFontSize), lineHeight: lh }}
              placeholder={tf("language_example")}
            />
            <button
              type="button"
              data-no-print
              onClick={() => onChange({ ...data, spokenLanguages: data.spokenLanguages.filter((_, j) => j !== i) })}
              className="hit-target absolute -right-4 top-1/2 z-30 -translate-y-1/2 rounded p-0.5 text-muted-foreground opacity-0 focus-visible:opacity-100 transition-opacity hover:bg-destructive/10 hover:text-destructive group-hover/lang:opacity-100"
              title={tf("delete")}
              aria-label={tf("delete")}
            >
              <Trash2 size={10} />
            </button>
          </div>
        ))}
        <button
          type="button"
          data-no-print
          onClick={() => onChange({ ...data, spokenLanguages: [...data.spokenLanguages, ""] })}
          className="absolute left-0 top-full z-30 -mt-1 flex h-6 items-center gap-0.5 text-xs text-paper-muted opacity-0 transition-opacity hover:text-primary focus-visible:opacity-100 group-hover/langs:opacity-100"
        >
          <PlusCircle size={10} /> {tf("add_language")}
        </button>
      </div>
    );
  }

  if (blockId.startsWith("education_")) {
    const idx = parseInt(blockId.split("_")[1]);
    const edu = data.education[idx];
    if (!edu) return null;
    return (
      <div className="flex flex-col w-full text-left">
        <EditableText value={edu.degree} onChange={(v) => updateEducation(idx, "degree", v)} className="font-bold text-inherit leading-snug break-words" style={{ fontSize: toPx(baseFontSize) }} placeholder={tf("degree")} />
        <EditableText value={edu.institution} onChange={(v) => updateEducation(idx, "institution", v)} className="text-paper-secondary italic leading-snug mt-0.5 break-words" style={{ fontSize: toPx(baseFontSize) }} placeholder={tf("institution")} />
        <EditableText value={edu.date ?? ""} onChange={(v) => updateEducation(idx, "date", v)} className="text-paper-muted leading-snug mt-0.5" style={{ fontSize: toPx(baseFontSize - 1), ...roleStyle("date") }} placeholder="2020 — 2023" />
      </div>
    );
  }

  if (blockId === "content_summary") {
    return (
      <EditableText value={personalInfo.summary} onChange={(v) => updatePersonalInfo("summary", v)} className="text-justify text-inherit w-full" style={{ fontSize: toPx(baseFontSize), lineHeight: lh, ...roleStyle("body") }} multiline placeholder={tf("summary")} />
    );
  }

  if (blockId.startsWith("experience_")) {
    const idx = parseInt(blockId.split("_")[1]);
    const exp = data.experiences[idx];
    // Long entry continued on another page: this block shows a range of bullets
    // (a continuation has no heading). Edits always go to the same experience.
    const range = fragmentRange(data, blockId);
    if (!exp || !range) return null;
    const continuation = range.part > 0;
    const isLastPart = range.to >= exp.bullets.length;
    return (
      <div className="flex flex-col w-full text-left group/exp relative" data-entry-part={continuation ? "continuation" : "head"}>
        {!continuation && (
        <>
        {idx > 0 && <ItemSeparatorLine theme={cvTheme} accent={primaryColor} />}
        <div className="flex justify-between items-start leading-snug">
          <div className="flex-1 font-bold text-inherit pr-4">
            <EditableText value={exp.title} onChange={(v) => updateExperience(idx, "title", v)} placeholder={tf("position")} style={{ fontSize: toPx(baseFontSize + 0.5), ...roleStyle("jobTitle") }} />
            <span className="text-paper-muted mx-1">—</span>
            <EditableText value={exp.org} onChange={(v) => updateExperience(idx, "org", v)} placeholder={tf("company")} style={{ fontSize: toPx(baseFontSize + 0.5), color: primaryColor !== "#1a1a1a" ? primaryColor : undefined }} />
          </div>
          <ExperienceDatePicker
            value={exp.date}
            onChange={(v) => updateExperience(idx, "date", v)}
            triggerClassName="text-paper-muted font-medium shrink-0 px-0.5 hover:bg-primary/5 cursor-pointer"
            triggerStyle={{ fontSize: toPx(baseFontSize - 1.5), ...roleStyle("date") }}
          />
        </div>
        </>
        )}
        <ul className="flex flex-col list-none pl-0" data-entry-bullets style={{ marginTop: 0, gap: ptsToPx(1) }}>
          {exp.bullets.map((bullet, bulletIdx) => bulletIdx < range.from || bulletIdx >= range.to ? null : (
            <li key={bulletIdx} data-bullet-of={`experience_${idx}`} data-bullet-index={bulletIdx} className="group/bullet flex items-start gap-1.5 relative text-justify">
              <span className="font-bold select-none shrink-0" style={{ color: primaryColor, fontSize: toPx(baseFontSize) }}>•</span>
              <EditableText
                value={bullet}
                onChange={(v) => {
                  const next = [...exp.bullets];
                  next[bulletIdx] = v;
                  updateBullets(idx, next);
                }}
                className="text-inherit flex-1 leading-relaxed"
                style={{ fontSize: toPx(baseFontSize), lineHeight: lh, ...roleStyle("body") }}
                multiline
              />
              <button
                type="button"
                onClick={() => updateBullets(idx, exp.bullets.filter((_, i) => i !== bulletIdx))}
                className="hit-target opacity-0 focus-visible:opacity-100 group-hover/bullet:opacity-100 absolute -right-5 top-1/2 -translate-y-1/2 p-0.5 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 z-30 transition-opacity"
                title={tf("delete")}
                aria-label={tf("delete")}
              >
                <Trash2 size={10} />
              </button>
            </li>
          ))}
        </ul>
        {isLastPart && (
        <button
          type="button"
          onClick={() => updateBullets(idx, [...exp.bullets, doc.new_bullet])}
          className="opacity-0 group-hover/exp:opacity-100 focus-visible:opacity-100 absolute left-0 top-full -mt-1 flex h-6 items-center gap-1 text-xs text-paper-muted hover:text-primary transition-opacity z-30"
        >
          <PlusCircle size={10} /> {tf("add_bullet")}
        </button>
        )}
      </div>
    );
  }

  if (blockId.startsWith("project_")) {
    const idx = parseInt(blockId.split("_")[1]);
    const proj = data.projects[idx];
    if (!proj) return null;
    return (
      <div className="flex flex-col w-full text-left">
        <EditableText value={proj.title} onChange={(v) => updateProject(idx, "title", v)} className="font-bold text-inherit leading-snug" style={{ fontSize: toPx(baseFontSize + 0.5) }} placeholder={tf("project_name")} />
        <EditableText value={proj.description} onChange={(v) => updateProject(idx, "description", v)} className="text-inherit text-justify leading-relaxed mt-0.5" style={{ fontSize: toPx(baseFontSize), lineHeight: lh, ...roleStyle("body") }} multiline placeholder={tf("description")} />
        {proj.stack && (
          <div className="text-paper-muted mt-0.5" style={{ fontSize: toPx(baseFontSize - 0.5) }}>
            <span className="font-bold text-inherit">{doc.stack}</span>
            <EditableText value={proj.stack} onChange={(v) => updateProject(idx, "stack", v)} placeholder="React, Node..." className="italic" />
          </div>
        )}
      </div>
    );
  }

  if (blockId === "content_certifications") {
    return <EditableText value={personalInfo.certifications ?? ""} onChange={(v) => updatePersonalInfo("certifications", v)} className="text-inherit w-full text-left" style={{ fontSize: toPx(baseFontSize), lineHeight: lh }} multiline placeholder={tf("certifications")} />;
  }

  if (blockId === "content_interests") {
    return <EditableText value={personalInfo.interests ?? ""} onChange={(v) => updatePersonalInfo("interests", v)} className="text-inherit w-full text-left" style={{ fontSize: toPx(baseFontSize), lineHeight: lh }} multiline placeholder={tf("interests")} />;
  }

  return null;
}

/** Graphical separator above an experience (same height as in the PDF). */
function ItemSeparatorLine({ theme, accent }: { theme?: CVTheme; accent: string }) {
  const spec = separatorSpec(theme, accent);
  if (!spec) return <div aria-hidden className="shrink-0" style={{ height: ptsToPx(ITEM_SPACING) }} />;
  const line = {
    width: spec.width === "100%" ? "100%" : ptsToPx(spec.width),
    borderTop: `${ptsToPx(spec.thickness)} ${spec.style} ${spec.color}`,
  };
  return (
    <div aria-hidden className="flex flex-col shrink-0" style={{ height: ptsToPx(SEPARATOR_HEIGHT), paddingTop: ptsToPx(SEPARATOR_LINE_TOP), gap: ptsToPx(1.5) }}>
      <div style={line} />
      {spec.double && <div style={line} />}
    </div>
  );
}

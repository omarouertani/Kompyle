"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import {
  AlertTriangle, Award, Briefcase, Check, ChevronDown, Copy, Eye, GraduationCap, Languages, Layers, Plus, RotateCcw, User, Wrench, FolderGit2, X,
} from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { cn } from "@/lib/utils";
import { importWarnings, type ImportResult, type ImportedCV, type ImportWarning } from "@/lib/cv-import/schema";
import { measureCoverage, hasPartialCoverage } from "@/lib/cv-import/postprocess";
import { isPageNumber } from "@/lib/cv-import/local-parser";
import type { CVLang } from "@/types/cv";
import { cvDocText } from "@/lib/cv-i18n";
import type { ImportTarget } from "./CVImportView";

interface ImportReviewProps {
  result: ImportResult;
  /** Texte extrait du document : lignes non classées et texte source. */
  sourceText?: string;
  translation?: boolean;
  canCreateProfile: boolean;
  applying: boolean;
  onRestart: () => void;
  onApply: (cv: ImportedCV, target: ImportTarget) => void;
}

type Experience = ImportedCV["experiences"][number];
type Education = ImportedCV["education"][number];
type Skill = ImportedCV["skills"][number];
type Project = ImportedCV["projects"][number];
type Custom = NonNullable<ImportedCV["customSections"]>[number];

const newId = () => crypto.randomUUID();

/** Brouillon → CV appliqué : puces et langues vides retirées, espaces superflus ôtés. */
function finalize(cv: ImportedCV): ImportedCV {
  const clean = (s: string) => s.replace(/\s+/g, " ").trim();
  return {
    ...cv,
    experiences: cv.experiences
      .map((e) => ({ ...e, title: clean(e.title), org: clean(e.org), date: clean(e.date), bullets: e.bullets.map(clean).filter(Boolean) }))
      .filter((e) => e.title || e.org || e.bullets.length),
    education: cv.education.map((e) => ({ ...e, degree: clean(e.degree), institution: clean(e.institution), date: clean(e.date ?? "") })).filter((e) => e.degree || e.institution),
    skills: cv.skills.map((s) => ({ ...s, category: clean(s.category), items: clean(s.items) })).filter((s) => s.items),
    spokenLanguages: cv.spokenLanguages.map(clean).filter(Boolean),
    projects: cv.projects
      .map((p) => ({ ...p, title: clean(p.title), description: p.description.trim(), stack: clean(p.stack ?? "") || undefined }))
      .filter((p) => p.title || p.description),
    customSections: (cv.customSections ?? []).map((c) => ({ ...c, title: clean(c.title), content: c.content.trim() })).filter((c) => c.content),
    personalInfo: {
      ...cv.personalInfo,
      certifications: cv.personalInfo.certifications?.trim() || undefined,
      interests: cv.personalInfo.interests?.trim() || undefined,
    },
  };
}

/**
 * Écran de vérification : chaque champ importé est modifiable avant
 * application (identité, langue du CV, postes avec leurs puces, formations,
 * compétences, langues, projets, certifications, rubriques libres). Les lignes du document qui ne figurent dans aucun
 * champ sont signalées, avec le texte source, pour être récupérées.
 */
export function ImportReview({ translation, result, sourceText, canCreateProfile, applying, onRestart, onApply }: ImportReviewProps) {
  const t = useTranslations("CVImport");
  // Brouillon modifiable, réinitialisé quand une nouvelle analyse arrive.
  const [base, setBase] = useState(result);
  const [draft, setDraft] = useState<ImportedCV>(result.cv);
  if (base !== result) {
    setBase(result);
    setDraft(result.cv);
  }
  const pi = draft.personalInfo;
  const [mode, setMode] = useState<"replace" | "new">(translation && canCreateProfile ? "new" : "replace");
  const [profileName, setProfileName] = useState(translation ? (result.cv.personalInfo.name || t("default_profile_name")) + " · " + result.cv.language?.toUpperCase() : result.cv.personalInfo.name || "");
  const [showSource, setShowSource] = useState(false);
  const [copied, setCopied] = useState<number | null>(null);

  const coverage = useMemo(() => (sourceText ? measureCoverage(sourceText, draft) : null), [sourceText, draft]);
  // Numéros de page : éléments de mise en page, pas du contenu à récupérer.
  const unplacedAll = (coverage?.missingLines ?? []).map((line, k) => ({ line, at: coverage?.missingIndexes?.[k] ?? [] })).filter((u) => !isPageNumber(u.line));
  const unplaced = unplacedAll.map((u) => u.line);
  const warnings: ImportWarning[] = useMemo(() => {
    const live = importWarnings(draft);
    if (coverage ? hasPartialCoverage(coverage) : result.warnings.includes("partial")) live.push("partial");
    return live;
  }, [draft, coverage, result.warnings]);

  const setPi = (patch: Partial<ImportedCV["personalInfo"]>) => setDraft((d) => ({ ...d, personalInfo: { ...d.personalInfo, ...patch } }));
  const setExp = (i: number, patch: Partial<Experience>) =>
    setDraft((d) => ({ ...d, experiences: d.experiences.map((e, j) => (j === i ? { ...e, ...patch } : e)) }));
  const setEdu = (i: number, patch: Partial<Education>) =>
    setDraft((d) => ({ ...d, education: d.education.map((e, j) => (j === i ? { ...e, ...patch } : e)) }));
  const setSkill = (i: number, patch: Partial<Skill>) => setDraft((d) => ({ ...d, skills: d.skills.map((s, j) => (j === i ? { ...s, ...patch } : s)) }));
  const setProject = (i: number, patch: Partial<Project>) => setDraft((d) => ({ ...d, projects: d.projects.map((p, j) => (j === i ? { ...p, ...patch } : p)) }));
  const setCustom = (i: number, patch: Partial<Custom>) =>
    setDraft((d) => ({ ...d, customSections: (d.customSections ?? []).map((c, j) => (j === i ? { ...c, ...patch } : c)) }));

  const custom = draft.customSections ?? [];
  const lang: CVLang = draft.language === "en" ? "en" : "fr";

  const copyLine = async (line: string, i: number) => {
    try {
      await navigator.clipboard.writeText(line);
      setCopied(i);
      setTimeout(() => setCopied((c) => (c === i ? null : c)), 1500);
    } catch {
      /* presse-papiers indisponible : la ligne reste visible et sélectionnable */
    }
  };
  // Rubrique « À classer » : son titre est imprimé dans le CV, il suit donc la
  // langue du CV choisie au moment d'appliquer (namespace CVDocument).
  const [unsortedIds, setUnsortedIds] = useState<string[]>([]);
  const keepUnplaced = () => {
    const id = newId();
    setUnsortedIds((ids) => [...ids, id]);
    setDraft((d) => ({ ...d, customSections: [...(d.customSections ?? []), { id, title: "", content: unplaced.join("\n") }] }));
  };
  const withTitles = (cv: ImportedCV): ImportedCV => ({
    ...cv,
    customSections: (cv.customSections ?? []).map((s) => (unsortedIds.includes(s.id) && !s.title.trim() ? { ...s, title: cvDocText(lang).unsorted_section_title } : s)),
  });

  const missing = new Set(unplacedAll.flatMap((u) => u.at));

  return (
    <div className="flex flex-col gap-3">
      {/* Où appliquer */}
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1 text-xs font-semibold text-muted-foreground">{t("target_title")}</legend>
        {translation ? <p className="text-xs">{t(canCreateProfile ? "translation_separate" : "translation_language")}</p> :
          <TargetOption checked={mode === "replace"} onSelect={() => setMode("replace")} title={t("target_replace")} hint={t("target_replace_hint")} />}
        {canCreateProfile && (
          <TargetOption checked={mode === "new"} onSelect={() => setMode("new")} title={t("target_new")} hint={t("target_new_hint")}>
            {mode === "new" && (
              <input
                value={profileName}
                onChange={(e) => setProfileName(e.target.value)}
                placeholder={t("profile_name_placeholder")}
                className="mt-2 h-8 w-full rounded-md border border-input bg-elevated px-2.5 text-xs"
              />
            )}
          </TargetOption>
        )}
      </fieldset>

      <p className="px-0.5 text-xs text-muted-foreground">{t("edit_hint")}</p>

      {/* Identité */}
      <Card icon={<User size={14} />} title={t("sec_identity")}>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <TextField label={t("field_name")} value={pi.name} onChange={(v) => setPi({ name: v })} />
          <TextField label={t("field_role")} value={pi.role} onChange={(v) => setPi({ role: v })} />
          <TextField label={t("field_email")} value={pi.email} onChange={(v) => setPi({ email: v })} />
          <TextField label={t("field_phone")} value={pi.phone} onChange={(v) => setPi({ phone: v })} />
          <TextField label={t("field_location")} value={pi.location} onChange={(v) => setPi({ location: v })} />
          <TextField label={t("field_linkedin")} value={pi.linkedin} onChange={(v) => setPi({ linkedin: v })} />
        </div>
        {pi.techLine && <TextField label={t("field_stack")} value={pi.techLine} onChange={(v) => setPi({ techLine: v })} />}
        {pi.summary && <TextArea label={t("field_summary")} value={pi.summary} rows={3} onChange={(v) => setPi({ summary: v })} />}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-xs font-medium text-muted-foreground">{t("review_lang_label")}</span>
          {translation ? t(lang === "en" ? "lang_en" : "lang_fr") : <>
            <SegmentedControl<CVLang>
              value={lang}
              onChange={(v) => setDraft((d) => ({ ...d, language: v }))}
              options={[{ value: "fr", label: t("lang_fr") }, { value: "en", label: t("lang_en") }]}
              aria-label={t("review_lang_label")}
            />
            <span className="text-xs text-muted-foreground">{t("review_lang_hint", { lang: result.cv.language === "en" ? t("lang_en") : t("lang_fr") })}</span>
          </>}
        </div>
      </Card>

      {/* Expériences : employeur, période et puces de chaque poste */}
      <Card
        icon={<Briefcase size={14} />}
        title={t("sec_experience")}
        count={draft.experiences.length}
        action={<AddButton label={t("add_entry")} onClick={() => setDraft((d) => ({ ...d, experiences: [...d.experiences, { id: newId(), title: "", org: "", date: "", bullets: [] }] }))} />}
      >
        {draft.experiences.length === 0 && <p className="text-xs text-muted-foreground">{t("none_found")}</p>}
        {draft.experiences.map((e, i) => (
          <Entry
            key={e.id}
            summary={[e.title, e.org].filter(Boolean).join(" — ") || t("missing")}
            meta={[e.date, t("bullets_count", { count: e.bullets.filter((b) => b.trim()).length })].filter(Boolean).join(" · ")}
            flagged={!e.title || !e.org || !e.date}
            removeLabel={t("remove_entry")}
            onRemove={() => setDraft((d) => ({ ...d, experiences: d.experiences.filter((_, j) => j !== i) }))}
          >
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <TextField label={t("field_title")} value={e.title} onChange={(v) => setExp(i, { title: v })} />
              <TextField label={t("field_org")} value={e.org} onChange={(v) => setExp(i, { org: v })} />
              <TextField label={t("field_date")} value={e.date} onChange={(v) => setExp(i, { date: v })} />
            </div>
            <TextArea label={t("field_bullets")} value={e.bullets.join("\n")} rows={Math.min(8, Math.max(2, e.bullets.length + 1))} onChange={(v) => setExp(i, { bullets: v.split("\n") })} />
          </Entry>
        ))}
      </Card>

      {/* Formations */}
      <Card
        icon={<GraduationCap size={14} />}
        title={t("sec_education")}
        count={draft.education.length}
        action={<AddButton label={t("add_entry")} onClick={() => setDraft((d) => ({ ...d, education: [...d.education, { id: newId(), degree: "", institution: "", date: "" }] }))} />}
      >
        {draft.education.length === 0 && <p className="text-xs text-muted-foreground">{t("none_found")}</p>}
        {draft.education.map((e, i) => (
          <Entry
            key={e.id}
            summary={[e.degree, e.institution].filter(Boolean).join(" — ") || t("missing")}
            meta={e.date ?? ""}
            flagged={!e.degree || !e.institution}
            removeLabel={t("remove_entry")}
            onRemove={() => setDraft((d) => ({ ...d, education: d.education.filter((_, j) => j !== i) }))}
          >
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <TextField label={t("field_degree")} value={e.degree} onChange={(v) => setEdu(i, { degree: v })} />
              <TextField label={t("field_institution")} value={e.institution} onChange={(v) => setEdu(i, { institution: v })} />
              <TextField label={t("field_date")} value={e.date ?? ""} onChange={(v) => setEdu(i, { date: v })} />
            </div>
          </Entry>
        ))}
      </Card>

      {/* Compétences et langues */}
      <div className="grid grid-cols-1 gap-3 @3xl:grid-cols-2">
        <Card
          icon={<Wrench size={14} />}
          title={t("sec_skills")}
          count={draft.skills.length}
          action={<AddButton label={t("add_entry")} onClick={() => setDraft((d) => ({ ...d, skills: [...d.skills, { id: newId(), category: "", items: "" }] }))} />}
        >
          {draft.skills.length === 0 && <p className="text-xs text-muted-foreground">{t("none_found")}</p>}
          {draft.skills.map((s, i) => (
            <div key={s.id} className="flex items-end gap-1.5">
              <TextField className="w-2/5" label={t("field_category")} value={s.category} onChange={(v) => setSkill(i, { category: v })} />
              <TextField className="flex-1" label={t("field_items")} value={s.items} onChange={(v) => setSkill(i, { items: v })} />
              <RemoveButton label={t("remove_entry")} onClick={() => setDraft((d) => ({ ...d, skills: d.skills.filter((_, j) => j !== i) }))} />
            </div>
          ))}
        </Card>
        <Card icon={<Languages size={14} />} title={t("sec_languages")} count={draft.spokenLanguages.filter((l) => l.trim()).length}>
          <TextArea label={t("field_languages")} value={draft.spokenLanguages.join("\n")} rows={Math.max(2, draft.spokenLanguages.length + 1)} onChange={(v) => setDraft((d) => ({ ...d, spokenLanguages: v.split("\n") }))} />
        </Card>
      </div>

      {/* Projets */}
      <Card
        icon={<FolderGit2 size={14} />}
        title={t("sec_projects")}
        count={draft.projects.length}
        action={<AddButton label={t("add_entry")} onClick={() => setDraft((d) => ({ ...d, projects: [...d.projects, { id: newId(), title: "", description: "", stack: "" }] }))} />}
      >
        {draft.projects.length === 0 && <p className="text-xs text-muted-foreground">{t("none_found")}</p>}
        {draft.projects.map((p, i) => (
          <Entry
            key={p.id}
            summary={p.title || t("missing")}
            meta={p.stack ?? ""}
            flagged={!p.title}
            removeLabel={t("remove_entry")}
            onRemove={() => setDraft((d) => ({ ...d, projects: d.projects.filter((_, j) => j !== i) }))}
          >
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <TextField label={t("field_project_title")} value={p.title} onChange={(v) => setProject(i, { title: v })} />
              <TextField label={t("field_stack")} value={p.stack ?? ""} onChange={(v) => setProject(i, { stack: v })} />
            </div>
            <TextArea label={t("field_description")} value={p.description} rows={Math.min(8, Math.max(2, p.description.split("\n").length + 1))} onChange={(v) => setProject(i, { description: v })} />
          </Entry>
        ))}
      </Card>

      {/* Certifications (et centres d'intérêt) : texte libre, comme dans le CV */}
      <Card icon={<Award size={14} />} title={t("sec_certifications")} count={pi.certifications?.trim() ? pi.certifications.split(/\n|,\s+/).filter((c) => c.trim()).length : 0}>
        <TextArea label={t("field_certifications")} value={pi.certifications ?? ""} rows={Math.max(2, (pi.certifications ?? "").split("\n").length + 1)} onChange={(v) => setPi({ certifications: v })} />
        {(pi.interests !== undefined || result.cv.personalInfo.interests) && (
          <TextArea label={t("field_interests")} value={pi.interests ?? ""} rows={2} onChange={(v) => setPi({ interests: v })} />
        )}
      </Card>

      {/* Rubriques libres, dont « À classer » créée depuis le texte source */}
      <Card
        icon={<Layers size={14} />}
        title={t("sec_custom")}
        count={custom.length}
        action={<AddButton label={t("add_entry")} onClick={() => setDraft((d) => ({ ...d, customSections: [...(d.customSections ?? []), { id: newId(), title: "", content: "" }] }))} />}
      >
        {custom.length === 0 && <p className="text-xs text-muted-foreground">{t("none_found")}</p>}
        {custom.map((c, i) => {
          const unsorted = unsortedIds.includes(c.id);
          const fallback = unsorted ? cvDocText(lang).unsorted_section_title : "";
          return (
            <Entry
              key={c.id}
              summary={c.title || fallback || t("missing")}
              meta={t("lines_count", { count: c.content.split("\n").filter((l) => l.trim()).length })}
              flagged={(!c.title && !unsorted) || !c.content.trim()}
              defaultOpen={unsorted}
              removeLabel={t("remove_entry")}
              onRemove={() => {
                setUnsortedIds((ids) => ids.filter((id) => id !== c.id));
                setDraft((d) => ({ ...d, customSections: (d.customSections ?? []).filter((_, j) => j !== i) }));
              }}
            >
              <TextField label={t("field_section_title")} value={c.title} placeholder={fallback} onChange={(v) => setCustom(i, { title: v })} />
              <TextArea label={t("field_content")} value={c.content} rows={Math.min(10, Math.max(3, c.content.split("\n").length + 1))} onChange={(v) => setCustom(i, { content: v })} />
            </Entry>
          );
        })}
      </Card>

      {/* Lignes du document absentes de tous les champs */}
      {sourceText && (
        <div className={cn("rounded-lg border px-3.5 py-2.5", unplaced.length ? "border-warning/30 bg-panel" : "border-border/70 bg-panel")}>
          <div className="flex flex-wrap items-center gap-2">
            <p className={cn("flex items-center gap-1.5 text-xs font-semibold", unplaced.length ? "text-warning" : "text-muted-foreground")}>
              {unplaced.length ? <AlertTriangle size={13} /> : <Check size={13} />}
              {unplaced.length ? t("unplaced_title", { count: unplaced.length }) : t("unplaced_none")}
            </p>
            <Button variant="ghost" size="sm" className="ml-auto h-7 gap-1.5 px-2 text-xs text-muted-foreground" onClick={() => setShowSource((s) => !s)} aria-expanded={showSource}>
              <Eye size={13} />
              {showSource ? t("source_hide") : t("source_show")}
            </Button>
          </div>
          {unplaced.length > 0 && (
            <>
              <p className="mt-1 text-xs leading-snug text-muted-foreground">{t("unplaced_hint")}</p>
              <ul className="mt-2 flex flex-col gap-1">
                {unplaced.map((line, i) => (
                  <li key={`${i}-${line}`} className="flex items-start gap-2 rounded-md border border-divider bg-elevated px-2 py-1">
                    <span className="min-w-0 flex-1 select-text break-words text-xs leading-relaxed">{line}</span>
                    <Button variant="ghost" size="sm" className="h-6 shrink-0 gap-1 px-1.5 text-xs text-muted-foreground" onClick={() => copyLine(line, i)}>
                      {copied === i ? <Check size={12} /> : <Copy size={12} />}
                      {copied === i ? t("unplaced_copied") : t("unplaced_copy")}
                    </Button>
                  </li>
                ))}
              </ul>
              <Button variant="outline" size="sm" className="mt-2 h-7 gap-1.5 text-xs" onClick={keepUnplaced}>
                <Plus size={13} />
                {t("unplaced_add")}
              </Button>
            </>
          )}
          {showSource && (
            <div className="mt-2 max-h-80 overflow-y-auto rounded-md border border-divider bg-elevated px-3 py-2">
              {unplaced.length > 0 && <p className="mb-1.5 text-xs text-muted-foreground">{t("source_legend")}</p>}
              <pre className="whitespace-pre-wrap break-words font-sans text-xs leading-relaxed text-foreground/85">
                {sourceText.split("\n").map((line, i) => (
                  <span key={i} className={cn("block", missing.has(i) && "rounded-sm bg-warning/15 text-foreground")}>
                    {line || " "}
                  </span>
                ))}
              </pre>
            </div>
          )}
        </div>
      )}

      {/* Ce qui manque (recalculé sur le brouillon) */}
      {warnings.length > 0 && (
        <div className="rounded-lg border border-warning/30 bg-panel px-3.5 py-2.5 text-xs text-warning">
          <p className="mb-1 flex items-center gap-1.5 font-semibold">
            <AlertTriangle size={13} />
            {t("warnings_title")}
          </p>
          <ul className="list-disc space-y-0.5 pl-5">
            {warnings.map((w) => <li key={w}>{t(`warn_${w}`)}</li>)}
          </ul>
        </div>
      )}



      <div className="sticky bottom-0 z-10 flex flex-wrap justify-end gap-2 border-t border-divider bg-panel py-3">
        <Button variant="ghost" size="sm" className="h-8 rounded-lg text-xs text-muted-foreground" onClick={onRestart} disabled={applying}>
          <RotateCcw size={13} />
          {t(translation ? "translation_cancel" : "restart")}
        </Button>
        <Button
          size="sm"
          className="h-8 text-xs"
          onClick={() => onApply(finalize(withTitles(draft)), mode === "new" ? { mode: "new", profileName: profileName.trim() } : { mode: "replace" })}
          disabled={applying || (mode === "new" && !profileName.trim())}
        >
          <Check size={13} />
          {t(translation ? "translation_save" : "apply")}
        </Button>
      </div>
    </div>
  );
}

function Card({ icon, title, count, action, children }: { icon: React.ReactNode; title: string; count?: number; action?: React.ReactNode; children: React.ReactNode }) {
  const [expanded, setExpanded] = useState(count !== 0);
  const visible = count === undefined || expanded || count > 0;
  return (
    <section className="flex flex-col gap-2 rounded-lg border border-divider bg-panel px-3.5 py-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex min-h-6 items-center gap-1.5 text-xs font-semibold">
          <span className="text-primary">{icon}</span>
          {count === 0 ? (
            <button type="button" className="flex min-h-6 items-center gap-2 hover:text-primary"
              aria-expanded={visible} onClick={() => setExpanded(value => !value)}>
              {title}<span aria-hidden>{visible ? "−" : "+"}</span>
            </button>
          ) : title}
          {count !== undefined && (
            <span className="rounded-full border border-divider px-1.5 text-xs tabular-nums text-muted-foreground">{count}</span>
          )}
        </h3>
        {action}
      </div>
      {visible && children}
    </section>
  );
}

/** Entrée repliable (poste, formation, projet, rubrique) : résumé lisible, champs modifiables à l'ouverture. */
function Entry({
  summary, meta, flagged, defaultOpen, removeLabel, onRemove, children,
}: { summary: string; meta: string; flagged: boolean; defaultOpen?: boolean; removeLabel: string; onRemove: () => void; children: React.ReactNode }) {
  // Ouverte au départ si incomplète ; ensuite, seule la personne la replie ou l'ouvre
  // (elle ne se referme pas pendant qu'on complète le champ manquant).
  const [initiallyOpen] = useState(flagged || !!defaultOpen);
  return (
    <details className="group rounded-md border border-divider bg-elevated" open={initiallyOpen}>
      <summary className="flex cursor-pointer list-none items-center gap-2 px-2.5 py-1.5 [&::-webkit-details-marker]:hidden">
        <ChevronDown size={13} className="shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
        <span className="min-w-0 flex-1">
          <span className={cn("block truncate text-xs font-medium", flagged && "text-warning")}>{summary}</span>
          {meta && <span className="block truncate text-xs text-muted-foreground">{meta}</span>}
        </span>
        <RemoveButton label={removeLabel} onClick={onRemove} />
      </summary>
      <div className="flex flex-col gap-2 border-t border-divider px-2.5 py-2">{children}</div>
    </details>
  );
}

function TextField({ label, value, onChange, className, placeholder }: { label: string; value: string; onChange: (v: string) => void; className?: string; placeholder?: string }) {
  return (
    <label className={cn("flex min-w-0 flex-col gap-0.5", className)}>
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <Input value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className="h-8 bg-elevated text-xs" />
    </label>
  );
}

function TextArea({ label, value, rows, onChange }: { label: string; value: string; rows: number; onChange: (v: string) => void }) {
  return (
    <label className="flex flex-col gap-0.5">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <Textarea value={value} rows={rows} onChange={(e) => onChange(e.target.value)} className="min-h-0 bg-elevated text-xs leading-relaxed" />
    </label>
  );
}

function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button variant="ghost" size="sm" className="h-6 gap-1 px-1.5 text-xs font-normal text-muted-foreground" onClick={onClick}>
      <Plus size={12} />
      {label}
    </Button>
  );
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button
      variant="ghost"
      size="sm"
      className="mb-px h-7 w-7 shrink-0 p-0 text-muted-foreground hover:text-destructive"
      aria-label={label}
      title={label}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onClick();
      }}
    >
      <X size={13} />
    </Button>
  );
}

function TargetOption({ checked, onSelect, title, hint, children }: { checked: boolean; onSelect: () => void; title: string; hint: string; children?: React.ReactNode }) {
  return (
    <label className={cn("cursor-pointer rounded-lg border px-3.5 py-2.5 transition-colors", checked ? "border-primary/50 bg-selected" : "border-divider bg-panel hover:border-primary/30")}>
      <span className="flex items-start gap-2">
        <input type="radio" checked={checked} onChange={onSelect} className="mt-0.5 accent-[var(--primary)]" />
        <span className="flex-1">
          <span className="block text-xs font-semibold">{title}</span>
          <span className="block text-xs leading-snug text-muted-foreground">{hint}</span>
          {children}
        </span>
      </span>
    </label>
  );
}

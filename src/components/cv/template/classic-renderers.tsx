import React from "react";
import { View, Text, Link, KeepTogether } from "@/components/pdf-primitives";
import type { CVData } from "@/types/cv";
import { wrapText, formatUrl, displayUrl, DiffText, RichText, hasInlineHtml } from "@/utils/pdf-text-utils";
import { docLabel, sectionTitle } from "./shared";
import type { ClassicStyles } from "./classic-styles";
import { skillFill } from "@/lib/skill-levels";
import { SKILL_BAR_CELL_GAP, SKILL_BAR_COLUMNS, SKILL_BAR_ROW_GAP, SKILL_CATEGORY_GAP, SKILL_CATEGORY_WIDTH, SKILL_TAG } from "@/lib/skill-layout";
import { ITEM_SPACING, SEPARATOR_HEIGHT, SEPARATOR_LINE_TOP, separatorSpec } from "@/lib/item-separator";

/** Separator above an experience: borders only, no text (ATS-neutral). */
function renderSeparator(data: CVData): React.ReactNode {
  const spec = separatorSpec(data.layout?.theme, "#1f2d3d");
  if (!spec) return <View style={{ height: ITEM_SPACING }} />;
  const line = { width: spec.width, borderTopWidth: spec.thickness, borderTopStyle: spec.style, borderTopColor: spec.color };
  return (
    <View style={{ height: SEPARATOR_HEIGHT, paddingTop: SEPARATOR_LINE_TOP, flexDirection: "column" }}>
      <View style={line} />
      {spec.double && <View style={{ ...line, marginTop: 1.5 }} />}
    </View>
  );
}

// ─── Section renderers ───────────────────────────────────────────────────────

export type SectionRenderer = (data: CVData, styles: ClassicStyles, originalData?: CVData, part?: "title" | "content" | "item", itemIndex?: number, range?: { part: number; from: number; to: number }) => React.ReactNode;

export const renderContact: SectionRenderer = (data, styles, originalData, part) => {
  const { personalInfo } = data;
  const showTitle = !part || part === "title";
  const showContent = !part || part === "content";
  return (
    <>
      {showTitle && <RichText style={styles.h2} value={sectionTitle(data, "contact")} />}

      {showContent && (
        <>
          <KeepTogether style={styles.contactItem}>
            <Text style={styles.contactLabel}>{docLabel(data, "contact_email")}</Text>
            <Link src={`mailto:${personalInfo.email}`} style={styles.contactLink}>
              {hasInlineHtml(personalInfo.email) ? personalInfo.email : wrapText(personalInfo.email)}
            </Link>
          </KeepTogether>

          <KeepTogether style={styles.contactItem}>
            <Text style={styles.contactLabel}>{docLabel(data, "contact_phone")}</Text>
            <Text style={styles.contactValue}>{personalInfo.phone}</Text>
          </KeepTogether>

          <KeepTogether style={styles.contactItem}>
            <Text style={styles.contactLabel}>{docLabel(data, "contact_location")}</Text>
            <Text style={styles.contactValue}>{personalInfo.location}</Text>
          </KeepTogether>

          <KeepTogether style={styles.contactItem}>
            <Text style={styles.contactLabel}>{docLabel(data, "contact_linkedin")}</Text>
            <Link src={formatUrl(personalInfo.linkedin)} style={styles.contactLink}>
              {hasInlineHtml(personalInfo.linkedin) ? personalInfo.linkedin : wrapText(displayUrl(personalInfo.linkedin, true))}
            </Link>
          </KeepTogether>

          {personalInfo.portfolio && (
            <KeepTogether style={[styles.contactItem, styles.contactItemLast]}>
              <Text style={styles.contactLabel}>{docLabel(data, "contact_portfolio")}</Text>
              <Link src={formatUrl(personalInfo.portfolio)} style={styles.contactLink}>
                {hasInlineHtml(personalInfo.portfolio) ? personalInfo.portfolio : wrapText(displayUrl(personalInfo.portfolio))}
              </Link>
            </KeepTogether>
          )}
        </>
      )}
    </>
  );
};

export const renderSkills: SectionRenderer = (data, styles, originalData, part, itemIndex) => {
  const { skills } = data;
  if (!skills.length) return null;
  const mode = data.layout?.theme?.skillMode ?? "text";

  // Items d'un groupe selon le mode choisi (texte brut, tags ou barres).
  const renderItems = (group: (typeof skills)[number], i: number) => {
    if (mode === "tags") {
      const itemsArray = group.items.split(",").map((s) => s.trim()).filter(Boolean);
      return (
        <View style={{ flexDirection: "row", flexWrap: "wrap", flex: 1, alignItems: "center" }}>
          {itemsArray.map((item, idx) => (
            <View key={idx} style={[styles.skillTag, {
              paddingVertical: SKILL_TAG.padY, paddingHorizontal: SKILL_TAG.padX, borderWidth: SKILL_TAG.border,
              borderRadius: SKILL_TAG.radius, marginRight: SKILL_TAG.gap, marginBottom: SKILL_TAG.gap,
            }]}>
              <Text style={[styles.skillTagText, { lineHeight: styles.skillList.lineHeight }]}>{item}</Text>
            </View>
          ))}
        </View>
      );
    }
    if (mode === "bars") {
      const itemsArray = group.items.split(",").map((s) => s.trim()).filter(Boolean);
      return (
        <View style={{ flexDirection: "row", flexWrap: "wrap", flex: 1 }}>
          {itemsArray.map((item, idx) => (
            <View key={idx} style={[styles.skillBarRow, {
              width: `${100 / SKILL_BAR_COLUMNS}%`, paddingRight: SKILL_BAR_CELL_GAP, marginBottom: SKILL_BAR_ROW_GAP,
            }]}>
              <Text style={styles.skillBarLabel}>{item}</Text>
              <View style={styles.skillBarTrack}>
                <View style={[styles.skillBarFill, { width: `${skillFill(group, item) * 100}%` }]} />
              </View>
            </View>
          ))}
        </View>
      );
    }
    return (
      <DiffText
        oldText={originalData?.skills[i]?.items}
        newText={group.items}
        style={styles.skillList}
      />
    );
  };

  if (part === "title") {
    return <RichText style={styles.h2} value={sectionTitle(data, "skills")} />;
  }
  if (part === "item") {
    const i = itemIndex ?? 0;
    const group = skills[i];
    if (!group) return null;
    // Tags / barres : catégorie à gauche, compétences à droite (cf. skill-layout).
    if (mode !== "text") {
      return (
        <View key={group.id ?? i} style={{ flexDirection: "row", alignItems: "flex-start" }}>
          <View style={{ width: SKILL_CATEGORY_WIDTH, marginRight: SKILL_CATEGORY_GAP }}>
            <Text style={[styles.skillCat, { marginBottom: 0, lineHeight: styles.skillList.lineHeight }]}>{group.category}</Text>
          </View>
          {renderItems(group, i)}
        </View>
      );
    }
    return (
      <KeepTogether
        key={group.id ?? i}
        style={[styles.skillGroup, i === skills.length - 1 ? styles.skillGroupLast : {}]}
      >
        <Text style={styles.skillCat}>{group.category}</Text>
        {renderItems(group, i)}
      </KeepTogether>
    );
  }
  return (
    <>
      <RichText style={styles.h2} value={sectionTitle(data, "skills")} />
      {skills.map((group, i) => (
        <KeepTogether
          key={group.id ?? i}
          style={[styles.skillGroup, i === skills.length - 1 ? styles.skillGroupLast : {}]}
        >
          <Text style={styles.skillCat}>{group.category}</Text>
          {renderItems(group, i)}
        </KeepTogether>
      ))}
    </>
  );
};

export const renderLanguages: SectionRenderer = (data, styles, originalData, part) => {
  const { spokenLanguages } = data;
  if (!spokenLanguages.length) return null;
  const showTitle = !part || part === "title";
  const showContent = !part || part === "content";
  return (
    <>
      {showTitle && <RichText style={styles.h2} value={sectionTitle(data, "languages")} />}
      {showContent && (
        <View style={styles.sideBlock}>
          {spokenLanguages.map((lang, i) => (
            <Text key={i} style={styles.sideBlockText}>
              {lang}
            </Text>
          ))}
        </View>
      )}
    </>
  );
};

export const renderEducation: SectionRenderer = (data, styles, originalData, part, itemIndex) => {
  const { education } = data;
  if (!education.length) return null;
  if (part === "title") {
    return <RichText style={styles.h2} value={sectionTitle(data, "education")} />;
  }
  if (part === "item") {
    const i = itemIndex ?? 0;
    const edu = education[i];
    if (!edu) return null;
    return (
      <KeepTogether
        key={edu.id ?? i}
        break={edu.forcePageBreak}
        style={[
          styles.sideBlock,
          edu.customMarginBottom !== undefined ? { marginBottom: edu.customMarginBottom } : {},
        ]}
      >
        <Text style={styles.sideBlockLead}>{edu.degree}</Text>
        <Text style={styles.sideBlockSub}>{edu.institution}</Text>
        {edu.date ? <Text style={styles.eduDate}>{edu.date}</Text> : null}
      </KeepTogether>
    );
  }
  return (
    <>
      <RichText style={styles.h2} value={sectionTitle(data, "education")} />
      {education.map((edu, i) => (
        <KeepTogether
          key={edu.id ?? i}
          break={edu.forcePageBreak}
          style={[
            styles.sideBlock,
            edu.customMarginBottom !== undefined ? { marginBottom: edu.customMarginBottom } : {},
          ]}
        >
          <Text style={styles.sideBlockLead}>{edu.degree}</Text>
          <Text style={styles.sideBlockSub}>{edu.institution}</Text>
          {edu.date ? <Text style={styles.eduDate}>{edu.date}</Text> : null}
        </KeepTogether>
      ))}
    </>
  );
};

export const renderSummary: SectionRenderer = (data, styles, originalData, part) => {
  if (!data.personalInfo.summary) return null;
  const { personalInfo } = data;
  const showTitle = !part || part === "title";
  const showContent = !part || part === "content";
  return (
    <>
      {showTitle && <RichText style={styles.h2} value={sectionTitle(data, "summary")} />}
      {showContent && (
        <DiffText
          oldText={originalData?.personalInfo.summary}
          newText={personalInfo.summary}
          style={styles.summary}
        />
      )}
    </>
  );
};

export const renderExperience: SectionRenderer = (data, styles, originalData, part, itemIndex, range) => {
  const { experiences } = data;
  if (!experiences.length) return null;
  if (part === "title") {
    return <RichText style={styles.h2} value={sectionTitle(data, "experience")} />;
  }
  if (part === "item") {
    const i = itemIndex ?? 0;
    const exp = experiences[i];
    if (!exp) return null;
    // Long entry continued on another page (same ranges as the canvas): a
    // continuation shows its bullets only, without the heading.
    const from = range?.from ?? 0;
    const to = range?.to ?? exp.bullets.length;
    const continuation = (range?.part ?? 0) > 0;
    return (
      <View
        key={exp.id ?? i}
        break={exp.forcePageBreak}
        style={[
          styles.entry,
          i === experiences.length - 1 ? styles.entryLast : {},
          exp.customMarginBottom !== undefined ? { marginBottom: exp.customMarginBottom } : {},
        ]}
      >
        {!continuation && i > 0 && renderSeparator(data)}
        {!continuation && (
        <KeepTogether style={styles.entryHead}>
          <View style={styles.entryHeadLeft}>
            <Text>
              <Text style={styles.entryTitle}>{exp.title}</Text>
              <Text> — </Text>
              <Text style={styles.entryOrg}>{exp.org}</Text>
            </Text>
          </View>
          <View style={styles.entryDateWrap}>
            <Text style={styles.entryDate}>{exp.date}</Text>
          </View>
        </KeepTogether>
        )}

        <View style={styles.bulletList}>
          {exp.bullets.map((bullet, j) => j < from || j >= to ? null : (
            <View
              key={j}
              style={[
                styles.bulletRow,
                j === to - 1 ? { marginBottom: 0 } : {},
              ]}
            >
              <Text style={styles.bulletMarker}>•</Text>
              <DiffText
                oldText={originalData?.experiences[i]?.bullets[j]}
                newText={bullet}
                style={styles.bulletText}
              />
            </View>
          ))}
        </View>
      </View>
    );
  }
  return (
    <>
      <RichText style={styles.h2} value={sectionTitle(data, "experience")} />
      {experiences.map((exp, i) => (
        <View
          key={exp.id ?? i}
          break={exp.forcePageBreak}
          style={[
            styles.entry,
            i === experiences.length - 1 ? styles.entryLast : {},
            exp.customMarginBottom !== undefined ? { marginBottom: exp.customMarginBottom } : {},
          ]}
        >
          <KeepTogether style={styles.entryHead}>
            <View style={styles.entryHeadLeft}>
              <Text>
                <Text style={styles.entryTitle}>{exp.title}</Text>
                <Text> — </Text>
                <Text style={styles.entryOrg}>{exp.org}</Text>
              </Text>
            </View>
            <View style={styles.entryDateWrap}>
              <Text style={styles.entryDate}>{exp.date}</Text>
            </View>
          </KeepTogether>

          <View style={styles.bulletList}>
            {exp.bullets.map((bullet, j) => (
              <View
                key={j}
                style={[
                  styles.bulletRow,
                  j === exp.bullets.length - 1 ? { marginBottom: 0 } : {},
                ]}
              >
                <Text style={styles.bulletMarker}>•</Text>
                <DiffText
                  oldText={originalData?.experiences[i]?.bullets[j]}
                  newText={bullet}
                  style={styles.bulletText}
                />
              </View>
            ))}
          </View>
        </View>
      ))}
    </>
  );
};

export const renderProjects: SectionRenderer = (data, styles, originalData, part, itemIndex) => {
  const { projects } = data;
  // Section vide → rien (cohérent avec le template Moderne). Sans cette garde, le
  // template Classique/Canadien affichait un titre « Projets » orphelin, sans contenu.
  if (!projects || projects.length === 0) return null;
  if (part === "title") {
    return <RichText style={styles.h2} value={sectionTitle(data, "projects")} />;
  }
  if (part === "item") {
    const i = itemIndex ?? 0;
    const proj = projects[i];
    if (!proj) return null;
    return (
      <View
        key={proj.id ?? i}
        break={proj.forcePageBreak}
        style={[
          styles.entry,
          i === projects.length - 1 ? styles.entryLast : {},
          proj.customMarginBottom !== undefined ? { marginBottom: proj.customMarginBottom } : {},
        ]}
      >
        <Text style={styles.projTitle}>{proj.title}</Text>
        <DiffText
          oldText={originalData?.projects[i]?.description}
          newText={proj.description}
          style={styles.projDesc}
        />
        {proj.stack && (
          <Text style={styles.projStack}>
            <Text style={styles.projStackBold}>{docLabel(data, "stack")}</Text>
            <Text>{proj.stack}</Text>
          </Text>
        )}
      </View>
    );
  }
  return (
    <>
      <RichText style={styles.h2} value={sectionTitle(data, "projects")} />
      {projects.map((proj, i) => (
        <View
          key={proj.id ?? i}
          break={proj.forcePageBreak}
          style={[
            styles.entry,
            i === projects.length - 1 ? styles.entryLast : {},
            proj.customMarginBottom !== undefined ? { marginBottom: proj.customMarginBottom } : {},
          ]}
        >
          <Text style={styles.projTitle}>{proj.title}</Text>
          <DiffText
            oldText={originalData?.projects[i]?.description}
            newText={proj.description}
            style={styles.projDesc}
          />
          {proj.stack && (
            <Text style={styles.projStack}>
              <Text style={styles.projStackBold}>{docLabel(data, "stack")}</Text>
              <Text>{proj.stack}</Text>
            </Text>
          )}
        </View>
      ))}
    </>
  );
};

export const renderCertifications: SectionRenderer = (data, styles, originalData, part) => {
  const { personalInfo } = data;
  if (!personalInfo.certifications) return null;
  const showTitle = !part || part === "title";
  const showContent = !part || part === "content";
  return (
    <>
      {showTitle && <RichText style={styles.h2} value={sectionTitle(data, "certifications")} />}
      {showContent && <RichText style={styles.sideBlockText} value={personalInfo.certifications} />}
    </>
  );
};

export const renderInterests: SectionRenderer = (data, styles, originalData, part) => {
  const { personalInfo } = data;
  if (!personalInfo.interests) return null;
  const showTitle = !part || part === "title";
  const showContent = !part || part === "content";
  return (
    <>
      {showTitle && <RichText style={styles.h2} value={sectionTitle(data, "interests")} />}
      {showContent && <RichText style={styles.sideBlockText} value={personalInfo.interests} />}
    </>
  );
};

// Registre : ID de section → renderer. Ajouter une section = une entrée ici.
export const SECTION_RENDERERS: Record<string, SectionRenderer> = {
  contact: renderContact,
  skills: renderSkills,
  languages: renderLanguages,
  education: renderEducation,
  summary: renderSummary,
  experience: renderExperience,
  projects: renderProjects,
  certifications: renderCertifications,
  interests: renderInterests,
};

// Rend une colonne (liste d'IDs de sections), en gérant la marge du dernier élément.
export const renderColumn = (ids: string[], data: CVData, styles: ClassicStyles, originalData?: CVData) => {
  const known = ids.filter((id) => SECTION_RENDERERS[id] || id.startsWith("custom_"));
  return known.map((id, i) => {
    const custom = data.customSections?.find(section => id === `custom_${section.id}`);
    const rendered = custom ? <>
      <RichText style={styles.h2} value={custom.title} />
      <RichText style={styles.summary} value={custom.content} />
    </> : SECTION_RENDERERS[id]?.(data, styles, originalData);
    if (!rendered) return null;
    return (
      <View key={id} style={i === known.length - 1 ? styles.sectionLast : styles.section}>
        {rendered}
      </View>
    );
  });
};

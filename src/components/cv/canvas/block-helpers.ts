import type { CVData, SectionId } from "@/types/cv";
import { ALL_SECTION_IDS, getParentSectionId, isCanadianTemplate, isModernTemplate } from "@/lib/cv-layout";

/** Un bloc appartient-il à une section masquable (built-in ou custom) ? */
export function isSectionBlock(blockId: string): boolean {
  const parent = getParentSectionId(blockId);
  return ALL_SECTION_IDS.includes(parent as SectionId) || parent.startsWith("custom_");
}

/** Header blocks on the first page, including the optional portrait. */
export function getHeaderBlockIds(data: CVData, template: string): string[] {
  if (isCanadianTemplate(template)) {
    return [...(data.personalInfo.photo ? ["photo"] : []), "name", "role", "contactLine"];
  }
  const isChaima = isModernTemplate(template);
  return [
    ...(isChaima ? ["photo"] : []),
    "name",
    "role",
    "techLine",
  ];
}

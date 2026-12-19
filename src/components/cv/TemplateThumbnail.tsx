import { useLocale } from "next-intl";
import { getSectionLabel } from "@/lib/cv-layout";
import { FONT_FAMILIES } from "@/lib/cv-fonts";
import { mockCV } from "@/lib/mock-cv";

/** Compact preview of the preset's actual font, accent and section order. */
export function TemplateThumbnail({ templateId, className, documentLabel }: { documentLabel?: string; templateId: string; className?: string }) {
  const data = mockCV(templateId, useLocale() === "fr" ? "fr" : "en");
  const layout = data.layout!;
  const accent = layout.theme?.primaryColor;
  const family = FONT_FAMILIES[layout.theme?.fontFamily ?? "sans"].stack;
  const sections = layout.pages[0].main.slice(0, 4);
  const gap = layout.theme?.sectionMargin ?? 12;

  return (
    <svg viewBox="0 0 210 297" className={className} aria-hidden="true" fontFamily={family}>
      <rect width="210" height="297" fill="#fff" />
      <text x="17" y="29" fontSize="20" fontWeight="700" fill="#25272c">{documentLabel ?? data.personalInfo.name}</text>
      <text x="17" y="42" fontSize="8" fill={accent}>{documentLabel ? "" : data.personalInfo.role}</text>
      <text x="17" y="52" fontSize="6" fill="#52545a">{documentLabel ? "" : data.personalInfo.email}</text>
      <path d="M17 60H193" stroke={accent} strokeWidth="1" />
      {sections.map((id, i) => (
        <g key={id} transform={`translate(17 ${79 + i * (40 + gap)})`}>
          <text fontSize={(layout.theme?.headingSize ?? 12) * 0.75} fontWeight="700" fill={accent}>{getSectionLabel(id, data)}</text>
          {[166, 174, 121].map((width, row) => (
            <rect key={row} y={8 + row * 7} width={width} height="2.5" rx="1" fill="#c7c9cc" />
          ))}
        </g>
      ))}
    </svg>
  );
}

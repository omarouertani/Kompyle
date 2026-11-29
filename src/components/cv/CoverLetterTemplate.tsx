import React from "react";
import {
  Document,
  Page,
  Text,
  View,
  Image,
  Link,
  StyleSheet,
} from "@react-pdf/renderer";
import type { CoverLetterData, CoverLetterTemplateId, CVTheme, PersonalInfo } from "@/types/cv";
import { resolvePdfFontFamily } from "@/utils/pdf-fonts";
import { normalizeSpaces } from "@/utils/strip-html";
import { defaultLetterDate, displayUrl, fillNamePlaceholders, letterSender, linkHref } from "@/lib/letter-content";
import { HEADER_LINE_GAP, SHORT_RULE, letterLayout, type LetterLayout } from "@/lib/letter-layout";

/**
 * PDF styles built from the shared letter layout (src/lib/letter-layout.ts),
 * the same numbers the editable page uses: what you edit is what you export.
 * Font, text colour, page background and accent follow the CV theme.
 */
function makeStyles(L: LetterLayout, fontFamily: string) {
  const { header: H, colors: C, margin: M, gaps: G } = L;
  const onBand = H.band;
  return StyleSheet.create({
    page: {
      paddingTop: M.top,
      paddingBottom: M.bottom,
      paddingHorizontal: M.x,
      fontFamily,
      fontSize: L.fontSize,
      lineHeight: L.lineHeight,
      color: C.text,
      backgroundColor: C.page,
    },
    header: onBand
      ? {
          // Bande pleine largeur : on « sort » des marges de la page 1 seulement
          // (les pages suivantes gardent leur marge haute).
          marginTop: -M.top,
          marginHorizontal: -M.x,
          paddingTop: H.bandPadding.top,
          paddingBottom: H.bandPadding.bottom,
          paddingHorizontal: M.x,
          backgroundColor: C.accent,
          marginBottom: H.gapAfter,
        }
      : {
          alignItems: H.align === "center" ? "center" : "flex-start",
          marginBottom: H.gapAfter,
        },
    name: {
      fontSize: H.nameSize,
      fontWeight: "bold",
      lineHeight: 1.2,
      letterSpacing: H.nameLetterSpacing,
      textTransform: H.nameUppercase ? "uppercase" : "none",
      color: onBand ? "#ffffff" : C.accent,
      textAlign: H.align,
    },
    role: {
      fontSize: H.roleSize,
      lineHeight: 1.3,
      marginTop: HEADER_LINE_GAP,
      color: onBand ? "#ffffff" : C.text,
      textAlign: H.align,
    },
    contact: {
      fontSize: H.contactSize,
      lineHeight: 1.35,
      marginTop: HEADER_LINE_GAP,
      color: onBand ? "#ffffff" : C.muted,
      textAlign: H.align,
    },
    link: { color: onBand ? "#ffffff" : C.muted, textDecoration: "none" },
    rule: H.rule === "short"
      ? { width: SHORT_RULE, borderBottomWidth: H.ruleWidth, borderBottomColor: C.accent, marginTop: 12 }
      : { alignSelf: "stretch", borderBottomWidth: H.ruleWidth, borderBottomColor: C.accent, marginTop: 10 },

    recipientRow: {
      flexDirection: L.recipientRow ? "row" : "column",
      justifyContent: "space-between",
      marginBottom: G.afterRecipient,
    },
    recipient: { flex: L.recipientRow ? 1 : undefined },
    recipientStrong: { fontWeight: "bold" },
    date: {
      marginTop: L.recipientRow ? 0 : 10,
      textAlign: L.recipientRow ? "right" : "left",
      color: C.muted,
    },

    subject: {
      fontWeight: "bold",
      color: C.accent,
      marginBottom: G.afterSubject,
      ...(L.subjectRules ? { paddingVertical: 7, borderTopWidth: 0.75, borderBottomWidth: 0.75, borderColor: C.accent } : {}),
    },
    salutation: { marginBottom: G.afterSalutation },
    paragraph: { marginBottom: G.paragraph, textAlign: "justify" },

    signOffBlock: { marginTop: G.beforeSignOff },
    signOff: { marginBottom: 24 },
    signOffWithImage: { marginBottom: 4 },
    signatureImage: { width: L.signature.width, maxHeight: L.signature.maxHeight, objectFit: "contain", marginBottom: 4 },
    signatureName: { fontWeight: "bold" },
  });
}

/** Translated strings (react-pdf templates cannot call hooks, so the preview
 *  resolves them and passes them in). */
export interface CoverLetterLabels {
  /** "Objet :" / "Subject:" */
  subjectPrefix: string;
  /** PDF document title prefix: "Lettre de motivation" / "Cover letter" */
  documentTitle: string;
  /** UI locale ("fr", "en") — formats the default date and tags the PDF language. */
  locale?: string;
}

interface CoverLetterTemplateProps {
  data: CoverLetterData;
  personalInfo: PersonalInfo;
  labels: CoverLetterLabels;
  /** Theme of the current CV, so the letter matches it. */
  theme?: CVTheme;
}

// Helpers partagés avec les exports DOCX / texte (src/lib/letter-content.ts).
export { defaultLetterDate, displayUrl } from "@/lib/letter-content";

/** Only embed data URLs that react-pdf can decode (PNG / JPEG). */
const isEmbeddableImage = (src?: string): src is string =>
  !!src && /^data:image\/(png|jpe?g);base64,/i.test(src);

/** Copie de la lettre dont chaque texte est sans espace insécable. */
function normalizeLetter(d: CoverLetterData): CoverLetterData {
  const n = (s: string | undefined) => (s ? normalizeSpaces(s) : s ?? "");
  return {
    ...d,
    recipientName: n(d.recipientName),
    recipientCompany: n(d.recipientCompany),
    recipientAddress: n(d.recipientAddress),
    date: n(d.date),
    subject: n(d.subject),
    salutation: n(d.salutation),
    paragraphs: (d.paragraphs ?? []).map((p) => n(p)),
    signOff: n(d.signOff),
  };
}

const CoverLetterTemplate: React.FC<CoverLetterTemplateProps> = ({ data: rawData, personalInfo, labels, theme }) => {
  // Les champs de la lettre vont au <Text> brut de react-pdf : on retire
  // l’espace insécable (U+00A0), qui fait planter le rendu PDF.
  const data = normalizeLetter(rawData);
  const variant: CoverLetterTemplateId = data.template ?? "classic";
  const L = letterLayout(variant, theme);
  const styles = makeStyles(L, resolvePdfFontFamily(variant === "folio" ? "serif" : theme?.fontFamily));
  // Mêmes lignes d'en-tête que le canvas (HTML du CV retiré).
  const sender = letterSender(personalInfo);
  const letterDate = data.date?.trim() || defaultLetterDate(labels.locale);
  const signature = isEmbeddableImage(data.signature) ? data.signature : undefined;
  const paragraphs = data.paragraphs.filter((p) => p.trim());

  return (
    <Document
      title={sender.name ? `${labels.documentTitle} - ${sender.name}` : labels.documentTitle}
      author={sender.name}
      subject={data.subject || undefined}
      creator="Kompyle"
      producer="Kompyle"
      language={labels.locale}
    >
      <Page size="A4" style={styles.page}>
        {/* EXPÉDITEUR */}
        <View style={styles.header}>
          <Text style={styles.name}>{sender.name}</Text>
          {sender.role ? <Text style={styles.role}>{sender.role}</Text> : null}
          {sender.contact ? <Text style={styles.contact}>{sender.contact}</Text> : null}
          {sender.links.length > 0 && (
            <Text style={styles.contact}>
              {sender.links.map((url, i) => {
                const href = linkHref(url);
                return (
                  <React.Fragment key={url}>
                    {i > 0 && " • "}
                    {href ? <Link src={href} style={styles.link}>{displayUrl(url)}</Link> : displayUrl(url)}
                  </React.Fragment>
                );
              })}
            </Text>
          )}
          {L.header.rule !== "none" && <View style={styles.rule} />}
        </View>

        {/* DESTINATAIRE & DATE */}
        <View style={styles.recipientRow}>
          <View style={styles.recipient}>
            {data.recipientName ? <Text style={styles.recipientStrong}>{data.recipientName}</Text> : null}
            {data.recipientCompany ? <Text style={styles.recipientStrong}>{data.recipientCompany}</Text> : null}
            {data.recipientAddress ? <Text>{data.recipientAddress}</Text> : null}
          </View>
          <Text style={styles.date}>{letterDate}</Text>
        </View>

        {/* OBJET */}
        {data.subject ? <Text style={styles.subject}>{labels.subjectPrefix} {data.subject}</Text> : null}

        {data.salutation ? <Text style={styles.salutation}>{data.salutation}</Text> : null}

        {paragraphs.map((para, i) => (
          <Text key={i} style={styles.paragraph}>
            {fillNamePlaceholders(para, sender.name)}
          </Text>
        ))}

        {/* FORMULE + SIGNATURE (jamais coupées entre deux pages) */}
        <View style={styles.signOffBlock} wrap={false}>
          <Text style={signature ? styles.signOffWithImage : styles.signOff}>
            {fillNamePlaceholders(data.signOff, sender.name)}
          </Text>
          {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image has no alt */}
          {signature && <Image src={signature} style={styles.signatureImage} />}
          <Text style={styles.signatureName}>{sender.name}</Text>
        </View>
      </Page>
    </Document>
  );
};

export default CoverLetterTemplate;

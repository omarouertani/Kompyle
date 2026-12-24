"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import type { CVData } from "@/types/cv";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { addProof, isUnfinishedProof } from "@/lib/ats/proof";
import { cvDocText, cvLanguage } from "@/lib/cv-i18n";
import { stripHtml } from "@/utils/strip-html";

/** A longer wording is a sentence of the posting: "Used {name} to …" would make no sense. */
const MAX_TOOL_WORDS = 4;

/** After "I have it": where, and one sentence the user completes. Nothing is written for them. */
export function ATSProofForm({ name, cv, onAdd, onCancel }: { name: string; cv: CVData; onAdd: (cv: CVData) => void; onCancel: () => void }) {
  const t = useTranslations("ATS");
  const id = useId();
  const [index, setIndex] = useState(0);
  const [sentence, setSentence] = useState(() => (name.split(/\s+/).length > MAX_TOOL_WORDS ? "" : cvDocText(cvLanguage(cv)).proof_sentence.replace("{name}", name)));
  if (!cv.experiences.length) return <p className="px-3 pb-2.5 text-xs text-muted-foreground">{t("proof_form_no_experience")}</p>;
  const jobs = cv.experiences.map((e, i) => [e.title, e.org, e.date].map((v) => stripHtml(v ?? "")).filter(Boolean).join(" · ") || String(i + 1));
  const unfinished = isUnfinishedProof(sentence);
  return (
    <form
      className="flex w-full flex-col gap-2 border-t border-border/60 bg-muted/30 px-3 py-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!unfinished) onAdd(addProof(cv, index, sentence));
      }}
    >
      <label htmlFor={`${id}-where`} className="text-xs font-medium text-foreground">{t("proof_form_where")}</label>
      <Select value={String(index)} onValueChange={(v) => setIndex(Number(v))}>
        <SelectTrigger id={`${id}-where`} className="h-8 w-full text-xs"><SelectValue>{(v) => jobs[Number(v)]}</SelectValue></SelectTrigger>
        <SelectContent>
          {cv.experiences.map((e, i) => (
            <SelectItem key={e.id ?? i} value={String(i)}>{jobs[i]}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      <label htmlFor={`${id}-what`} className="text-xs font-medium text-foreground">{t("proof_form_what")}</label>
      <Textarea id={`${id}-what`} value={sentence} onChange={(e) => setSentence(e.target.value)} rows={2} maxLength={400} aria-describedby={`${id}-hint`} className="text-sm" />
      <p id={`${id}-hint`} className="text-xs leading-relaxed text-muted-foreground text-pretty">{t(unfinished ? "proof_form_unfinished" : "proof_form_hint")}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" className="h-7 px-2.5 text-xs" disabled={unfinished}>{t("proof_form_add")}</Button>
        <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={onCancel}>{t("proof_form_later")}</Button>
      </div>
    </form>
  );
}

"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Check, Copy, FilePenLine } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

type Draft = { subject: string; answer: string };

export function EmailDraft({ subject, answer, onSave, onCopy, disabled }: Draft & {
  onSave: (draft: Draft) => void;
  onCopy: (text: string) => void;
  disabled: boolean;
}) {
  const t = useTranslations("Coach");
  const [draft, setDraft] = useState<Draft | null>(null);
  return <div className="space-y-3 rounded-xl border border-divider bg-elevated p-3">
    {draft ? <>
      <label className="block space-y-1 text-xs font-medium">
        <span>{t("subject")}</span>
        <Input value={draft.subject} maxLength={300} onChange={e => setDraft({ ...draft, subject: e.target.value })} />
      </label>
      <label className="block space-y-1 text-xs font-medium">
        <span>{t("body")}</span>
        <Textarea value={draft.answer} maxLength={10000} className="min-h-40 text-sm font-normal" dir="auto"
          onChange={e => setDraft({ ...draft, answer: e.target.value })} />
      </label>
      <div className="flex flex-wrap gap-1">
        <Button size="xs" disabled={disabled || !draft.answer.trim() || !draft.subject.trim()}
          onClick={() => { onSave({ answer: draft.answer.trim(), subject: draft.subject.trim() }); setDraft(null); }}>
          <Check />{t("save_email")}
        </Button>
        <Button size="xs" variant="ghost" onClick={() => setDraft(null)}>{t("cancel")}</Button>
      </div>
    </> : <>
      <div className="flex items-start gap-1 border-b border-divider pb-2">
        <strong className="flex-1" dir="auto">{subject}</strong>
        <IconButton label={t("copy_subject")} onClick={() => onCopy(subject)}><Copy /></IconButton>
      </div>
      <div dir="auto" className="whitespace-pre-wrap">{answer}</div>
      <div className="flex flex-wrap gap-1">
        <Button size="xs" disabled={disabled} variant="outline" onClick={() => setDraft({ subject, answer })}><FilePenLine />{t("edit_email")}</Button>
        <Button size="xs" variant="ghost" onClick={() => onCopy(subject + "\n\n" + answer)}><Copy />{t("copy_all")}</Button>
      </div>
    </>}
  </div>;
}

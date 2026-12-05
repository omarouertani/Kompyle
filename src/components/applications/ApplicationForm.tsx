"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CalendarDatePicker, type PickerContainer } from "@/components/ui/calendar-date-picker";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { APPLICATION_STAGES, applicationFormSchema, type ApplicationForm as FormData } from "@/lib/applications";

const timeChoices = (count: number) => Array.from({ length: count }, (_, index) => String(index).padStart(2, "0"));
const HOURS = timeChoices(24);
const MINUTES = timeChoices(60);

export function ApplicationForm({ initial, mode, busy, onSubmit, onCancel, pickerContainer }: {
  initial: FormData;
  mode: "create" | "edit" | "tracking";
  busy: boolean;
  onSubmit: (form: FormData) => void;
  onCancel: () => void;
  pickerContainer?: PickerContainer;
}) {
  const t = useTranslations("Applications");
  const prefix = useId();
  const [data, setData] = useState(initial);
  const [invalid, setInvalid] = useState(false);
  const change = <K extends keyof FormData>(key: K, value: FormData[K]) => {
    setData((old) => ({ ...old, [key]: value }));
    setInvalid(false);
  };
  const field = (key: "title" | "company" | "url" | "contact", type = "text", required = false, maxLength?: number) => (
    <Field>
      <FieldLabel htmlFor={prefix + key}>{t(key)}</FieldLabel>
      <Input id={prefix + key} type={type} required={required} maxLength={maxLength}
        value={data[key]} onChange={(event) => change(key, event.target.value)} />
    </Field>
  );
  const [interviewDay, interviewTime = "09:00"] = data.interview.split("T");
  const [hour, minute] = interviewTime.slice(0, 5).split(":");
  const timeField = (key: "interview_hour" | "interview_minute", values: string[], value: string, onChange: (part: string) => void) => (
    <Field>
      <FieldLabel htmlFor={prefix + key}>{t(key)}</FieldLabel>
      <Select value={value} disabled={busy || !interviewDay} onValueChange={(part) => { if (part !== null) onChange(part); }}>
        <SelectTrigger id={prefix + key} className="w-full tabular-nums"><SelectValue>{value}</SelectValue></SelectTrigger>
        <SelectContent container={pickerContainer}>
          <SelectGroup>{values.map((part) => <SelectItem key={part} value={part}>{part}</SelectItem>)}</SelectGroup>
        </SelectContent>
      </Select>
    </Field>
  );

  return (
    <form className="flex flex-col gap-4" onSubmit={(event) => {
      event.preventDefault();
      const result = applicationFormSchema.safeParse(data);
      if (result.success) onSubmit(result.data);
      else setInvalid(true);
    }}>
      <fieldset disabled={busy} className="flex min-w-0 flex-col gap-4">
        {mode !== "tracking" && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              {field("title", "text", true, 180)}
              {field("company", "text", true, 180)}
            </div>
            {field("url", "url", false, 2048)}
            <Field>
              <FieldLabel htmlFor={prefix + "posting"}>{t("posting")}</FieldLabel>
              <Textarea id={prefix + "posting"} required maxLength={60_000} rows={5} value={data.posting}
                onChange={(event) => change("posting", event.target.value)} />
            </Field>
          </>
        )}
        {mode === "tracking" && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor={prefix + "stage"}>{t("stage")}</FieldLabel>
                <Select value={data.stage} disabled={busy} onValueChange={(stage) => { if (stage) change("stage", stage); }}>
                  <SelectTrigger id={prefix + "stage"} className="w-full"><SelectValue>{t(`stage_${data.stage}`)}</SelectValue></SelectTrigger>
                  <SelectContent container={pickerContainer}>
                    <SelectGroup>
                      {APPLICATION_STAGES.map((stage) => <SelectItem key={stage} value={stage}>{t(`stage_${stage}`)}</SelectItem>)}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
              {field("contact", "text", false, 300)}
              <Field>
                <FieldLabel htmlFor={prefix + "followUp"}>{t("followUp")}</FieldLabel>
                <CalendarDatePicker id={prefix + "followUp"} value={data.followUp} disabled={busy} container={pickerContainer}
                  onChange={(day) => change("followUp", day)} />
              </Field>
              <div className="flex min-w-0 flex-col gap-2">
                <Field>
                  <FieldLabel htmlFor={prefix + "interview"}>{t("interview")}</FieldLabel>
                  <CalendarDatePicker id={prefix + "interview"} value={interviewDay} disabled={busy} container={pickerContainer}
                    onChange={(day) => change("interview", day ? `${day}T${interviewTime}` : "")} />
                </Field>
                {interviewDay && (
                  <div className="grid grid-cols-2 gap-2">
                    {timeField("interview_hour", HOURS, hour, (part) => change("interview", `${interviewDay}T${part}:${minute}`))}
                    {timeField("interview_minute", MINUTES, minute, (part) => change("interview", `${interviewDay}T${hour}:${part}`))}
                  </div>
                )}
              </div>
            </div>
            <Field>
              <FieldLabel htmlFor={prefix + "notes"}>{t("notes")}</FieldLabel>
              <Textarea id={prefix + "notes"} maxLength={12_000} rows={3} value={data.notes}
                onChange={(event) => change("notes", event.target.value)} />
            </Field>
          </>
        )}
      </fieldset>
      {invalid && <p role="alert" className="text-sm text-destructive">{t("invalid_fields")}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onCancel}>{t("cancel")}</Button>
        <Button type="submit" size="sm" disabled={busy}>{busy ? t("saving") : t(mode === "create" ? "save_application" : "save")}</Button>
      </div>
    </form>
  );
}

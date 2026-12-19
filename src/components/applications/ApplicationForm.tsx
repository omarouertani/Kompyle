"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { CalendarDays, ChevronDown, Link2 } from "@/components/icons";
import { ApplicationFormDialog } from "./ApplicationFormDialog";
import { badgeVariants } from "@/components/ui/badge";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CalendarDatePicker } from "@/components/ui/calendar-date-picker";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { APPLICATION_STAGES, postingFields, applicationFormSchema, type ApplicationForm as FormData } from "@/lib/applications";

const timeChoices = (count: number) => Array.from({ length: count }, (_, index) => String(index).padStart(2, "0"));
const HOURS = timeChoices(24);
const MINUTES = timeChoices(60);

function TrackingSection({ collapsible, initial, stage, children }: {
  collapsible: boolean;
  initial: FormData;
  stage: FormData["stage"];
  children: ReactNode;
}) {
  const t = useTranslations("Applications");
  if (!collapsible) return children;
  const preset = initial.stage !== "preparing" || !!(initial.followUp || initial.interview || initial.contact || initial.notes);
  return (
    <details open={preset} className="group/tracking border-t border-border-subtle pt-2"
      onToggle={({ currentTarget }) => {
        // Reveal the fields after expansion, without scrolling on a prefilled draft.
        if (currentTarget.open && currentTarget.querySelector("summary:focus")) {
          currentTarget.scrollIntoView({ block: "start" });
        }
      }}>
      <summary className="-mx-2 flex cursor-pointer list-none items-center gap-2 rounded-lg px-2 py-2 text-sm font-medium hover:bg-surface-hover [&::-webkit-details-marker]:hidden">
        <CalendarDays size={16} className="shrink-0 text-muted-foreground" />
        <span className="flex-1">{t("tracking")}</span>
        <span className={badgeVariants({ variant: "secondary" })}>{t(`stage_${stage}`)}</span>
        <ChevronDown size={14} className="shrink-0 text-muted-foreground group-open/tracking:rotate-180" />
      </summary>
      <div className="flex flex-col gap-4 pt-3">{children}</div>
    </details>
  );
}

export function ApplicationForm({ initial, mode, busy, onSubmit, onCancel, error, description }: {
  initial: FormData;
  mode: "create" | "edit" | "tracking";
  busy: boolean;
  onSubmit: (form: FormData) => void;
  onCancel: () => void;
  error: string;
  description?: string;
}) {
  const t = useTranslations("Applications");
  const prefix = useId();
  const pickerContainer = useRef<HTMLDivElement>(null);
  const [data, setData] = useState(initial);
  const [invalid, setInvalid] = useState<string[]>([]);
  const errors = (key: string) => ({
    "aria-invalid": invalid.includes(key),
    "aria-describedby": invalid.includes(key) ? prefix + key + "-error" : undefined,
  });
  const change = <K extends keyof FormData>(key: K, value: FormData[K]) => {
    setData((old) => ({ ...old, [key]: value }));
    setInvalid((keys) => keys.filter((name) => name !== key));
  };
  const field = (key: "title" | "company" | "url" | "contact", type = "text", required = false, maxLength?: number) => (
    <Field data-invalid={invalid.includes(key) || undefined}>
      <FieldLabel className="gap-1" htmlFor={prefix + key}>{t(key)}{required && <span aria-hidden className="text-primary">*</span>}</FieldLabel>
      <div className="relative">
        {key === "url" && <Link2 size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground" />}
        <Input {...errors(key)} id={prefix + key} type={type} required={required} maxLength={maxLength}
          className={key === "url" ? "pl-9" : undefined}
          value={data[key]} onChange={(event) => change(key, event.target.value)} />
      </div>
      {invalid.includes(key) && <p id={prefix + key + "-error"} className="text-xs text-error">
        {t(key === "url" ? "invalid_url" : "required_field")}
      </p>}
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
    <ApplicationFormDialog ref={pickerContainer} busy={busy} error={error} onCancel={onCancel}
      title={t(mode === "create" ? "new" : mode === "tracking" ? "edit_tracking" : "edit")}
      description={description ?? t(mode === "create" ? "create_help" : mode === "tracking" ? "tracking_help" : "edit_help")}
      onSubmit={() => {
        const result = applicationFormSchema.safeParse(data);
        if (result.success) onSubmit(result.data);
        else {
          const keys = result.error.issues.map(issue => String(issue.path[0]));
          setInvalid(keys);
          const first = document.getElementById(prefix + keys[0]);
          const section = first?.closest("details");
          if (section) section.open = true;
          first?.focus();
        }
      }}>
      <fieldset disabled={busy} className="flex min-w-0 flex-col gap-3 sm:gap-4">
        {mode !== "tracking" && (
          <>
            <div className="grid gap-3 min-[32rem]:grid-cols-2 sm:gap-4">
              {field("title", "text", true, 180)}
              {field("company", "text", true, 180)}
            </div>
            {field("url", "url", false, 2048)}
            <Field>
              <FieldLabel htmlFor={prefix + "posting"}>{t("posting")}</FieldLabel>
              <Textarea id={prefix + "posting"} maxLength={60_000} rows={4} value={data.posting}
                className="max-sm:h-20"
                aria-describedby={prefix + "posting-help"}
                onChange={(event) => {
                  const posting = event.target.value;
                  const fields = postingFields(posting);
                  setData(old => ({ ...old, posting, title: old.title || fields.title, company: old.company || fields.company }));
                  setInvalid(keys => keys.filter(key => !(key === "title" && fields.title || key === "company" && fields.company)));
                }} />
              <p id={prefix + "posting-help"} className="text-xs text-muted-foreground">{t("posting_optional")}</p>
            </Field>
          </>
        )}
        {mode !== "edit" && (
          <TrackingSection collapsible={mode === "create"} initial={initial} stage={data.stage}>
            <div className="grid gap-4 min-[32rem]:grid-cols-2">
              <Field>
                <FieldLabel htmlFor={prefix + "stage"}>{t("stage")}</FieldLabel>
                <Select value={data.stage} disabled={busy} onValueChange={(stage) => { if (stage) change("stage", stage); }}>
                  <SelectTrigger id={prefix + "stage"} className="w-full rounded-lg data-[size=default]:h-9"><SelectValue>{t(`stage_${data.stage}`)}</SelectValue></SelectTrigger>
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
          </TrackingSection>
        )}
      </fieldset>
      {invalid.length > 0 && <p role="alert" className="text-sm text-destructive">{t("invalid_fields")}</p>}
    </ApplicationFormDialog>
  );
}

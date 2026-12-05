"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { v4 as uuidv4 } from "uuid";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { CalendarDatePicker, type PickerContainer } from "@/components/ui/calendar-date-picker";
import { localCalendarDate } from "@/lib/calendar-date";
import {
  applicationFileType, MAX_APPLICATION_FILE_BYTES, MAX_APPLICATION_FILES,
  type RecentApplicationExport,
} from "@/lib/applications";

export function SubmissionForm({ exports, busy, onSave, onCancel, pickerContainer }: {
  exports: RecentApplicationExport[];
  busy: boolean;
  onSave: (body: FormData) => void;
  onCancel: () => void;
  pickerContainer: PickerContainer;
}) {
  const t = useTranslations("Applications");
  const prefix = useId();
  const [id] = useState(() => uuidv4());
  const [sentOn, setSentOn] = useState(localCalendarDate);
  const [picked, setPicked] = useState<File[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const files = [...picked, ...exports.filter((entry) => selected.includes(entry.id)).map((entry) => entry.file)];
  const invalid = files.length > MAX_APPLICATION_FILES || files.some((f) =>
    f.name.length > 240 || !applicationFileType(f.name) || !f.size || f.size > MAX_APPLICATION_FILE_BYTES);

  return (
    <form className="flex flex-col gap-4" onSubmit={(event) => {
      event.preventDefault();
      if (!files.length || invalid) return;
      const body = new FormData();
      body.set("id", id);
      body.set("sentOn", sentOn);
      for (const file of files) body.append("files", file);
      onSave(body);
    }}>
      <fieldset className="flex min-w-0 flex-col gap-4" disabled={busy}>
        <Field>
          <FieldLabel htmlFor={prefix + "sent"}>{t("sent_on")}</FieldLabel>
          <CalendarDatePicker id={prefix + "sent"} value={sentOn} max={localCalendarDate()} disabled={busy}
            onChange={setSentOn} container={pickerContainer} />
        </Field>
        {!!exports.length && (
          <fieldset className="flex max-h-48 flex-col gap-2 overflow-y-auto rounded-md border border-divider p-3">
            <legend className="px-1 text-sm font-medium">{t("recent_exports")}</legend>
            {exports.map((entry) => (
              <label key={entry.id} className="flex min-w-0 cursor-pointer items-center gap-2 text-sm">
                <Checkbox checked={selected.includes(entry.id)} onCheckedChange={(checked) =>
                  setSelected((old) => checked ? [...old, entry.id] : old.filter((id) => id !== entry.id))} />
                <span className="min-w-0 truncate" title={entry.file.name}>{entry.file.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{t(entry.kind)}</span>
              </label>
            ))}
          </fieldset>
        )}
        <Field>
          <FieldLabel htmlFor={prefix + "files"}>{t("select_files")}</FieldLabel>
          <Input id={prefix + "files"} type="file" multiple accept=".pdf,.docx,.txt"
            onChange={(event) => setPicked(Array.from(event.target.files ?? []))} />
          <p className="text-xs text-muted-foreground">{t("files_help")}</p>
        </Field>
      </fieldset>
      {invalid && <p role="alert" className="text-sm text-destructive">{t("invalid_files")}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onCancel}>{t("cancel")}</Button>
        <Button type="submit" size="sm" disabled={busy || !files.length || invalid}>{busy ? t("saving") : t("confirm_send")}</Button>
      </div>
    </form>
  );
}

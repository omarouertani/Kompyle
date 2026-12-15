"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { withProfilePhoto } from "@/lib/cv-layout";
import type { CVData } from "@/types/cv";
import { PhotoCropDialog } from "../PhotoCropDialog";
import { EditableText } from "../cv-canvas-primitives";

interface Props {
  id: string;
  data: CVData;
  onChange: (data: CVData) => void;
}

export function SelectionFields({ id, data, onChange }: Props) {
  const home = useTranslations("Home");
  const fields = useTranslations("CanvasFields");
  const t = useTranslations("Canvas");
  const [file, setFile] = useState<File | null>(null);
  if (id === "photo") return (
    <div className="flex flex-col gap-2">
      <label className="text-xs font-medium">{home("crop")}
        <input type="file" accept="image/jpeg,image/png,image/webp" className="mt-2 block w-full text-xs"
          onChange={event => {
            setFile(event.target.files?.[0] ?? null);
            event.target.value = "";
          }} />
      </label>
      {file && <PhotoCropDialog file={file} onCancel={() => setFile(null)}
        onConfirm={url => { onChange(withProfilePhoto(data, url)); setFile(null); }}
        onError={() => { setFile(null); toast.error(t("insert_image_error")); }} />}
    </div>
  );
  const match = /^experience_(\d+)/.exec(id);
  if (!match) return null;
  const index = Number(match[1]);
  const entry = data.experiences[index];
  if (!entry) return null;
  return (
    <div className="flex flex-col gap-2 text-sm">
      {([["title", fields("position")], ["org", fields("company")], ["date", home("period")]] as const).map(([key,label]) =>
        <div key={key}>
          <p className="mb-1 text-xs text-muted-foreground">{label}</p>
          <div className="rounded-md border border-divider px-2 py-1.5 focus-within:border-focus">
            <EditableText value={entry[key]} placeholder={label} onChange={value => {
              const experiences = data.experiences.map((item, i) => i === index ? { ...item, [key]: value } : item);
              onChange({ ...data, experiences });
            }} />
          </div>
        </div>
      )}
    </div>
  );
}

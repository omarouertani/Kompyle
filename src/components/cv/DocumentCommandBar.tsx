"use client";

import type { ReactNode } from "react";
import { Eye, PenLine } from "@/components/icons";
import { SegmentedControl } from "@/components/ui/segmented-control";

export function DocumentCommandBar({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="@container shrink-0 border-b border-divider bg-chrome">
      <div role="group" aria-label={label} className="flex h-11 min-w-0 items-center gap-2 overflow-hidden px-3">
        {children}
      </div>
    </div>
  );
}

export function DocumentModeControl<T extends string>({ value, onChange, label, editor, preview }: {
  value: T;
  onChange: (value: T) => void;
  label: string;
  editor: { value: T; label: string };
  preview: { value: T; label: string };
}) {
  return (
    <SegmentedControl value={value} onChange={onChange} aria-label={label} options={[
      { value: editor.value, label: <span className="@max-3xl:sr-only">{editor.label}</span>, icon: <PenLine size={14} />, title: editor.label },
      { value: preview.value, label: <span className="@max-3xl:sr-only">{preview.label}</span>, icon: <Eye size={14} />, title: preview.label },
    ]} />
  );
}

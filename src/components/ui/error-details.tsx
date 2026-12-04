"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ChevronRight, Copy } from "@/components/icons";
import { copyText } from "@/lib/clipboard";
import { cn } from "@/lib/utils";

/**
 * Optional technical details of a failure, behind a disclosure. Lines come
 * from `useErrorText` (codes, HTTP status, provider/model/reason): already
 * sanitized at the API boundary — no key, payload, CV, letter or posting.
 */
export function ErrorDetails({ lines, className }: { lines: string[]; className?: string }) {
  const t = useTranslations("Errors");
  if (lines.length === 0) return null;
  const text = lines.join("\n");
  return (
    <details className={cn("group text-[11px] text-muted-foreground", className)}>
      <summary className="flex cursor-pointer list-none items-center gap-1 rounded outline-none select-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <ChevronRight size={12} className="transition-transform group-open:rotate-90" aria-hidden />
        {t("details")}
      </summary>
      <div className="mt-1 flex items-start gap-2">
        <pre className="min-w-0 flex-1 overflow-auto rounded-md bg-muted/50 px-2 py-1.5 font-mono whitespace-pre-wrap">{text}</pre>
        <button
          type="button"
          className="flex shrink-0 items-center gap-1 rounded px-1.5 py-1 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring outline-none"
          onClick={async () => {
            if (await copyText(text)) toast.success(t("details_copied"));
            else toast.error(t("clipboard_failed"));
          }}
        >
          <Copy size={12} aria-hidden />
          {t("copy_details")}
        </button>
      </div>
    </details>
  );
}

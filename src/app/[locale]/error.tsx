"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { AlertTriangle, RotateCcw } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { ErrorDetails } from "@/components/ui/error-details";

/**
 * Unexpected exception while rendering the workspace. Says what is safe (saved
 * CVs) and what may be lost (the last few seconds of edits), and offers a
 * retry of the view and a full reload. Only the error's name and digest reach
 * the details: never its message, which may quote CV content.
 */
export default function WorkspaceError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations("Errors");

  useEffect(() => {
    console.error("[workspace] render error:", error.name, error.digest ?? "");
  }, [error]);

  const details = [`error: ${error.name}`, ...(error.digest ? [`digest: ${error.digest}`] : [])];

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background p-6">
      <div role="alert" className="flex w-full max-w-md flex-col items-center gap-4 text-center">
        <AlertTriangle size={22} strokeWidth={1.75} className="text-destructive" />
        <div className="flex flex-col gap-1.5">
          <h1 className="text-base font-semibold text-foreground">{t("crash_title")}</h1>
          <p className="text-sm leading-relaxed text-muted-foreground text-pretty">{t("crash_hint")}</p>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <Button onClick={reset} autoFocus>
            <RotateCcw />
            {t("crash_retry")}
          </Button>
          <Button variant="outline" onClick={() => window.location.reload()}>
            {t("crash_reload")}
          </Button>
        </div>
        <ErrorDetails lines={details} className="w-full text-left" />
      </div>
    </main>
  );
}

"use client";

import type { ReactNode, RefObject } from "react";
import { useTranslations } from "next-intl";
import { X } from "@/components/icons";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";

interface Props {
  ref: RefObject<HTMLDivElement | null>;
  title: string;
  description: string;
  children: ReactNode;
  error: string;
  busy: boolean;
  submitDisabled?: boolean;
  onSubmit: () => void;
  onCancel: () => void;
}

/** Keep picker portals in the focus trap, outside the scrolling fields. */
export function ApplicationFormDialog({
  ref, title, description, children, error, busy, submitDisabled, onSubmit, onCancel,
}: Props) {
  const t = useTranslations("Applications");
  return (
    <AlertDialogContent ref={ref} className="max-w-[38rem] grid-rows-[minmax(0,1fr)] gap-0 overflow-visible p-0">
      <form noValidate className="grid min-h-0 grid-cols-1 grid-rows-[minmax(0,1fr)_auto] overflow-hidden rounded-[inherit]" onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}>
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain scroll-py-4 p-4 sm:gap-5 sm:px-6 sm:pt-5 max-sm:**:data-[slot=field]:gap-1">
          <AlertDialogHeader className="relative gap-1 pr-8">
            <AlertDialogTitle className="text-lg">{title}</AlertDialogTitle>
            <AlertDialogDescription>{description}</AlertDialogDescription>
            <IconButton label={t("close")} size="sm" className="absolute -top-1 -right-1"
              disabled={busy} onClick={onCancel}><X /></IconButton>
          </AlertDialogHeader>
          {children}
          {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        </div>
        <AlertDialogFooter className="static border-t border-border-subtle bg-background px-4 py-3 sm:px-6">
          <Button size="sm" variant="ghost" disabled={busy} onClick={onCancel}>{t("cancel")}</Button>
          <Button type="submit" size="sm" disabled={busy || submitDisabled} className="h-auto min-h-8 px-4 py-1">
            {busy ? t("saving") : t("save")}
          </Button>
        </AlertDialogFooter>
      </form>
    </AlertDialogContent>
  );
}

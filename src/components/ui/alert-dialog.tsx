"use client";

import * as React from "react";
import { Dialog } from "@base-ui/react/dialog";
import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";

const AlertDialog = Dialog.Root;
const AlertDialogTrigger = Dialog.Trigger;
const AlertDialogPortal = Dialog.Portal;
const AlertDialogOverlay = Dialog.Backdrop;

type ContentProps = Omit<React.ComponentProps<typeof Dialog.Popup>, "className"> & { className?: string };

function AlertDialogContent({ className, ...props }: ContentProps) {
  const popupId = React.useId();
  return (
    <Dialog.Portal>
      <Dialog.Backdrop data-slot="dialog-backdrop" className="motion-fade fixed inset-0 z-[100] bg-overlay" />
      <Dialog.Popup
        data-focus-scope={popupId}
        data-slot="alert-dialog-content"
        initialFocus={() => {
          const popup = document.querySelector(`[data-focus-scope="${popupId}"]`);
          return popup?.querySelector<HTMLElement>(
            'input:not([type=hidden], [disabled], [tabindex="-1"]), textarea:enabled, select:enabled'
          ) ?? popup?.querySelector<HTMLElement>('[data-dialog-cancel]') ?? true;
        }}
        finalFocus
        className={cn(
          "motion-fade fixed top-1/2 left-1/2 z-[100] grid max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 grid-cols-1 gap-4 overflow-y-auto overscroll-contain rounded-2xl border border-divider bg-elevated p-5 text-card-foreground shadow-xl outline-none",
          className
        )}
        {...props}
      />
    </Dialog.Portal>
  );
}

function AlertDialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="alert-dialog-header" className={cn("flex flex-col gap-1.5", className)} {...props} />;
}

function AlertDialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-dialog-footer"
      className={cn("sticky bottom-0 flex flex-wrap justify-end gap-2 bg-elevated py-1 *:h-auto *:min-h-8 *:max-w-full *:whitespace-normal *:py-1", className)}
      {...props}
    />
  );
}

function AlertDialogTitle({ className, ...props }: Omit<React.ComponentProps<typeof Dialog.Title>, "className"> & { className?: string }) {
  return (
    <Dialog.Title
      data-slot="alert-dialog-title"
      className={cn("text-base leading-snug font-semibold tracking-tight text-foreground wrap-anywhere", className)}
      {...props}
    />
  );
}

function AlertDialogDescription({ className, ...props }: Omit<React.ComponentProps<typeof Dialog.Description>, "className"> & { className?: string }) {
  return (
    <Dialog.Description
      data-slot="alert-dialog-description"
      className={cn("text-[13px] leading-5 text-muted-foreground wrap-anywhere", className)}
      {...props}
    />
  );
}

function AlertDialogAction({ className, ...props }: Omit<React.ComponentProps<typeof Dialog.Close>, "className"> & { className?: string }) {
  return <Dialog.Close className={cn(buttonVariants(), "h-8 px-3 text-xs", className)} {...props} />;
}

function AlertDialogCancel({ className, ...props }: Omit<React.ComponentProps<typeof Dialog.Close>, "className"> & { className?: string }) {
  return (
    <Dialog.Close data-dialog-cancel=""
      className={cn(buttonVariants({ variant: "outline" }), "h-8 px-3 text-xs", className)}
      {...props}
    />
  );
}

export {
  AlertDialog,
  AlertDialogPortal,
  AlertDialogOverlay,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogAction,
  AlertDialogCancel,
};

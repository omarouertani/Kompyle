"use client";

import React from "react";
import { cn } from "@/lib/utils";
import { IconButton } from "@/components/ui/icon-button";

export type MessageRole = "user" | "assistant";

/** One turn of the conversation (shadcn "Message" pattern: bubble for the user, plain text for the assistant). */
export function Message({ from, className, children }: { from: MessageRole; className?: string; children: React.ReactNode }) {
  return (
    <div data-from={from} className={cn("flex w-full", from === "user" ? "justify-end" : "justify-start", className)}>
      <div className={cn("flex min-w-0 flex-col gap-1", from === "user" ? "max-w-[88%] items-end" : "w-full items-start")}>
        {children}
      </div>
    </div>
  );
}

/** Message body: a muted bubble for the user, unframed text for the assistant. */
export function MessageContent({
  from,
  tone = "default",
  className,
  children,
}: {
  from: MessageRole;
  tone?: "default" | "error";
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "text-[13px] leading-relaxed break-words text-foreground",
        from === "user" ? "rounded-2xl rounded-br-md bg-muted px-3 py-2" : "w-full",
        tone === "error" && "text-destructive",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Icon actions under a message — always visible, never only on hover. */
export function MessageFooter({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("-ml-1 flex flex-wrap items-center gap-0.5", className)}>{children}</div>;
}

/** Kept for existing callers: same as MessageFooter. */
export const MessageActions = MessageFooter;

/** Icon-only action with a tooltip. */
export function MessageAction({
  icon,
  label,
  ...props
}: Omit<React.ComponentProps<typeof IconButton>, "children" | "label"> & { icon: React.ReactNode; label: string }) {
  return (
    <IconButton label={label} {...props}>
      {icon}
    </IconButton>
  );
}

/** Labelled secondary action (e.g. a cross-document shortcut that must say what it does). */
export function MessageChip({
  icon,
  children,
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { icon?: React.ReactNode }) {
  return (
    <button
      type="button"
      className={cn(
        "ml-1 flex h-6 items-center gap-1 rounded-full border border-border px-2 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-3",
        className,
      )}
      {...props}
    >
      {icon}
      {children}
    </button>
  );
}

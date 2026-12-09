"use client";

import * as React from "react";
import { AlertTriangle, Check, X } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * State of an operation, as the app actually knows it. No timer, no invented
 * stage or percentage: an AI request is opaque until it answers.
 *  - running   : request sent, no answer yet;
 *  - success   : the result was received and applied;
 *  - error     : it failed (message next to the action that can retry it);
 *  - cancelled : the app stopped waiting. The provider may still finish the
 *                request on its side; its answer is then ignored.
 */
export type OperationPhase = "running" | "success" | "error" | "cancelled";

export interface OperationState {
  phase: OperationPhase;
  /** Short text shown next to the affected view or action. */
  label: string;
  /** Optional second line (error details, what happens next). */
  detail?: string;
}

interface OperationStatusProps {
  /** null = nothing to show (the live region stays mounted so the next state is announced). */
  state: OperationState | null;
  onCancel?: () => void;
  cancelLabel?: string;
  onRetry?: () => void;
  retryLabel?: string;
  onDismiss?: () => void;
  dismissLabel?: string;
  /** Extra actions for this state (e.g. a decision after a conflict). */
  actions?: React.ReactNode;
  className?: string;
}

/**
 * The app's single, local loading treatment: one small indicator (static with
 * prefers-reduced-motion), concise text, and the action that fits the state.
 * It is the operation's only live region: one announcement per state change.
 */
export function OperationStatus({
  state,
  onCancel,
  cancelLabel,
  onRetry,
  retryLabel,
  onDismiss,
  dismissLabel,
  actions,
  className,
}: OperationStatusProps) {
  return (
    <div className={cn("flex min-w-0 items-center gap-2", className)}>
      {/* Live region: the text only (the buttons are not read on each change). */}
      <span role="status" aria-live="polite" aria-atomic="true" className="flex min-w-0 items-center gap-2">
      {state && (
        <>
          <span
            className={cn(
              "flex size-4 shrink-0 items-center justify-center",
              state.phase === "running" && "text-primary",
              state.phase === "success" && "text-primary",
              state.phase === "error" && "text-destructive",
              state.phase === "cancelled" && "text-muted-foreground",
            )}
            aria-hidden
          >
            {state.phase === "running" && <span className="op-indicator" />}
            {state.phase === "success" && <Check size={14} />}
            {state.phase === "error" && <AlertTriangle size={14} />}
            {state.phase === "cancelled" && <X size={14} />}
          </span>
          <span className="flex min-w-0 flex-col leading-tight">
            <span
              className={cn(
                // Une erreur dit quoi faire : elle passe à la ligne au lieu d'être coupée.
                state.phase === "error" ? "break-words text-xs font-medium" : "truncate text-xs font-medium",
                state.phase === "error" ? "text-destructive" : state.phase === "cancelled" ? "text-muted-foreground" : "text-foreground",
              )}
              title={state.label}
            >
              {state.label}
            </span>
            {state.detail && (
              <span className="truncate text-[11px] text-muted-foreground" title={state.detail}>
                {state.detail}
              </span>
            )}
          </span>
        </>
      )}
      </span>
      {state && (
        <>
          {state.phase === "running" && onCancel && cancelLabel && (
            <Button variant="ghost" size="sm" className="h-7 shrink-0 px-2 text-xs" onClick={onCancel}>
              {cancelLabel}
            </Button>
          )}
          {state.phase === "error" && onRetry && retryLabel && (
            <Button variant="outline" size="sm" className="h-7 shrink-0 px-2.5 text-xs" onClick={onRetry}>
              {retryLabel}
            </Button>
          )}
          {actions}
          {state.phase !== "running" && onDismiss && dismissLabel && (
            <Button variant="ghost" size="icon" className="size-7 shrink-0 text-muted-foreground" onClick={onDismiss} aria-label={dismissLabel} title={dismissLabel}>
              <X size={13} />
            </Button>
          )}
        </>
      )}
    </div>
  );
}

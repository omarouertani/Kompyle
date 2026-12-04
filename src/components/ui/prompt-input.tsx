"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";
import type { VariantProps } from "class-variance-authority";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/**
 * PromptInput — champ de saisie type "chatbot" réutilisable.
 *
 * Bordure aux couleurs du thème (primary / orange), zone de texte qui grandit
 * automatiquement jusqu'à une hauteur max, et une barre d'actions où l'on place
 * des boutons icône-seule (libellé en infobulle).
 *
 * Volontairement SANS pièces jointes / micro / upload : on suit la logique de
 * l'app (juste du texte). Composé de primitives génériques pour être réutilisé
 * ailleurs (ex: formulaire ATS) sans logique métier embarquée.
 */

export function PromptInput({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="prompt-input"
      className={cn(
        "flex flex-col overflow-hidden rounded-xl border border-border bg-card shadow-xs transition-colors",
        "focus-within:border-ring/60 focus-within:ring-2 focus-within:ring-ring/15",
        className,
      )}
      {...props}
    />
  );
}

export interface PromptInputTextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  /** Hauteur max (px) avant l'apparition du scroll. */
  maxHeight?: number;
  /** Hauteur min (px) à vide. */
  minHeight?: number;
}

export const PromptInputTextarea = React.forwardRef<
  HTMLTextAreaElement,
  PromptInputTextareaProps
>(({ className, maxHeight = 220, minHeight = 96, onChange, value, ...props }, ref) => {
  const innerRef = React.useRef<HTMLTextAreaElement>(null);
  React.useImperativeHandle(ref, () => innerRef.current as HTMLTextAreaElement);

  const resize = React.useCallback(() => {
    const el = innerRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, maxHeight)}px`;
    el.style.overflowY = el.scrollHeight > maxHeight ? "auto" : "hidden";
  }, [maxHeight]);

  // Re-mesure quand la valeur change (saisie ou reset programmatique).
  React.useEffect(() => {
    resize();
  }, [value, resize]);

  return (
    <textarea
      ref={innerRef}
      rows={1}
      value={value}
      onChange={(e) => {
        onChange?.(e);
        resize();
      }}
      style={{ minHeight }}
      className={cn(
        "w-full resize-none bg-transparent px-3 py-2.5 text-[13px] leading-relaxed text-foreground outline-none placeholder:text-muted-foreground disabled:opacity-60",
        className,
      )}
      {...props}
    />
  );
});
PromptInputTextarea.displayName = "PromptInputTextarea";

export function PromptInputToolbar({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="prompt-input-toolbar"
      className={cn("flex items-center justify-end gap-1 px-1.5 pb-1.5", className)}
      {...props}
    />
  );
}

export interface PromptInputActionProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    Pick<VariantProps<typeof buttonVariants>, "variant"> {
  /** Icône affichée en permanence (passe un spinner pour l'état chargement). */
  icon: React.ReactNode;
  /** Libellé : infobulle et nom accessible. */
  label: string;
}

/**
 * Bouton d'action de la barre : icône seule, libellé en infobulle et comme nom
 * accessible. Il ne s'élargit jamais au survol.
 */
export const PromptInputAction = React.forwardRef<HTMLButtonElement, PromptInputActionProps>(
  ({ icon, label, variant = "default", className, type = "button", ...props }, ref) => (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            ref={ref}
            type={type}
            data-slot="button"
            aria-label={label}
            className={cn(buttonVariants({ variant }), "size-8 rounded-full p-0 [&_svg:not([class*='size-'])]:size-4", className)}
            {...props}
          >
            {icon}
          </button>
        }
      />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  ),
);
PromptInputAction.displayName = "PromptInputAction";

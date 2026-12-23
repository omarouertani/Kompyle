"use client";

import { useId, useState, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { KeyRound, Check, ExternalLink, Eye, EyeOff } from "@/components/icons";
import {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Popover, PopoverContent } from "@/components/ui/popover";
import { useDismiss } from "@/hooks/use-dismiss";
import { useRef } from "react";
import { getCloudflare, getKeyStorage, getServerCloudflare, getServerKeyStorage, setCloudflareField, subscribe } from "@/lib/api-keys";
import { useApiKeys } from "@/hooks/use-api-keys";
import { PROVIDER_META } from "@/hooks/use-ai-provider-config";
import { FREE_PROVIDERS, PROVIDERS, PROVIDER_KEY_URLS } from "@/lib/ai-models";
import { getFallbackEnabled, getFallbackServerSnapshot, setFallbackEnabled, subscribeFallback } from "@/lib/ai-fallback";
import type { AIProvider } from "@/types/cv";

const useKeyStorage = () => useSyncExternalStore(subscribe, getKeyStorage, getServerKeyStorage);

/** Whether this key will still be there after a restart. */
function KeyStatus({ provider }: { provider: AIProvider }) {
  const t = useTranslations("ApiKeys");
  const { place, unsaved, failed } = useKeyStorage();
  const pending = place === "loading" || unsaved.includes(provider);
  if (place === "session" || (pending && failed)) return (
    <span className="text-xs font-medium text-warning">{t(place === "session" ? "session_only" : "not_saved")}</span>
  );
  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-success">
      {!pending && <Check size={12} />} {t(pending ? "saving" : "saved")}
    </span>
  );
}

function StorageNote() {
  const t = useTranslations("ApiKeys");
  const { place, failed } = useKeyStorage();
  if (failed) return <p role="alert" className="text-xs leading-relaxed text-warning">{t("save_failed")}</p>;
  if (place === "loading") return null;
  return <p className="text-xs leading-relaxed text-muted-foreground">{t(`storage_${place}`)}</p>;
}

function KeyRow({ provider }: { provider: AIProvider }) {
  const t = useTranslations("ApiKeys");
  const { keys, setKey } = useApiKeys();
  const inputId = useId();
  const [reveal, setReveal] = useState(false);
  const meta = PROVIDER_META[provider];
  const cf = useSyncExternalStore(subscribe, getCloudflare, getServerCloudflare);
  const isCloudflare = provider === "cloudflare";
  const value = isCloudflare ? cf.token : keys[provider] ?? "";
  if (isCloudflare && cf.managed) return (
    <div className="flex flex-col gap-1">
      <span className="text-sm font-semibold">{meta.label}</span>
      <p className="text-xs text-muted-foreground">{t("cf_managed")}</p>
    </div>
  );

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <span className="size-2.5 rounded-full shrink-0" style={{ backgroundColor: meta.color }} />
          <label htmlFor={inputId}>{meta.label}</label>
          {meta.free && (
            <span className="rounded-full bg-primary/10 px-1.5 py-px text-xs font-semibold text-primary">
              {t("free_badge")}
            </span>
          )}
        </span>
        {keys[provider] ? (
          <KeyStatus provider={provider} />
        ) : (
          <a
            href={PROVIDER_KEY_URLS[provider]}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
          >
            {t("get_key")} <ExternalLink size={11} />
          </a>
        )}
      </div>
      {isCloudflare && <>
        <input type="text" value={cf.account} autoComplete="off" spellCheck={false}
          placeholder={t("cf_account")} aria-label={t("cf_account")}
          onChange={e => setCloudflareField("account", e.target.value)}
          className="h-10 w-full rounded-lg border border-input bg-card px-3 font-mono text-sm" />
        {cf.account && !/^[a-f0-9]{32}$/i.test(cf.account) && <p className="text-xs text-warning">{t("cf_invalid")}</p>}
      </>}
      <div className="relative">
        <input
          id={inputId}
          type={reveal ? "text" : "password"}
          value={value}
          onChange={(e) => isCloudflare ? setCloudflareField("token", e.target.value) : setKey(provider, e.target.value)}
          placeholder={t(isCloudflare ? "cf_token" : "placeholder")}
          autoComplete="off"
          spellCheck={false}
          className={cn(
            "w-full h-10 rounded-lg border border-input bg-card pl-3 pr-9 text-sm",
            "transition-colors",
            "font-mono",
          )}
        />
        {value && (
          <button
            type="button"
            onClick={() => setReveal((r) => !r)}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            aria-label={reveal ? t("hide_key") : t("show_key")}
          >
            {reveal ? <EyeOff size={15} /> : <Eye size={15} />}
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Secours vers les autres clés gratuites (désactivé par défaut) : si le
 * provider choisi échoue, la requête est retentée chez un autre provider
 * gratuit configuré. Le texte précise que le CV est alors envoyé à ce provider.
 */
function FallbackToggle() {
  const t = useTranslations("ApiKeys");
  const { keys } = useApiKeys();
  const enabled = useSyncExternalStore(subscribeFallback, getFallbackEnabled, getFallbackServerSnapshot);
  const freeWithKey = PROVIDERS.filter((p) => FREE_PROVIDERS.has(p) && keys[p]);
  const usable = freeWithKey.length >= 2;
  return (
    <label
      className={cn(
        "flex cursor-pointer items-start gap-3 rounded-lg border border-border/70 bg-card px-3 py-2.5 transition-colors hover:border-primary/30",
        !usable && "cursor-not-allowed opacity-60",
      )}
    >
      <input
        type="checkbox"
        className="mt-0.5 size-4 shrink-0 accent-[var(--primary)]"
        checked={enabled && usable}
        disabled={!usable}
        onChange={(e) => setFallbackEnabled(e.target.checked)}
      />
      <span className="flex flex-col gap-0.5">
        <span className="text-xs font-semibold text-foreground">{t("fallback_title")}</span>
        <span className="text-xs leading-relaxed text-muted-foreground">
          {usable
            ? t("fallback_desc", { providers: freeWithKey.map((p) => PROVIDER_META[p].label).join(", ") })
            : t("fallback_need_keys")}
        </span>
      </span>
    </label>
  );
}

/**
 * API key settings shared by the AI settings page and the key dialog.
 */
export function ProviderKeyPopover({ provider }: { provider: AIProvider }) {
  const t = useTranslations("ApiKeys");
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), trigger, panel);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger ref={trigger} render={<Button variant="outline" size="sm" className="self-start" />}>
        <KeyRound size={14} />{t("manage_button")}
      </Popover.Trigger>
      <PopoverContent ref={panel} className="flex w-80 flex-col gap-3 p-3" aria-label={t("manage_button")}>
        <KeyRow key={provider} provider={provider} />
        <StorageNote />
        <Popover.Close render={<Button size="sm" className="self-end" />}>{t("done")}</Popover.Close>
      </PopoverContent>
    </Popover.Root>
  );
}

export function ApiKeysPanel() {
  const t = useTranslations("ApiKeys");
  return (
    // data-tour="api-keys": target of the 0.3.0 "What's new" step (release.json).
    <div data-tour="api-keys" className="flex flex-col gap-4">
      <p className="text-sm leading-relaxed">{t("auto_desc")}</p>
      <FallbackToggle />
      <StorageNote />
      <div className="flex flex-col gap-4 py-1">
        {PROVIDERS.map((p) => (
          <KeyRow key={p} provider={p} />
        ))}
      </div>
    </div>
  );
}

/**
 * API keys in their own dialog, behind a button (used where Settings is not at
 * hand, e.g. the CV import when no key is set).
 */
export function ApiKeysDialog({ className, iconOnly }: { className?: string; iconOnly?: boolean }) {
  const t = useTranslations("ApiKeys");
  const { keys } = useApiKeys();
  const configuredCount = PROVIDERS.filter((p) => keys[p]).length;

  return (
    <AlertDialog>
      <AlertDialogTrigger render={iconOnly ? (
          <Button
            variant="ghost"
            size="icon-sm"
            className={cn("relative text-muted-foreground hover:text-foreground", className)}
            title={t("manage_button")}
            aria-label={t("manage_button")}
          >
            <KeyRound size={15} />
            {configuredCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-primary" />
            )}
          </Button>
        ) : (
          <Button variant="outline" size="sm" className={cn("h-9 gap-1.5 text-xs", className)}>
            <KeyRound size={14} />
            {t("manage_button")}
            {configuredCount > 0 && (
              <span className="ml-0.5 inline-flex items-center justify-center rounded-full bg-primary/10 px-1.5 text-xs font-semibold text-primary">
                {configuredCount}
              </span>
            )}
          </Button>
        )} />
      <AlertDialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2 text-base">
            <KeyRound size={16} className="text-primary" />
            {t("title")}
          </AlertDialogTitle>
          <AlertDialogDescription>{t("subtitle")}</AlertDialogDescription>
        </AlertDialogHeader>

        <ApiKeysPanel />

        <AlertDialogFooter>
          <AlertDialogCancel>{t("done")}</AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

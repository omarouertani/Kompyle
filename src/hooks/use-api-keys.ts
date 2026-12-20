"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { AIProvider } from "@/types/cv";
import { AUTO_MODEL, providerForModel } from "@/lib/ai-models";
import { MANAGED_CLOUDFLARE } from "@/lib/cloudflare";
import { subscribe, getSnapshot, getServerSnapshot, writeKey } from "@/lib/api-keys";

export function useApiKeys() {
  const keys = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const hasKey = useCallback((provider: AIProvider): boolean => !!keys[provider], [keys]);

  return { keys, setKey: writeKey, hasKey };
}

/** Keep the first configured personal key as the sole destination until sharing is enabled. */
export function useModelProvider(model: string): AIProvider {
  const { keys } = useApiKeys();
  if (model !== AUTO_MODEL) return providerForModel(model);
  const active = Object.keys(keys) as AIProvider[];
  return active.find(p => keys[p] !== MANAGED_CLOUDFLARE) ?? active[0] ?? "google";
}

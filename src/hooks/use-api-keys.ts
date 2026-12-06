"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { AIProvider } from "@/types/cv";
import { subscribe, getSnapshot, getServerSnapshot, writeKey } from "@/lib/api-keys";

export function useApiKeys() {
  const keys = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const hasKey = useCallback((provider: AIProvider): boolean => !!keys[provider], [keys]);

  return { keys, setKey: writeKey, hasKey };
}

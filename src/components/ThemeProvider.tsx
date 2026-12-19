"use client";

import { MotionConfig } from "motion/react";
import * as React from "react";
import { ThemeProvider as NextThemesProvider, useTheme, type ThemeProviderProps } from "next-themes";
import { useWorkspacePreference } from "@/lib/workspace-preferences";
import { getDesktop } from "@/lib/desktop";

// Suppress the React 19 warning for the script tag injected by next-themes
if (typeof window !== "undefined" && process.env.NODE_ENV === "development") {
  const origError = console.error;
  console.error = (...args: unknown[]) => {
    if (typeof args[0] === "string" && args[0].includes("Encountered a script tag")) {
      return;
    }
    origError.apply(console, args);
  };
}

export function ThemeProvider({ children, ...props }: ThemeProviderProps) {
  return <NextThemesProvider {...props}><WindowAppearance /><MotionConfig reducedMotion="user">{children}</MotionConfig></NextThemesProvider>;
}

function WindowAppearance() {
  const { theme } = useTheme();
  const [density] = useWorkspacePreference("density", "comfortable");
  const [black] = useWorkspacePreference("black", "graphite");
  React.useEffect(() => {
    const root = document.documentElement;
    root.dataset.density = density;
    root.dataset.black = black;
  }, [density, black]);
  React.useEffect(() => {
    const desktop = getDesktop();
    if (!desktop) return;
    const root = document.documentElement;
    const reducedTransparency = matchMedia("(prefers-reduced-transparency: reduce)");
    const forcedColors = matchMedia("(forced-colors: active)");
    let request = 0;
    const sync = () => {
      const id = ++request;
      const enabled = theme === "system" && !reducedTransparency.matches && !forcedColors.matches;
      void desktop.setWindowMaterials?.(enabled).then((applied) => {
        if (id === request) root.toggleAttribute("data-window-material", applied);
      }).catch(() => {
        if (id === request) root.removeAttribute("data-window-material");
      });
    };
    const syncFocus = () => root.toggleAttribute("data-window-inactive", !document.hasFocus());
    sync();
    syncFocus();
    reducedTransparency.addEventListener("change", sync);
    forcedColors.addEventListener("change", sync);
    window.addEventListener("focus", syncFocus);
    window.addEventListener("blur", syncFocus);
    return () => {
      request++;
      reducedTransparency.removeEventListener("change", sync);
      forcedColors.removeEventListener("change", sync);
      window.removeEventListener("focus", syncFocus);
      window.removeEventListener("blur", syncFocus);
    };
  }, [theme]);
  return null;
}

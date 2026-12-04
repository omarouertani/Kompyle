"use client";

import { useCallback } from "react";
import { useTranslations } from "next-intl";

/**
 * Localized month-based duration ("9 months", "2 years 3 months", "9 mois").
 * Never rounds up and never turns months into "0 years".
 */
export function useFormatMonths() {
  const t = useTranslations("Duration");
  return useCallback(
    (months: number): string => {
      const m = Math.max(0, Math.floor(months));
      if (m < 12) return t("months", { count: m });
      const years = Math.floor(m / 12);
      const rest = m % 12;
      return rest ? t("years_months", { years, months: rest }) : t("years", { count: years });
    },
    [t],
  );
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { driver, type DriveStep, type Driver } from "driver.js";
import { APP_VERSION, RELEASE_MANIFEST } from "@/lib/release";
import { peekLaunchIntent, takeLaunchIntent } from "@/lib/launch-intent";
import { getDesktop } from "@/lib/desktop";
import {
  ESSENTIAL_STEPS,
  SEEN_VERSION_KEY,
  TOUR_KEY,
  planOnboarding,
  type EssentialStep,
  type OnboardingPlan,
} from "@/lib/onboarding";
import { WhatsNewNotice } from "@/components/WhatsNewNotice";

/** Événement global pour relancer la visite (bouton « ? », Paramètres › À propos). */
export const START_TOUR_EVENT = "kompyle:start-tour";

export function requestTour(): void {
  window.dispatchEvent(new Event(START_TOUR_EVENT));
}

const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // stockage indisponible : la visite pourra se relancer, sans gravité
  }
};

/** Really visible: laid out, not hidden, not inside an inert or hidden ancestor. */
function isVisible(el: Element): boolean {
  const rect = el.getBoundingClientRect();
  if (rect.width < 4 || rect.height < 4) return false;
  if (rect.right <= 0 || rect.left >= window.innerWidth) return false;
  if (el.closest("[inert], [hidden], [aria-hidden='true']")) return false;
  const check = (el as HTMLElement).checkVisibility;
  if (check && !check.call(el, { opacityProperty: true, visibilityProperty: true })) return false;
  return true;
}

/** First visible target of a step (its fallbacks in order), or null to omit it. */
function resolveTarget(step: EssentialStep): { el: Element; name: string } | null {
  for (const name of step.targets) {
    for (const el of document.querySelectorAll(`[data-tour="${name}"]`)) {
      if (!isVisible(el)) continue;
      if (step.firstBlock) {
        const block = [...el.querySelectorAll("[data-block-id]")].find(isVisible);
        if (block) return { el: block, name };
      }
      return { el, name };
    }
  }
  return null;
}

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

interface OnboardingTourProps {
  /** Vrai quand l'interface est prête (premier chargement terminé). */
  ready: boolean;
  /** Puts the document view in front for the tour; returns how to restore the previous view. */
  prepare: () => () => void;
}

/**
 * Onboarding (src/lib/onboarding.ts):
 *  - first run → the essentials tour (four steps: start with a CV, edit the
 *    page, check against a job offer, export), never longer;
 *  - after a feature update → one "What's new" summary (WhatsNewNotice);
 *  - Help (?) and Settings › About → the same essentials tour again.
 */
export function OnboardingTour({ ready, prepare }: OnboardingTourProps) {
  const t = useTranslations("Tour");
  const tourRef = useRef<Driver | null>(null);
  const prepareRef = useRef(prepare);
  useEffect(() => {
    prepareRef.current = prepare;
  });
  const [news, setNews] = useState<Extract<OnboardingPlan, { kind: "whats-new" }> | null>(null);

  const pending = useRef<number | null>(null);
  useEffect(() => () => { if (pending.current !== null) cancelAnimationFrame(pending.current); }, []);
  const startTour = useCallback(() => {
    if (pending.current !== null || tourRef.current?.isActive()) return;
    setNews(null);
    const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const restoreView = prepareRef.current();
    // The editor can still be mounting after a view change or a lazy import.
    const deadline = performance.now() + 2500;
    const startWhenReady = () => {
      if (performance.now() < deadline && ESSENTIAL_STEPS.some(step => !resolveTarget(step))) {
        pending.current = requestAnimationFrame(startWhenReady);
        return;
      }
      pending.current = null;
      const steps: DriveStep[] = [];
      for (const step of ESSENTIAL_STEPS) {
        const target = resolveTarget(step);
        // Driver centers a step when its target is unavailable (e.g. PDF preview).
        const bodyKey = step.id === "start" && target?.name !== "import-cv" ? "start_body_menu" : `${step.id}_body`;
        steps.push({
          element: target?.el,
          popover: {
            title: t(`${step.id}_title`),
            // Rich text (bold) from OUR catalogs, never from the user.
            description: t.raw(bodyKey) as string,
            side: step.side,
            align: "start",
          },
        });
      }
      if (steps.length === 0) {
        restoreView();
        return;
      }
      // Seen = done: finishing, skipping or restarting mid-tour never brings it back.
      write(TOUR_KEY, "done");
      write(SEEN_VERSION_KEY, APP_VERSION);
      const motion = !reducedMotion();
      let finished = false;
      const tour = driver({
        steps,
        showProgress: steps.length > 1,
        progressText: t.raw("progress") as string, // « {{current}} / {{total}} » : Driver.js syntax, not ICU
        nextBtnText: t("next"),
        prevBtnText: t("prev"),
        doneBtnText: t("finish"),
        showButtons: ["next", "previous"],
        popoverClass: "kompyle-tour",
        overlayColor: "rgb(0 0 0)",
        overlayOpacity: 0.5,
        stagePadding: 6,
        stageRadius: 10,
        popoverOffset: 12,
        animate: motion,
        smoothScroll: motion,
        allowClose: true,
        allowKeyboardControl: true,
        // The spotlight is for looking: the texts say what to do after the tour.
        disableActiveInteraction: true,
        onPopoverRender: (popover, { driver: d }) => {
          // A quiet "Skip" on every card (Esc works too).
          const skip = document.createElement("button");
          skip.type = "button";
          skip.className = "kompyle-tour-skip";
          skip.textContent = t("skip");
          skip.addEventListener("click", () => d.destroy());
          popover.footer.insertBefore(skip, popover.footerButtons);
          // Keyboard users land on the main action of each card.
          window.setTimeout(() => popover.nextButton.focus({ preventScroll: true }), 0);
        },
        onNextClick: (_el, _step, { driver: d }) => {
          if (d.isLastStep()) {
            finished = true;
            d.destroy();
          } else d.moveNext();
        },
        onDestroyed: () => {
          tourRef.current = null;
          restoreView();
          window.setTimeout(() => {
            // Finished on Export: focus it, the natural next action. Skipped: back where the user was.
            const exportButton = document.querySelector<HTMLElement>('[data-tour="export"] button');
            const target = finished && exportButton && isVisible(exportButton) ? exportButton : returnFocus?.isConnected ? returnFocus : null;
            target?.focus({ preventScroll: true });
          }, 0);
        },
      });
      tourRef.current = tour;
      tour.drive();
    };
    pending.current = requestAnimationFrame(startWhenReady);
  }, [t]);

  // At startup: the tour (first run) or the "What's new" summary (after a feature update).
  useEffect(() => {
    if (!ready) return;
    // Opened from the installer's "Get started" choice (desktop app): "tour"
    // starts the tour now; another choice (import, AI key) opens its own task,
    // so the automatic tour waits for the next launch instead of covering it.
    if (takeLaunchIntent("tour")) {
      const timer = window.setTimeout(startTour, 900);
      return () => window.clearTimeout(timer);
    }
    if (peekLaunchIntent()) return;
    const { plan, markSeen } = planOnboarding(
      { tourDone: read(TOUR_KEY) === "done", seenVersion: read(SEEN_VERSION_KEY) },
      APP_VERSION,
      RELEASE_MANIFEST.releases,
      { desktop: !!getDesktop() },
    );
    let timer: number | undefined;
    if (plan.kind === "tour") timer = window.setTimeout(startTour, 900);
    else {
      // Shown once: stored as seen now, so a restart never shows it again.
      if (markSeen) write(SEEN_VERSION_KEY, APP_VERSION);
      if (plan.kind === "whats-new") timer = window.setTimeout(() => setNews(plan), 900);
    }
    return () => window.clearTimeout(timer);
  }, [ready, startTour]);

  // Replay on demand (Help button, Settings › About).
  useEffect(() => {
    window.addEventListener(START_TOUR_EVENT, startTour);
    return () => window.removeEventListener(START_TOUR_EVENT, startTour);
  }, [startTour]);

  return news ? <WhatsNewNotice plan={news} onClose={() => setNews(null)} /> : null;
}

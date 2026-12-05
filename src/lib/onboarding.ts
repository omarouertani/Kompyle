import { compareVersions, releasesAfter, type Release, type ReleaseFeature } from "@/lib/release";

/**
 * First-run onboarding and "What's new", decided from pure data so they can be
 * tested without a browser (scripts/check-onboarding.ts).
 *
 *  - First run: the essentials tour (ESSENTIAL_STEPS, at most four steps). It
 *    never grows with releases: new features go to the "What's new" summary.
 *  - After a feature update: ONE dismissible summary of up to three highlights,
 *    however many versions were skipped. Fix-only updates stay silent.
 *  - Help (?) and Settings › About replay the same essentials tour.
 */

/** Already in use since v0.2.0: existing users keep their state. */
export const TOUR_KEY = "kompyle_tour_v1";
export const SEEN_VERSION_KEY = "kompyle_seen_version";

export const MAX_TOUR_STEPS = 4;
export const MAX_HIGHLIGHTS = 3;

export type EssentialStepId = "start" | "edit" | "tailor" | "export";

export interface EssentialStep {
  id: EssentialStepId;
  /** `data-tour` values to highlight, first visible one wins (fallbacks after). */
  targets: string[];
  /** Highlight the first block on the page rather than the whole page. */
  firstBlock?: boolean;
  side: "top" | "bottom" | "left" | "right";
}

/** The essentials tour: start with a CV, edit the page, tailor, export. */
export const ESSENTIAL_STEPS: readonly EssentialStep[] = [
  { id: "start", targets: ["import-cv", "profiles"], side: "bottom" },
  { id: "edit", targets: ["cv-page"], firstBlock: true, side: "right" },
  { id: "tailor", targets: ["ats-tab"], side: "bottom" },
  { id: "export", targets: ["export"], side: "bottom" },
];

export interface OnboardingState {
  /** TOUR_KEY value: "done" once the tour was finished or skipped. */
  tourDone: boolean;
  /** SEEN_VERSION_KEY value: last version whose news the user saw. */
  seenVersion: string | null;
}

export type OnboardingPlan =
  | { kind: "tour" }
  | { kind: "whats-new"; version: string; highlights: ReleaseFeature[]; more: number }
  | { kind: "none" };

/** Feature releases newer than `seen`, newest first, as highlights for this app. */
export function highlightsSince(releases: Release[], seen: string, opts: { desktop: boolean }): ReleaseFeature[] {
  return releasesAfter(releases, seen)
    .filter((r) => r.type === "feature")
    .flatMap((r) => r.features ?? [])
    .filter((f) => !f.desktopOnly || opts.desktop);
}

/**
 * What to show at startup. `markSeen` in the result tells the caller to store
 * the current version: whatever is shown, it is shown once.
 */
export function planOnboarding(
  state: OnboardingState,
  appVersion: string,
  releases: Release[],
  opts: { desktop: boolean },
): { plan: OnboardingPlan; markSeen: boolean } {
  if (!state.tourDone) return { plan: { kind: "tour" }, markSeen: true };
  // Tour done before versions were tracked: start counting from now.
  if (!state.seenVersion) return { plan: { kind: "none" }, markSeen: true };
  if (compareVersions(state.seenVersion, appVersion) >= 0) return { plan: { kind: "none" }, markSeen: false };
  const all = highlightsSince(releases, state.seenVersion, opts);
  if (all.length === 0) return { plan: { kind: "none" }, markSeen: true };
  return {
    plan: { kind: "whats-new", version: appVersion, highlights: all.slice(0, MAX_HIGHLIGHTS), more: Math.max(0, all.length - MAX_HIGHLIGHTS) },
    markSeen: true,
  };
}

/** Release notes of a version on GitHub (full list of changes). */
export const releaseNotesUrl = (repository: string, version: string) => `https://github.com/${repository}/releases/tag/v${version}`;

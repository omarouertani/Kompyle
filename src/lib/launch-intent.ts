/**
 * Where the app should open, as chosen at the end of the desktop installer
 * ("Get started"). The desktop shell loads the app with `?start=<id>`
 * (desktop/main.cjs, ids in desktop/launch-options.json).
 *
 * The parameter is read once, then removed from the address so a reload does
 * not open the same thing again. Each intent can be taken only once.
 */

export const LAUNCH_INTENTS = ["import", "ai-keys", "tour"] as const;
export type LaunchIntent = (typeof LAUNCH_INTENTS)[number];

const PARAM = "start";
let pending: LaunchIntent | null | undefined;

function read(): LaunchIntent | null {
  if (pending !== undefined) return pending;
  pending = null;
  if (typeof window === "undefined") return null;
  const url = new URL(window.location.href);
  const value = url.searchParams.get(PARAM);
  if (value === null) return null;
  url.searchParams.delete(PARAM);
  window.history.replaceState(window.history.state, "", url);
  pending = (LAUNCH_INTENTS as readonly string[]).includes(value) ? (value as LaunchIntent) : null;
  return pending;
}

/** The intent waiting to be handled, without taking it. */
export function peekLaunchIntent(): LaunchIntent | null {
  return read();
}

/** True (once) if the app was opened for `intent`; the intent is then used up. */
export function takeLaunchIntent(intent: LaunchIntent): boolean {
  if (read() !== intent) return false;
  pending = null;
  return true;
}

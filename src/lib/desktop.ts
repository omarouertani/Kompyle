import { useSyncExternalStore } from "react";

/**
 * The desktop app (Electron, desktop/preload.cjs) exposes this small API as
 * `window.kompyleDesktop`. On the web (Docker, `npm run dev`) it is absent and
 * every desktop-only feature is hidden.
 */
export interface DesktopInfo {
  version: string;
  /** Folder of the embedded database (the user's CVs). */
  dataDir: string;
  logsDir: string;
}

export interface DesktopDownload {
  path: string;
  filename: string;
}

export interface DesktopBridge {
  platform: string;
  getInfo(): Promise<DesktopInfo>;
  openDataFolder(): Promise<void>;
  openLogsFolder(): Promise<void>;
  /** Shows a file exported in this session in the system file manager. */
  showInFolder(path: string): Promise<boolean>;
  /** Called when an export (PDF, Word…) has been saved; returns an unsubscribe. */
  onDownloadDone(callback: (download: DesktopDownload) => void): () => void;
}

declare global {
  interface Window {
    kompyleDesktop?: DesktopBridge;
  }
}

export function getDesktop(): DesktopBridge | null {
  return typeof window !== "undefined" ? window.kompyleDesktop ?? null : null;
}

const subscribe = () => () => {};

/** The desktop bridge in the desktop app, null on the web (and during SSR). */
export function useDesktop(): DesktopBridge | null {
  return useSyncExternalStore(subscribe, getDesktop, () => null);
}

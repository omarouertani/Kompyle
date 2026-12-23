import { useSyncExternalStore } from "react";
import type { DesktopCommand } from "@/lib/shortcuts";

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

/** An export that did not reach the disk: closed "Save as" dialog, or writing failed. */
export interface DesktopDownloadFailure {
  filename: string;
  state: "cancelled" | "interrupted";
}

export type DesktopUpdateStatus =
  | "disabled"
  | "idle"
  | "checking"
  | "up-to-date"
  | "available"
  | "downloading"
  | "downloaded"
  | "installing"
  | "error";

export type DesktopUpdateErrorCode =
  | "offline"
  | "not_found"
  | "disk_full"
  | "verification"
  | "permission"
  | "save_failed"
  | "install_failed"
  | "busy"
  | "unknown";

/** Release notes of the available version, read from release.json at its tag. */
export interface DesktopUpdateNotes {
  type: "feature" | "fix";
  date: string | null;
  summary: { fr?: string; en?: string } | null;
  features: { id: string; title: { fr?: string; en?: string } }[];
}

/** The single update state of the desktop app (desktop/updater.cjs). */
export interface DesktopUpdateState {
  status: DesktopUpdateStatus;
  disabledReason: "preference" | "unpackaged" | null;
  /** in-app: download and install here; external: the release page is opened. */
  mode: "in-app" | "external";
  currentVersion: string;
  version: string | null;
  releaseDate: string | null;
  notes: DesktopUpdateNotes | null;
  progress: { percent: number | null; transferred: number; total: number | null; bytesPerSecond: number } | null;
  lastCheckedAt: number | null;
  error: { code: DesktopUpdateErrorCode | string; during: "check" | "download" | "install" } | null;
  /** Windows will ask for administrator rights (machine-wide installation). */
  needsElevation: boolean;
  /** After a relaunch: the update that was being installed, and whether it was. */
  installed: { version: string; ok: boolean } | null;
}

export interface DesktopUpdatesBridge {
  getState(): Promise<DesktopUpdateState | null>;
  check(): Promise<DesktopUpdateState | null>;
  download(): Promise<DesktopUpdateState | null>;
  /** Saves the work (page handshake), then installs and relaunches. Resolves only on failure. */
  install(): Promise<{ ok: boolean; code?: string }>;
  openReleasePage(): Promise<boolean>;
  onChange(callback: (state: DesktopUpdateState) => void): () => void;
}

export interface DesktopBridge {
  platform: string;
  reminders?: {
    background(enabled: boolean, language: string): Promise<boolean>;
    notify(title: string, body: string): void;
    subscribe(tick: () => void, open: () => void): () => void;
  };
  /** AI provider keys, encrypted by the system (desktop/key-vault.cjs; older shells lack it). */
  keys?: {
    /** Null when the system has no vault. */
    load(): Promise<Record<string, string> | null>;
    /** An empty value deletes the key. False when nothing was saved. */
    save(id: string, value: string): Promise<boolean>;
  };
  setDocumentTitle?(title: string, locale: string): void;
  setWindowMaterials?(enabled: boolean): Promise<boolean>;
  onCommand?(callback: (command: DesktopCommand) => void): () => void;
  getInfo(): Promise<DesktopInfo>;
  openDataFolder(): Promise<void>;
  openLogsFolder(): Promise<void>;
  /** Shows a file exported in this session in the system file manager. */
  showInFolder(path: string): Promise<boolean>;
  /** Called when an export (PDF, Word…) has been saved; returns an unsubscribe. */
  onDownloadDone(callback: (download: DesktopDownload) => void): () => void;
  /** Called when an export was cancelled or interrupted (older shells lack it). */
  onDownloadFailed?(callback: (download: DesktopDownloadFailure) => void): () => void;
  /** Tells the window whether edits are waiting to be saved (older shells lack it). */
  setUnsaved?(value: boolean): void;
  /** Before closing with unsaved edits: `callback` saves them and resolves true once confirmed. */
  onSaveRequest?(callback: () => Promise<boolean>): () => void;
  /** In-app updates (shells from v0.7.0; older shells lack it). */
  updates?: DesktopUpdatesBridge;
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

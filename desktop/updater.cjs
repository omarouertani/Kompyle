// In-app updates of the desktop app (main process only).
//
// One state, shared by every view of the page (banner, Settings, title-bar
// indicator) through preload.cjs. The page can only ask to check, download,
// install or open the release page: it never gives a path, a URL or a command.
//
// Source of truth: the latest PUBLISHED, stable GitHub release of the
// repository (drafts and prereleases are ignored), through electron-updater and
// the metadata files that electron-builder publishes with the installers
// (latest.yml, latest-mac.yml, latest-linux.yml). An entry merged into
// release.json on main is NOT an update until its installers are published.
//
// Two modes per platform:
//  - "in-app":   download, verify (SHA-512 from the metadata; Authenticode or
//                Apple signature when the build is signed), install, relaunch.
//  - "external": the update is found the same way, and "Download" opens the
//                release page (unsigned macOS build, Linux outside an AppImage).

const fs = require("fs");

const SIX_HOURS = 6 * 60 * 60 * 1000;
const STARTUP_DELAY_MS = 8_000;

/** Error code shown by the page for an updater failure (see messages › DesktopUpdate). */
function classifyError(err) {
  const code = String(err?.code ?? "");
  const msg = String(err?.message ?? err ?? "");
  if (code === "ENOSPC" || /ENOSPC|no space left|not enough space|disk full/i.test(msg)) return "disk_full";
  if (code === "EACCES" || code === "EPERM" || code === "EROFS" || /EACCES|EPERM|EROFS|read-only file system|permission denied/i.test(msg)) return "permission";
  if (
    code === "ERR_UPDATER_INVALID_SIGNATURE" ||
    /sha512 checksum mismatch|checksum mismatch|not signed by the application owner|code signature|signature.*(invalid|verification)|ERR_CHECKSUM/i.test(msg)
  ) return "verification";
  if (
    code === "ERR_UPDATER_LATEST_VERSION_NOT_FOUND" ||
    code === "ERR_UPDATER_CHANNEL_FILE_NOT_FOUND" ||
    code === "ERR_UPDATER_NO_PUBLISHED_VERSIONS" ||
    code === "ERR_UPDATER_ZIP_FILE_NOT_FOUND" ||
    /HttpError: 404|status 404|Cannot find (latest|channel)|Cannot find .* in the latest release artifacts|No published versions/i.test(msg)
  ) return "not_found";
  if (
    /^(ENOTFOUND|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ECONNABORTED)$/.test(code) ||
    /net::ERR_|ENOTFOUND|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|socket hang up|network|timed? ?out/i.test(msg)
  ) return "offline";
  return "unknown";
}

/** Compares two "x.y.z" versions (pre-release suffixes sort before the release). */
function compareVersions(a, b) {
  const parse = (v) => String(v).replace(/^v/, "").split("-");
  const [ma, pa] = parse(a);
  const [mb, pb] = parse(b);
  const na = ma.split(".").map(Number);
  const nb = mb.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (na[i] || 0) - (nb[i] || 0);
    if (d) return Math.sign(d);
  }
  if (pa && !pb) return -1;
  if (!pa && pb) return 1;
  return 0;
}

/** Can this process replace the file / write in the folder? */
function canWrite(target) {
  try {
    fs.accessSync(target, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * @param {object} deps
 * @param {import("electron-updater").AppUpdater | null} deps.autoUpdater  null when in-app updates cannot run
 * @param {string} deps.currentVersion
 * @param {"in-app"|"external"} deps.mode
 * @param {string|null} deps.disabledReason  "preference" | "unpackaged" | null
 * @param {string} deps.repository  "owner/name"
 * @param {(url: string) => Promise<unknown>} deps.fetchJson  JSON of a public URL (release notes, latest release)
 * @param {() => {platform: string, arch: string}} [deps.target]
 * @param {(fn: () => void, ms: number) => unknown} [deps.setInterval]
 * @param {(fn: () => void, ms: number) => unknown} [deps.setTimeout]
 * @param {() => number} [deps.now]
 * @param {{ read(): object, write(value: object): void }} deps.store  persisted shell settings
 * @param {{ info(...a: unknown[]): void, warn(...a: unknown[]): void, error(...a: unknown[]): void }} [deps.log]
 * @param {() => string | null} [deps.installTarget]  file or folder the update must replace (write check)
 * @param {() => string | null} [deps.preflight]  error code when the install cannot run here
 * @param {() => void} [deps.onInstallAborted]  the install did not start after the app was prepared
 * @param {string|null} [deps.notesBaseUrl]  where release.json is read for the notes (null: the version's tag on GitHub)
 */
function createUpdateService(deps) {
  const {
    autoUpdater,
    currentVersion,
    mode,
    disabledReason = null,
    repository,
    fetchJson,
    store,
    now = Date.now,
    log = console,
  } = deps;
  const target = deps.target ?? (() => ({ platform: process.platform, arch: process.arch }));
  const timers = { setInterval: deps.setInterval ?? setInterval, setTimeout: deps.setTimeout ?? setTimeout };

  const persisted = store.read().update ?? {};
  let state = {
    status: disabledReason ? "disabled" : "idle",
    disabledReason,
    mode,
    currentVersion,
    version: null,
    releaseDate: null,
    notes: null,
    progress: null,
    lastCheckedAt: typeof persisted.lastCheckedAt === "number" ? persisted.lastCheckedAt : null,
    error: null,
    needsElevation: false,
    /** Set once after a relaunch that installed (or failed to install) an update. */
    installed: null,
  };
  const listeners = new Set();
  let checking = null;
  let downloading = null;
  let installing = false;

  function set(patch) {
    state = { ...state, ...patch };
    for (const fn of listeners) {
      try {
        fn(state);
      } catch (err) {
        log.error("[update] listener failed:", err?.message ?? err);
      }
    }
  }

  function persist(patch) {
    const settings = store.read();
    store.write({ ...settings, update: { ...(settings.update ?? {}), ...patch } });
  }

  // ── After a relaunch: did the requested installation happen? ─────────────
  if (persisted.pendingInstall) {
    const wanted = persisted.pendingInstall.version;
    const ok = compareVersions(currentVersion, wanted) >= 0;
    state.installed = { version: wanted, ok };
    if (!ok) state.error = { code: "install_failed", during: "install" };
    log.info?.(`[update] relaunched after install of ${wanted}: running ${currentVersion} (${ok ? "installed" : "not installed"})`);
    persist({ pendingInstall: null });
  }

  async function releaseNotes(version) {
    const url = deps.notesBaseUrl
      ? `${deps.notesBaseUrl.replace(/\/$/, "")}/release.json`
      : `https://raw.githubusercontent.com/${repository}/v${version}/release.json`;
    try {
      const manifest = await fetchJson(url);
      const entry = Array.isArray(manifest?.releases) ? manifest.releases.find((r) => r?.version === version) : null;
      if (!entry) return null;
      return {
        type: entry.type === "feature" ? "feature" : "fix",
        date: typeof entry.date === "string" ? entry.date : null,
        summary: entry.summary ?? null,
        features: Array.isArray(entry.features) ? entry.features.map((f) => ({ id: f.id, title: f.title })) : [],
      };
    } catch {
      return null;
    }
  }

  function needsElevationFor() {
    const file = deps.installTarget?.();
    return file ? !canWrite(file) : false;
  }

  async function foundUpdate(version, releaseDate) {
    const keep = state.version === version && (state.status === "downloaded" || state.status === "downloading");
    if (keep) {
      set({ lastCheckedAt: now(), error: null });
      return;
    }
    set({
      status: "available",
      version,
      releaseDate: releaseDate ?? null,
      progress: null,
      error: null,
      lastCheckedAt: now(),
      needsElevation: mode === "in-app" ? needsElevationFor() : false,
    });
    const notes = await releaseNotes(version);
    if (state.version === version) set({ notes });
  }

  // ── electron-updater events (in-app mode) ─────────────────────────────────
  if (autoUpdater) {
    autoUpdater.autoDownload = false; // the user starts the download
    // "Later" means later: the update is installed only by "Restart and update",
    // never silently when the app is closed.
    autoUpdater.autoInstallOnAppQuit = false;
    autoUpdater.autoRunAppAfterInstall = true;
    autoUpdater.allowPrerelease = false;
    autoUpdater.allowDowngrade = false;
    autoUpdater.fullChangelog = false;
    // Releases ship the full NSIS installer, never a web installer.
    autoUpdater.disableWebInstaller = true;
    // Errors are reported through the promises below; this listener only keeps
    // an "error" event without a listener from throwing in the main process.
    autoUpdater.on("error", (err) => log.warn("[update] updater error:", err?.message ?? err));

    autoUpdater.on("download-progress", (p) => {
      if (state.status !== "downloading") return;
      const total = Number(p?.total) > 0 ? Number(p.total) : null;
      set({
        progress: {
          percent: total ? Math.max(0, Math.min(100, Number(p.percent) || 0)) : null,
          transferred: Number(p?.transferred) || 0,
          total,
          bytesPerSecond: Number(p?.bytesPerSecond) || 0,
        },
      });
    });
  }

  /** Latest published release, external mode: GitHub API (drafts and prereleases excluded by /latest). */
  async function externalCheck() {
    const release = await fetchJson(`https://api.github.com/repos/${repository}/releases/latest`);
    if (!release || release.draft || release.prerelease || typeof release.tag_name !== "string") {
      const err = new Error("No published versions");
      err.code = "ERR_UPDATER_NO_PUBLISHED_VERSIONS";
      throw err;
    }
    const version = release.tag_name.replace(/^v/, "");
    const { platform, arch } = target();
    const wanted =
      platform === "darwin" ? `Kompyle-${version}-mac-${arch === "arm64" ? "arm64" : "x64"}.dmg`
        : platform === "linux" ? `Kompyle-${version}-linux-x86_64.AppImage`
          : `Kompyle-Setup-${version}.exe`;
    const names = Array.isArray(release.assets) ? release.assets.map((a) => a?.name) : [];
    if (!names.includes(wanted)) {
      // The release exists, but not (yet) for this platform: not an update for this machine.
      return null;
    }
    return { version, releaseDate: release.published_at ?? null };
  }

  /**
   * Asks the update source now. A request already in flight is shared (no
   * second request). Automatic checks skip while a download is in progress or
   * ready; a manual check reports the state that is already known.
   */
  function check({ manual = false } = {}) {
    if (state.status === "disabled") return Promise.resolve(state);
    if (checking) return checking;
    if (["downloading", "downloaded", "installing"].includes(state.status)) {
      if (!manual) return Promise.resolve(state);
    }
    const busy = ["downloading", "downloaded", "installing"].includes(state.status);
    if (!busy) set({ status: "checking", error: null });
    checking = (async () => {
      try {
        let found = null;
        if (mode === "in-app" && autoUpdater) {
          const result = await autoUpdater.checkForUpdates();
          const version = result?.updateInfo?.version;
          if (version && compareVersions(version, currentVersion) > 0) found = { version, releaseDate: result.updateInfo.releaseDate };
        } else {
          const latest = await externalCheck();
          if (latest && compareVersions(latest.version, currentVersion) > 0) found = latest;
        }
        persist({ lastCheckedAt: now() });
        if (found) await foundUpdate(found.version, found.releaseDate);
        else if (!busy) set({ status: "up-to-date", version: null, notes: null, progress: null, error: null, lastCheckedAt: now() });
        else set({ lastCheckedAt: now() });
      } catch (err) {
        const code = classifyError(err);
        log.warn("[update] check failed:", code, err?.message ?? err);
        // A failed check is never "up to date": it keeps what was known and says it failed.
        if (busy) set({ error: { code, during: "check" } });
        else set({ status: "error", error: { code, during: "check" } });
      } finally {
        checking = null;
      }
      return state;
    })();
    return checking;
  }

  /** Starts (or rejoins) the download of the available update. */
  function download() {
    if (mode !== "in-app" || !autoUpdater) return Promise.resolve(state);
    if (downloading) return downloading;
    if (state.status === "downloaded" || state.status === "installing") return Promise.resolve(state);
    if (!state.version) return Promise.resolve(state);
    set({ status: "downloading", progress: { percent: null, transferred: 0, total: null, bytesPerSecond: 0 }, error: null });
    downloading = (async () => {
      try {
        // electron-updater verifies the SHA-512 of the metadata (and the code
        // signature when the build has one) before resolving.
        await autoUpdater.downloadUpdate();
        set({ status: "downloaded", progress: null, error: null });
      } catch (err) {
        const code = classifyError(err);
        log.warn("[update] download failed:", code, err?.message ?? err);
        set({ status: "error", progress: null, error: { code, during: "download" } });
      } finally {
        downloading = null;
      }
      return state;
    })();
    return downloading;
  }

  /**
   * "Restart and update". `prepare` saves the user's work (the page's save
   * handshake) and stops the local server; it resolves false to cancel.
   * Returns { ok, code? }.
   */
  async function install(prepare) {
    if (mode !== "in-app" || !autoUpdater) return { ok: false, code: "unsupported" };
    if (installing || state.status === "installing") return { ok: false, code: "busy" };
    if (state.status !== "downloaded") return { ok: false, code: "not_ready" };
    // Checked BEFORE saving and quitting: an install that cannot run (e.g. an
    // AppImage in a read-only folder) must not close the app.
    const blocked = deps.preflight?.() ?? null;
    if (blocked) {
      set({ error: { code: blocked, during: "install" } });
      return { ok: false, code: blocked };
    }
    installing = true;
    set({ status: "installing", error: null });
    try {
      const prepared = await prepare();
      if (prepared !== true) {
        const code = typeof prepared === "string" ? prepared : "save_failed";
        set({ status: "downloaded", error: { code, during: "install" } });
        return { ok: false, code };
      }
      persist({ pendingInstall: { version: state.version, at: now() } });
      let failed = null;
      const onError = (err) => {
        failed = err;
      };
      autoUpdater.once("error", onError);
      // Not silent: on Windows the NSIS installer shows its progress window while
      // the files are replaced (about a minute), and build/installer.nsh skips
      // its questions and starts Kompyle again at the end. isForceRunAfter:
      // relaunch on macOS / AppImage (ignored by an assisted, non-silent NSIS).
      autoUpdater.quitAndInstall(false, true);
      await new Promise((resolve) => timers.setTimeout(resolve, 0));
      autoUpdater.removeListener?.("error", onError);
      if (failed) throw failed;
      return { ok: true };
    } catch (err) {
      const code = classifyError(err);
      log.error("[update] install failed:", code, err?.message ?? err);
      persist({ pendingInstall: null });
      deps.onInstallAborted?.();
      set({ status: "downloaded", error: { code: code === "unknown" ? "install_failed" : code, during: "install" } });
      return { ok: false, code };
    } finally {
      installing = false;
    }
  }

  /** Starts the automatic checks: shortly after launch, then every six hours. */
  function start() {
    if (state.status === "disabled") return;
    timers.setTimeout(() => void check(), STARTUP_DELAY_MS);
    timers.setInterval(() => void check(), SIX_HOURS);
  }

  /** After the computer wakes up: check if the last check is older than six hours. */
  function onResume() {
    if (state.status === "disabled") return;
    if (!state.lastCheckedAt || now() - state.lastCheckedAt >= SIX_HOURS) void check();
  }

  return {
    getState: () => state,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    check,
    download,
    install,
    start,
    onResume,
    /** Release page of the available version (manual download, or recovery). */
    releasePageUrl: () =>
      state.version ? `https://github.com/${repository}/releases/tag/v${state.version}` : `https://github.com/${repository}/releases/latest`,
  };
}

module.exports = { createUpdateService, classifyError, compareVersions, SIX_HOURS, canWrite };

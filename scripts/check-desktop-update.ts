/**
 * Regression checks of the desktop in-app updates (no network, no Electron):
 *  - desktop/updater.cjs state machine with a fake electron-updater;
 *  - scripts/check-update-assets.mjs on generated release folders;
 *  - the banner memory (one notice per version) of use-desktop-update.
 *
 *   npm run desktop-update:check
 */
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

// Run from the repository root (npm run desktop-update:check).
const require = createRequire(path.join(process.cwd(), "scripts", "check-desktop-update.ts"));
const { createUpdateService, classifyError, compareVersions, SIX_HOURS } = require("../desktop/updater.cjs");

let failures = 0;
let passed = 0;
function check(name: string, ok: unknown, detail?: unknown) {
  if (ok) passed++;
  else {
    failures++;
    console.error(`✗ ${name}`, detail === undefined ? "" : detail);
  }
}

// ── Fakes ───────────────────────────────────────────────────────────────────

class FakeUpdater extends EventEmitter {
  autoDownload = true;
  autoInstallOnAppQuit = true;
  autoRunAppAfterInstall = false;
  allowPrerelease = true;
  allowDowngrade = true;
  fullChangelog = true;
  checks = 0;
  downloads = 0;
  installs: unknown[][] = [];
  /** Next result of checkForUpdates: a version, or an error to throw. */
  latest: string | Error = "0.7.0";
  /** What downloadUpdate does: resolve, or reject with this error. */
  downloadError: Error | null = null;
  releaseDownload: (() => void) | null = null;
  installError: Error | null = null;
  async checkForUpdates() {
    this.checks++;
    await new Promise((r) => setTimeout(r, 5));
    if (this.latest instanceof Error) throw this.latest;
    return { updateInfo: { version: this.latest, releaseDate: "2026-12-05T00:00:00.000Z" } };
  }
  downloadUpdate() {
    this.downloads++;
    return new Promise<void>((resolve, reject) => {
      this.releaseDownload = () => (this.downloadError ? reject(this.downloadError) : resolve());
    });
  }
  quitAndInstall(...args: unknown[]) {
    this.installs.push(args);
    if (this.installError) this.emit("error", this.installError);
  }
}

function err(message: string, code?: string) {
  const e = new Error(message) as Error & { code?: string };
  if (code) e.code = code;
  return e;
}

const NOTES = {
  releases: [
    { version: "0.7.0", date: "2026-12-05", type: "feature", summary: { fr: "Mises à jour intégrées.", en: "In-app updates." }, features: [{ id: "x", title: { fr: "X", en: "X" } }] },
  ],
};

function makeService(opts: Partial<Record<string, unknown>> = {}) {
  const updater = new FakeUpdater();
  let settings: Record<string, unknown> = (opts.settings as Record<string, unknown>) ?? {};
  const timeouts: { fn: () => void; ms: number }[] = [];
  const intervals: { fn: () => void; ms: number }[] = [];
  let clock = 1_000_000;
  const fetched: string[] = [];
  const aborted: number[] = [];
  const service = createUpdateService({
    autoUpdater: opts.noUpdater ? null : updater,
    currentVersion: (opts.currentVersion as string) ?? "0.6.1",
    mode: (opts.mode as string) ?? "in-app",
    disabledReason: opts.disabledReason ?? null,
    repository: "example/Kompyle",
    fetchJson: async (url: string) => {
      fetched.push(url);
      if (opts.fetchJson) return (opts.fetchJson as (u: string) => unknown)(url);
      return NOTES;
    },
    store: { read: () => settings, write: (v: Record<string, unknown>) => (settings = v) },
    now: () => clock,
    log: { info() {}, warn() {}, error() {} },
    target: () => ({ platform: (opts.platform as string) ?? "win32", arch: (opts.arch as string) ?? "x64" }),
    setTimeout: (fn: () => void, ms: number) => {
      if (ms === 0) return setTimeout(fn, 0);
      timeouts.push({ fn, ms });
    },
    setInterval: (fn: () => void, ms: number) => intervals.push({ fn, ms }),
    preflight: opts.preflight as (() => string | null) | undefined,
    onInstallAborted: () => aborted.push(1),
    installTarget: () => null,
  });
  return {
    updater,
    service,
    timeouts,
    intervals,
    fetched,
    aborted,
    settings: () => settings,
    tick: (ms: number) => (clock += ms),
  };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

// ── State machine ───────────────────────────────────────────────────────────

async function stateMachine() {
  {
    const { updater } = makeService();
    check("updater: no automatic download", updater.autoDownload === false);
    check("updater: never installs silently on quit (Later stays later)", updater.autoInstallOnAppQuit === false);
    check("updater: prereleases excluded", updater.allowPrerelease === false);
    check("updater: no downgrade", updater.allowDowngrade === false);
    check("updater: relaunch after install", updater.autoRunAppAfterInstall === true);
  }

  // Repeated "Check now" clicks share one request.
  {
    const { service, updater, fetched, settings } = makeService();
    const a = service.check({ manual: true });
    const b = service.check({ manual: true });
    const c = service.check();
    check("check: in flight is 'checking'", service.getState().status === "checking");
    await Promise.all([a, b, c]);
    check("check: repeated clicks → one request", updater.checks === 1, updater.checks);
    const s = service.getState();
    check("check: newer version → available", s.status === "available" && s.version === "0.7.0", s);
    check("check: notes read at the version's tag", fetched.some((u) => u.endsWith("/v0.7.0/release.json")), fetched);
    check("check: notes of that version", s.notes?.summary?.en === "In-app updates." && s.notes?.type === "feature", s.notes);
    check("check: last check persisted", typeof (settings().update as { lastCheckedAt?: number })?.lastCheckedAt === "number");
  }

  // Up to date, then a failed check: never "up to date".
  {
    const { service, updater } = makeService({ currentVersion: "0.7.0" });
    await service.check({ manual: true });
    check("check: same version → up-to-date", service.getState().status === "up-to-date");
    updater.latest = err("net::ERR_INTERNET_DISCONNECTED");
    await service.check({ manual: true });
    const s = service.getState();
    check("check failed (offline) → error, not up-to-date", s.status === "error" && s.error?.code === "offline" && s.error.during === "check", s);
  }
  {
    const { service, updater } = makeService();
    updater.latest = err("Cannot find latest.yml in the latest release artifacts", "ERR_UPDATER_CHANNEL_FILE_NOT_FOUND");
    await service.check({ manual: true });
    check("check: missing metadata asset → not_found error", service.getState().error?.code === "not_found", service.getState());
  }
  {
    const { service, updater } = makeService({ currentVersion: "0.8.0" });
    updater.latest = "0.7.0";
    await service.check({ manual: true });
    check("check: older published version is not an update", service.getState().status === "up-to-date");
  }

  // Download: dedupe, progress, verification before "ready".
  {
    const { service, updater } = makeService();
    await service.check({ manual: true });
    const d1 = service.download();
    const d2 = service.download();
    check("download: one download for repeated clicks", updater.downloads === 1, updater.downloads);
    check("download: indeterminate progress first", service.getState().status === "downloading" && service.getState().progress?.percent === null);
    updater.emit("download-progress", { percent: 42.5, transferred: 425, total: 1000, bytesPerSecond: 10 });
    check("download: determinate progress", service.getState().progress?.percent === 42.5);
    // Reopening Settings mid-download reads the same state (no second download).
    check("download: reopened view sees the download", service.getState().status === "downloading");
    const d3 = service.download();
    check("download: rejoining does not restart it", updater.downloads === 1 && d3 === d1);
    // Automatic checks pause while downloading.
    await service.check();
    check("check: automatic check skipped while downloading", updater.checks === 1, updater.checks);
    check("download: not ready before verification resolves", service.getState().status === "downloading");
    updater.releaseDownload!();
    await Promise.all([d1, d2]);
    check("download: verified → downloaded", service.getState().status === "downloaded", service.getState());
    await service.check();
    check("check: automatic check skipped once downloaded", updater.checks === 1);
    await service.check({ manual: true });
    check("check: manual check keeps the ready update", service.getState().status === "downloaded" && updater.checks === 2);
    await service.download();
    check("download: no second download once ready", updater.downloads === 1);
  }

  for (const [name, error, code] of [
    ["interrupted (network lost)", err("net::ERR_NETWORK_CHANGED"), "offline"],
    ["checksum mismatch", err("sha512 checksum mismatch, expected abc, got def"), "verification"],
    ["invalid signature", err("New version 0.7.0 is not signed by the application owner", "ERR_UPDATER_INVALID_SIGNATURE"), "verification"],
    ["disk full", err("ENOSPC: no space left on device, write", "ENOSPC"), "disk_full"],
    ["missing asset (404)", err("HttpError: 404 Not Found"), "not_found"],
  ] as const) {
    const { service, updater } = makeService();
    await service.check({ manual: true });
    const p = service.download();
    updater.downloadError = error;
    updater.releaseDownload!();
    await p;
    const s = service.getState();
    check(`download ${name} → error ${code}`, s.status === "error" && s.error?.code === code && s.error.during === "download", s);
    // Retry: a new download starts and can succeed.
    updater.downloadError = null;
    const retry = service.download();
    check(`download ${name}: retry starts a new download`, updater.downloads === 2);
    updater.releaseDownload!();
    await retry;
    check(`download ${name}: retry succeeds`, service.getState().status === "downloaded");
  }

  // Install: save handshake, failures keep the update.
  async function ready(opts: Partial<Record<string, unknown>> = {}) {
    const ctx = makeService(opts);
    await ctx.service.check({ manual: true });
    const p = ctx.service.download();
    ctx.updater.releaseDownload!();
    await p;
    return ctx;
  }
  {
    const { service } = makeService();
    const r = await service.install(async () => true);
    check("install: refused before the update is ready", r.ok === false && r.code === "not_ready");
  }
  {
    const { service, updater, settings } = await ready();
    let prepared = 0;
    const r = await service.install(async () => {
      prepared++;
      return "save_failed";
    });
    const s = service.getState();
    check("install: failed save → app stays, update kept", r.ok === false && s.status === "downloaded" && s.error?.code === "save_failed", s);
    check("install: failed save → no installer run", updater.installs.length === 0 && prepared === 1);
    check("install: failed save → nothing pending", !(settings().update as { pendingInstall?: unknown })?.pendingInstall);
    const again = await service.install(async () => true);
    check("install: retry after a failed save installs", again.ok === true && updater.installs.length === 1);
  }
  {
    const { service, updater, settings } = await ready();
    let release!: (v: boolean) => void;
    const first = service.install(() => new Promise<boolean>((r) => (release = r)));
    await tick();
    const second = await service.install(async () => true);
    check("install: a second click while installing is refused", second.ok === false && second.code === "busy");
    check("install: installing state while saving", service.getState().status === "installing");
    release(true);
    const r = await first;
    check("install: quitAndInstall(with progress window, relaunch) once", r.ok === true && updater.installs.length === 1 && updater.installs[0][0] === false && updater.installs[0][1] === true, updater.installs);
    const pending = (settings().update as { pendingInstall?: { version: string } })?.pendingInstall;
    check("install: pending install remembered for the relaunch", pending?.version === "0.7.0", pending);
  }
  {
    const { service, updater, aborted, settings } = await ready();
    updater.installError = err("spawn elevate.exe EACCES", "EACCES");
    const r = await service.install(async () => true);
    const s = service.getState();
    check("install: installer failure → app restarted, update kept", r.ok === false && aborted.length === 1 && s.status === "downloaded" && s.error?.during === "install", s);
    check("install: installer failure → nothing pending", !(settings().update as { pendingInstall?: unknown })?.pendingInstall);
  }
  {
    const { service, updater } = await ready({ preflight: () => "permission" });
    let prepared = false;
    const r = await service.install(async () => (prepared = true));
    check("install: read-only AppImage folder → refused before saving/quitting", r.code === "permission" && !prepared && updater.installs.length === 0);
    check("install: read-only → manual recovery offered", service.getState().error?.code === "permission" && service.getState().status === "downloaded");
  }

  // After the relaunch.
  {
    const { service, settings } = makeService({ currentVersion: "0.7.0", settings: { update: { pendingInstall: { version: "0.7.0" } } } });
    check("relaunch: installed version → success notice", service.getState().installed?.ok === true && !service.getState().error);
    check("relaunch: pending install cleared", !(settings().update as { pendingInstall?: unknown }).pendingInstall);
  }
  {
    const { service } = makeService({ currentVersion: "0.6.1", settings: { update: { pendingInstall: { version: "0.7.0" } } } });
    const s = service.getState();
    check("relaunch: cancelled elevation / failed installer → reported", s.installed?.ok === false && s.error?.code === "install_failed", s);
  }

  // Schedule: startup, every 6 h, resume when stale.
  {
    const { service, updater, timeouts, intervals, tick: advance } = makeService();
    service.start();
    check("schedule: startup check", timeouts.some((t) => t.ms > 0 && t.ms <= 30_000));
    check("schedule: every six hours", intervals.some((t) => t.ms === SIX_HOURS));
    await service.check();
    const before = updater.checks;
    service.onResume();
    await tick();
    check("resume: fresh check → no new request", updater.checks === before);
    advance(SIX_HOURS + 1);
    service.onResume();
    await new Promise((r) => setTimeout(r, 20));
    check("resume: stale check → new request", updater.checks === before + 1, updater.checks);
  }

  // Disabled (KOMPYLE_UPDATE_CHECK=false).
  {
    const { service, updater, timeouts } = makeService({ disabledReason: "preference" });
    service.start();
    await service.check({ manual: true });
    check("disabled: no request, no schedule", updater.checks === 0 && timeouts.length === 0 && service.getState().status === "disabled");
  }

  // External mode (unsigned macOS, Linux outside an AppImage): GitHub API.
  const release = (over: Record<string, unknown> = {}) => ({
    tag_name: "v0.7.0",
    draft: false,
    prerelease: false,
    published_at: "2026-12-05T00:00:00Z",
    assets: [
      { name: "Kompyle-Setup-0.7.0.exe" },
      { name: "Kompyle-0.7.0-mac-arm64.dmg" },
      { name: "Kompyle-0.7.0-mac-x64.dmg" },
      { name: "Kompyle-0.7.0-linux-x86_64.AppImage" },
    ],
    ...over,
  });
  for (const [arch, file] of [["arm64", "arm64"], ["x64", "x64"]]) {
    const { service } = makeService({
      mode: "external",
      noUpdater: true,
      platform: "darwin",
      arch,
      fetchJson: (u: string) => (new URL(u).origin === "https://api.github.com" ? release({ assets: [{ name: `Kompyle-0.7.0-mac-${file}.dmg` }] }) : NOTES),
    });
    await service.check({ manual: true });
    check(`external mac ${arch}: its own DMG → available`, service.getState().status === "available");
    const d = await service.download();
    check(`external mac ${arch}: no in-app download`, d.status === "available");
  }
  {
    const { service } = makeService({
      mode: "external",
      noUpdater: true,
      platform: "darwin",
      arch: "arm64",
      fetchJson: (u: string) => (new URL(u).origin === "https://api.github.com" ? release({ assets: [{ name: "Kompyle-0.7.0-mac-x64.dmg" }] }) : NOTES),
    });
    await service.check({ manual: true });
    check("external mac arm64: x64-only release is not offered", service.getState().status === "up-to-date");
  }
  for (const over of [{ draft: true }, { prerelease: true }]) {
    const { service } = makeService({ mode: "external", noUpdater: true, platform: "linux", fetchJson: () => release(over) });
    await service.check({ manual: true });
    check(`external: ${Object.keys(over)[0]} release ignored (never up-to-date by mistake)`, service.getState().status === "error", service.getState());
  }

  check("classify: unknown stays unknown", classifyError(new Error("boom")) === "unknown");
  check("compare: 0.10.0 > 0.9.9", compareVersions("0.10.0", "0.9.9") === 1);
  check("compare: prerelease < release", compareVersions("0.7.0-beta.1", "0.7.0") === -1);
}

// ── Asset validator ─────────────────────────────────────────────────────────

async function assets() {
  const { checkRelease, parseUpdateYaml } = (await import(pathToFileURL(path.join(process.cwd(), "scripts", "check-update-assets.mjs")).href)) as {
    checkRelease: (dir: string, version: string, platforms?: string[]) => Promise<{ errors: string[]; assets: string[] }>;
    parseUpdateYaml: (t: string) => Record<string, unknown>;
  };
  const sha = (b: Buffer) => createHash("sha512").update(b).digest("base64");
  const v = "0.7.0";

  function release(mutate?: (files: Map<string, Buffer>, ymls: Record<string, string>) => void) {
    const dir = mkdtempSync(path.join(os.tmpdir(), "kompyle-assets-"));
    const files = new Map<string, Buffer>([
      [`Kompyle-${v}-classic-x64.exe`, Buffer.from("windows installer")],
      [`Kompyle-${v}-classic-x64.exe.blockmap`, Buffer.from("bm")],
      [`Kompyle-${v}-mac-arm64.zip`, Buffer.from("mac arm64 zip")],
      [`Kompyle-${v}-mac-arm64.zip.blockmap`, Buffer.from("bm")],
      [`Kompyle-${v}-mac-x64.zip`, Buffer.from("mac x64 zip!")],
      [`Kompyle-${v}-mac-x64.zip.blockmap`, Buffer.from("bm")],
      [`Kompyle-${v}-linux-x86_64.AppImage`, Buffer.from("appimage")],
    ]);
    const entry = (name: string) => `  - url: ${name}\n    sha512: ${sha(files.get(name)!)}\n    size: ${files.get(name)!.length}\n`;
    const head = (name: string) => `path: ${name}\nsha512: ${sha(files.get(name)!)}\nreleaseDate: '2026-12-05T00:00:00.000Z'\n`;
    const ymls: Record<string, string> = {
      "latest.yml": `version: ${v}\nfiles:\n${entry(`Kompyle-${v}-classic-x64.exe`)}${head(`Kompyle-${v}-classic-x64.exe`)}`,
      "latest-mac.yml": `version: ${v}\nfiles:\n${entry(`Kompyle-${v}-mac-arm64.zip`)}${entry(`Kompyle-${v}-mac-x64.zip`)}${head(`Kompyle-${v}-mac-arm64.zip`)}`,
      "latest-linux.yml": `version: ${v}\nfiles:\n${entry(`Kompyle-${v}-linux-x86_64.AppImage`)}${head(`Kompyle-${v}-linux-x86_64.AppImage`)}`,
    };
    mutate?.(files, ymls);
    for (const [name, buf] of files) writeFileSync(path.join(dir, name), buf);
    for (const [name, text] of Object.entries(ymls)) writeFileSync(path.join(dir, name), text);
    return dir;
  }

  async function run(name: string, expectOk: boolean, mutate?: Parameters<typeof release>[0], match?: RegExp) {
    const dir = release(mutate);
    try {
      const { errors, assets } = await checkRelease(dir, v);
      if (expectOk) {
        check(`assets: ${name}`, errors.length === 0, errors);
        check(`assets: ${name} lists every update file`, assets.length === 10, assets);
      } else check(`assets: ${name} rejected`, errors.length > 0 && (!match || errors.some((e) => match.test(e))), errors);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  await run("valid release", true);
  // electron-builder also lists the DMGs in latest-mac.yml (seen on the v0.7.0 tag run).
  await run("mac metadata that also lists the DMGs", true, (f, y) => {
    const dmg = (arch: string) => {
      const b = Buffer.from(`dmg ${arch}`);
      f.set(`Kompyle-${v}-mac-${arch}.dmg`, b);
      return `  - url: Kompyle-${v}-mac-${arch}.dmg\n    sha512: ${sha(b)}\n    size: ${b.length}\n`;
    };
    y["latest-mac.yml"] = y["latest-mac.yml"].replace("files:\n", `files:\n${dmg("x64")}${dmg("arm64")}`);
  });
  await run(
    "a listed DMG with a wrong checksum",
    false,
    (f, y) => {
      f.set(`Kompyle-${v}-mac-x64.dmg`, Buffer.from("dmg x64"));
      y["latest-mac.yml"] = y["latest-mac.yml"].replace("files:\n", `files:\n  - url: Kompyle-${v}-mac-x64.dmg\n    sha512: AAAA\n    size: 7\n`);
    },
    /SHA-512/,
  );
  await run(
    "a stray file in a manifest",
    false,
    (f, y) => {
      f.set("Other.zip", Buffer.from("x"));
      y["latest-mac.yml"] = y["latest-mac.yml"].replace("files:\n", `files:\n  - url: Other.zip\n    sha512: ${sha(Buffer.from("x"))}\n    size: 1\n`);
    },
    /expected/,
  );
  await run("version mismatch", false, (_f, y) => (y["latest.yml"] = y["latest.yml"].replace(`version: ${v}`, "version: 0.6.9")), /version/);
  await run("missing referenced file", false, (f) => f.delete(`Kompyle-${v}-mac-x64.zip`), /missing/);
  await run("wrong size", false, (f) => f.set(`Kompyle-${v}-classic-x64.exe`, Buffer.from("windows installer, but longer")), /size/);
  await run("wrong checksum", false, (f) => f.set(`Kompyle-${v}-linux-x86_64.AppImage`, Buffer.from("APPIMAGE")), /SHA-512/);
  await run("missing manifest", false, (_f, y) => delete y["latest-linux.yml"], /latest-linux.yml: missing/);
  await run("missing blockmap", false, (f) => f.delete(`Kompyle-${v}-classic-x64.exe.blockmap`), /blockmap/);
  await run(
    "mac metadata with one architecture only (overwritten by the other build)",
    false,
    (_f, y) => (y["latest-mac.yml"] = y["latest-mac.yml"].replace(/  - url: Kompyle-0\.7\.0-mac-x64\.zip\n.*\n.*\n/, "")),
    /expected/,
  );
  await run(
    "mac arm64 entry pointing to the x64 zip",
    false,
    (_f, y) => (y["latest-mac.yml"] = y["latest-mac.yml"].replace(`url: Kompyle-${v}-mac-arm64.zip`, `url: Kompyle-${v}-mac-x64.zip`)),
  );
  await run("path traversal in a file name", false, (_f, y) => (y["latest.yml"] = y["latest.yml"].replace(`url: Kompyle`, "url: ../Kompyle")), /unsafe/);

  const parsed = parseUpdateYaml("version: 1.2.3\nfiles:\n  - url: a.exe\n    sha512: x==\n    size: 12\nreleaseDate: '2026-01-01'\n");
  check("yaml: parses electron-builder metadata", parsed.version === "1.2.3" && (parsed.files as { size: number }[])[0].size === 12 && parsed.releaseDate === "2026-01-01", parsed);
}

// ── Banner memory ───────────────────────────────────────────────────────────

async function bannerMemory() {
  const store = new Map<string, string>();
  (globalThis as { window?: unknown }).window = {
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, val: string) => void store.set(k, val) },
  };
  const m = await import("../src/hooks/use-desktop-update");
  check("banner: not dismissed at first", !m.availableDismissed("0.7.0"));
  m.dismissAvailable("0.7.0");
  check("banner: dismissed for that version", m.availableDismissed("0.7.0"));
  check("banner: a newer version shows again", !m.availableDismissed("0.8.0"));
  m.markReadySeen("0.7.0");
  check("banner: 'Later' remembered for that version", m.readySeen("0.7.0") && !m.readySeen("0.8.0"));
  check("banner: no bridge on the web", m.desktopUpdates() === null);
}

async function main() {
  await stateMachine();
  await assets();
  await bannerMemory();
  console.log(`${passed} checks passed${failures ? `, ${failures} failed` : ""}.`);
  process.exit(failures ? 1 : 0);
}

void main();

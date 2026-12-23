// Kompyle desktop — Electron shell around the Next.js "standalone" server.
//
// 1. Starts the bundled server (`server.js`) with Electron's own Node runtime,
//    on 127.0.0.1 only, with the embedded database (PGlite) stored in the
//    user's app-data folder. No Docker, no PostgreSQL, no Node install needed.
// 2. Shows the animated launch screen (splash.html), then the app window,
//    once it is fully loaded. External links open in the default browser.

const { app, BrowserWindow, Menu, Notification, Tray, dialog, ipcMain, nativeImage, nativeTheme, net: electronNet, powerMonitor, safeStorage, screen, shell } = require("electron");
const { createUpdateService, canWrite } = require("./updater.cjs");
const { createKeyVault } = require("./key-vault.cjs");
const { global: shortcuts, canvas: canvasShortcuts } = require("./shortcuts.json");
const { spawn } = require("child_process");
const fs = require("fs");
const http = require("http");
const net = require("net");
const path = require("path");

const DEFAULT_PORT = 47310;
// Development only, ignored in the packaged app: load a running `next dev`
// (KOMPYLE_DEV_URL=http://localhost:3000) instead of starting .next/standalone.
const DEV_URL = !app.isPackaged && process.env.KOMPYLE_DEV_URL ? new URL(process.env.KOMPYLE_DEV_URL).origin : null;
const START_TIMEOUT_MS = 90_000;

// Texts of the desktop shell (locales/<lang>.json › shell; the app itself is
// translated by next-intl), and the options the installer can pass.
const LOCALES = {
  en: require("./locales/en.json"),
  fr: require("./locales/fr.json"),
};
const LAUNCH = require("./launch-options.json");
const START_IDS = new Set(LAUNCH.starts.map((s) => s.id));

/** Shell texts in the app's language if known, else the system's, else English. */
function shellText(language) {
  const pick = [language, app.getLocale().slice(0, 2), "en"].find((code) => code && LOCALES[code]);
  return LOCALES[pick].shell;
}

/** `--start=<id>` from the installer ("Get started" choice), if it is a known one. */
function startArg(argv) {
  const value = argv.find((a) => a.startsWith("--start="))?.slice("--start=".length);
  return START_IDS.has(value) ? value : null;
}

/**
 * First URL of the app. The installer may leave a `pendingLanguage` (its "App
 * language" choice): the app opens once on /<lang>, and next-intl then keeps the
 * user's own choice in its cookie. The choice is consumed so it never overrides
 * a language picked later in the app.
 */
function firstUrl(origin, argv) {
  const settings = readSettings();
  const language = LAUNCH.appLanguages.includes(settings.pendingLanguage) ? settings.pendingLanguage : null;
  if ("pendingLanguage" in settings) {
    delete settings.pendingLanguage;
    writeSettings(settings);
  }
  const url = new URL(language ? `/${language}` : "/", origin);
  const start = startArg(argv);
  if (start) url.searchParams.set("start", start);
  return { url: url.toString(), language };
}

let serverProcess = null;
let mainWindow = null;
let reminderTray = null;
let quitting = false;

if (process.platform === "win32") {
  app.setAppUserModelId(app.getName() === "Kompyle Update Test" ? "app.kompyle.desktop.test" : "app.kompyle.desktop");
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function reminderTick() {
  if (reminderTray && mainWindow && !mainWindow.webContents.isCrashed()) {
    mainWindow.webContents.send("kompyle:reminder-tick");
  }
}

ipcMain.handle("kompyle:background-reminders", (event, enabled, language) => {
  if (!fromAppPage(event)) return false;
  if (!enabled || !Notification.isSupported()) {
    const wasRunning = !!reminderTray;
    reminderTray?.destroy();
    reminderTray = null;
    if (wasRunning && !mainWindow.isVisible() && !mainWindow.isMinimized()) showMainWindow();
    return false;
  }
  try {
    if (!reminderTray) {
      const icon = nativeImage.createFromPath(path.join(__dirname, "build", "icon.png"));
      reminderTray = new Tray(icon.resize({ width: process.platform === "darwin" ? 18 : 24 }));
      reminderTray.setToolTip(app.getName());
      reminderTray.on("click", showMainWindow);
    }
    const t = shellText(language);
    reminderTray.setContextMenu(Menu.buildFromTemplate([
      { label: t.openApp, click: showMainWindow },
      { label: t.quit, click: () => app.quit() },
    ]));
    return true;
  } catch (error) {
    reminderTray?.destroy();
    reminderTray = null;
    console.error(error);
    return false;
  }
});

ipcMain.on("kompyle:notify", (event, title, body) => {
  if (!fromAppPage(event) || !Notification.isSupported() || typeof title !== "string" || typeof body !== "string") return;
  const notification = new Notification({ title: title.slice(0, 150), body: body.slice(0, 500) });
  notification.on("click", () => {
    showMainWindow();
    mainWindow?.webContents.send("kompyle:open-reminders");
  });
  notification.on("failed", (_event, error) => console.error(error));
  notification.show();
});
/** Origin of the local server ("http://127.0.0.1:<port>"): the only page allowed to drive updates. */
let appOrigin = null;
let updates = null;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", showMainWindow);
  app.on("activate", showMainWindow);
  app.whenReady().then(start);
}

function serverDir() {
  return app.isPackaged
    ? path.join(process.resourcesPath, "server")
    : path.join(__dirname, "..", ".next", "standalone");
}

// The port must stay the same between launches: the browser storage (preferences,
// chats) is tied to the origin, port included.
function settingsFile() {
  return path.join(app.getPath("userData"), "desktop-settings.json");
}

function readSettings() {
  try {
    return JSON.parse(fs.readFileSync(settingsFile(), "utf-8"));
  } catch {
    return {};
  }
}

function writeSettings(settings) {
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
}

function isPortFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once("error", () => resolve(false));
    srv.once("listening", () => srv.close(() => resolve(true)));
    srv.listen(port, "127.0.0.1");
  });
}

function randomFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

async function pickPort() {
  const settings = readSettings();
  const preferred = settings.port || DEFAULT_PORT;
  if (await isPortFree(preferred)) return preferred;
  const port = await randomFreePort();
  writeSettings({ ...settings, port });
  return port;
}

function waitForServer(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const req = http.get(url, (res) => {
        res.resume();
        resolve();
      });
      req.on("error", () => {
        if (Date.now() > deadline) reject(new Error("timeout"));
        else setTimeout(attempt, 300);
      });
      req.setTimeout(2000, () => req.destroy());
    };
    attempt();
  });
}

function startServer(port, logFile) {
  const dir = serverDir();
  const env = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: "1",
    NODE_ENV: "production",
    NEXT_TELEMETRY_DISABLED: "1",
    PORT: String(port),
    HOSTNAME: "127.0.0.1",
    KOMPYLE_DATA_DIR: dataDir(),
    KOMPYLE_DESKTOP: "1",
  };
  // Always use the embedded database in the desktop app.
  delete env.DATABASE_URL;

  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  const log = fs.createWriteStream(logFile, { flags: "w" });

  const child = spawn(process.execPath, [path.join(dir, "server.js")], {
    cwd: dir,
    env,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.pipe(log);
  child.stderr.pipe(log);
  child.on("exit", (code) => {
    log.write(`\n[desktop] server exited with code ${code}\n`);
    serverProcess = null;
  });
  return child;
}

function openExternal(url) {
  if (/^https?:\/\//i.test(url) || /^mailto:/i.test(url)) shell.openExternal(url);
}

// ── Window chrome ────────────────────────────────────────────────────────────
// Desktop-first: the native title bar is hidden and the app's own header IS the
// title bar (draggable, see .app-titlebar in src/app/globals.css). The window
// buttons stay native on every system: traffic lights on macOS, the caption
// overlay on Windows (Snap Layouts, hover states) and Linux, painted in the
// title bar color and dimmed with the page when a modal dialog is open.

const TITLEBAR_HEIGHT = 44; // = the title bar height (h-11) in src/components/Header.tsx
// Window chrome colors = --chrome / --foreground in src/app/globals.css;
// scrim = the opacity of --overlay, the backdrop of modal dialogs.
const THEMES = require("./chrome.json");
const IS_MAC = process.platform === "darwin";
const SPLASH_MIN_MS = 1900; // the logo sequence plays in full

const dataDir = () => path.join(app.getPath("userData"), "data");
const logsDir = () => path.join(app.getPath("userData"), "logs");

function createSplash() {
  const splash = new BrowserWindow({
    width: 440,
    height: 280,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    show: false,
    center: true,
    title: "Kompyle",
    icon: path.join(__dirname, "build", "icon.png"),
    webPreferences: { contextIsolation: true, sandbox: true },
  });
  splash.loadFile(path.join(__dirname, "splash.html"));
  splash.once("ready-to-show", () => splash.show());
  return splash;
}

/** Last size and position of the window, if it is still on a connected screen. */
function savedBounds() {
  const saved = readSettings().window;
  if (!saved || !Number.isFinite(saved.width) || !Number.isFinite(saved.height)) return null;
  const area = screen.getDisplayMatching(saved).workArea;
  const visible =
    saved.x < area.x + area.width - 80 && saved.x + saved.width > area.x + 80 &&
    saved.y >= area.y - 10 && saved.y < area.y + area.height - 80;
  return visible ? saved : null;
}

function rememberBounds(win) {
  if (win.isDestroyed() || win.isMinimized()) return;
  writeSettings({ ...readSettings(), window: { ...win.getNormalBounds(), maximized: win.isMaximized() } });
}

function createMainWindow() {
  const theme = nativeTheme.shouldUseDarkColors ? THEMES.dark : THEMES.light;
  const primary = screen.getPrimaryDisplay();
  const saved = savedBounds();
  const area = (saved ? screen.getDisplayMatching(saved) : primary).workArea;
  const minWidth = Math.min(640, area.width);
  const minHeight = Math.min(420, area.height);
  const width = Math.max(minWidth, Math.min(area.width, saved?.width ?? Math.min(1440, area.width - 80)));
  const height = Math.max(minHeight, Math.min(area.height, saved?.height ?? Math.min(920, area.height - 60)));
  const win = new BrowserWindow({
    ...(saved
      ? { x: Math.max(area.x, Math.min(saved.x, area.x + area.width - width)), y: Math.max(area.y, Math.min(saved.y, area.y + area.height - height)) }
      : { center: true }),
    width, height,
    minWidth,
    minHeight,
    title: "Kompyle",
    icon: path.join(__dirname, "build", "icon.png"),
    show: false,
    backgroundColor: theme.color,
    titleBarStyle: "hidden",
    autoHideMenuBar: !IS_MAC,
    // Native window controls: traffic lights on macOS, caption overlay on Windows
    // (Snap Layouts on hover of Maximize, system menu, accessibility) and Linux.
    ...(IS_MAC
      ? { trafficLightPosition: { x: 14, y: 13 } }
      : { titleBarOverlay: overlayColors(theme, false) }),
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      preload: path.join(__dirname, "preload.cjs"),
      spellcheck: true,
    },
  });
  win.on("page-title-updated", (event) => event.preventDefault());
  if (saved?.maximized) win.once("show", () => win.maximize());
  // Closing with edits that are not saved yet: the page is asked to save them
  // first. The window closes only once the save is CONFIRMED, or when the user
  // explicitly chooses to close without it.
  let unsaved = false;
  let closing = false;
  let forceClose = false;
  win.__setUnsaved = (value) => {
    unsaved = !!value;
  };
  // "Restart and update": the work was saved (confirmed by the page) just before.
  win.__allowClose = () => {
    forceClose = true;
  };
  let boundsTimer;
  const queueBoundsSave = () => {
    clearTimeout(boundsTimer);
    boundsTimer = setTimeout(() => rememberBounds(win), 350);
  };
  win.on("resize", queueBoundsSave);
  win.on("move", queueBoundsSave);
  win.on("closed", () => clearTimeout(boundsTimer));
  win.on("close", (event) => {
    clearTimeout(boundsTimer);
    rememberBounds(win);
    if (forceClose || win.webContents.isCrashed()) return;
    if (reminderTray && !quitting && !unsaved) {
      event.preventDefault();
      win.hide();
      return;
    }
    if (!unsaved) return;
    event.preventDefault();
    if (closing) return;
    closing = true;
    requestSave(win).then(async (saved) => {
      if (win.isDestroyed()) return;
      let close = saved;
      if (!saved) {
        const t = shellText(appLanguage(win));
        const { response } = await dialog.showMessageBox(win, {
          type: "warning",
          buttons: [t.keepOpen, t.closeAnyway],
          defaultId: 0,
          cancelId: 0,
          noLink: true,
          title: t.unsavedTitle,
          message: t.unsavedTitle,
          detail: t.unsavedBody,
        });
        close = response === 1;
      }
      closing = false;
      if (!close) {
        quitting = false;
        showMainWindow();
      } else if (saved && reminderTray && !quitting) {
        win.hide();
      } else if (!win.isDestroyed()) {
        forceClose = true;
        win.close();
      }
    });
  });

  // The page stopped (crash, out of memory): offer to reload it. Saved CVs are
  // in the database; edits not saved yet are lost with the page.
  win.webContents.on("render-process-gone", async (_event, details) => {
    if (details.reason === "clean-exit" || win.isDestroyed()) return;
    unsaved = false;
    const t = shellText(appLanguage(win));
    const { response } = await dialog.showMessageBox(win, {
      type: "error",
      buttons: [t.reload, t.quit],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
      title: t.crashedTitle,
      message: t.crashedTitle,
      detail: t.crashedBody,
    });
    if (win.isDestroyed()) return;
    if (response === 0) win.webContents.reload();
    else {
      forceClose = true;
      win.close();
    }
  });

  // Copy / paste on text fields, like any desktop app (Chromium shows none).
  win.webContents.on("context-menu", (_event, params) => {
    if (!params.isEditable && !params.selectionText) return;
    const t = shellText(appLanguage(win));
    const items = [
      ...params.dictionarySuggestions.slice(0, 4).map((word) => ({
        label: word,
        click: () => win.webContents.replaceMisspelling(word),
      })),
      ...(params.dictionarySuggestions.length ? [{ type: "separator" }] : []),
      ...(params.isEditable ? [{ role: "cut", label: t.cut, enabled: params.editFlags.canCut }] : []),
      { role: "copy", label: t.copy, enabled: params.editFlags.canCopy },
      ...(params.isEditable ? [{ role: "paste", label: t.paste, enabled: params.editFlags.canPaste }] : []),
      { type: "separator" },
      { role: "selectAll", label: t.selectAll },
    ];
    Menu.buildFromTemplate(items).popup({ window: win });
  });

  // Exports (PDF, Word…) use the system "Save as" dialog. The page is told the
  // real outcome: written (with where, to offer "Show in folder"), cancelled
  // in the dialog, or interrupted while writing the file.
  win.webContents.session.on("will-download", (_event, item) => {
    item.once("done", (_e, state) => {
      if (win.isDestroyed()) return;
      const savePath = item.getSavePath();
      const filename = path.basename(savePath || item.getFilename());
      if (state === "completed") {
        exportedFiles.add(savePath);
        win.webContents.send("kompyle:download-done", { path: savePath, filename });
      } else {
        // No save path: the user closed the "Save as" dialog.
        const outcome = state === "cancelled" && !savePath ? "cancelled" : "interrupted";
        win.webContents.send("kompyle:download-failed", { filename, state: outcome });
      }
    });
  });
  return win;
}

/** Language of the page shown (the app's own choice, from its URL: /fr/…, /en/…). */
function appLanguage(win) {
  try {
    return new URL(win.webContents.getURL()).pathname.split("/")[1] || null;
  } catch {
    return null;
  }
}

/** Files exported in this session: the only ones "Show in folder" may reveal. */
const exportedFiles = new Set();

let menuLanguage = null;
function setApplicationMenu(language) {
  const locale = typeof language === "string" && Object.hasOwn(LOCALES, language) ? language : app.getLocale().slice(0, 2);
  if (locale === menuLanguage) return;
  menuLanguage = locale;
  const menu = shellText(locale).menu;
  const accelerator = (binding) => binding?.replace("Primary", "CommandOrControl");
  const command = (id) => ({
    label: menu[id],
    ...(shortcuts[id] ? { accelerator: accelerator(shortcuts[id]) } : {}),
    click: (_item, window) => {
      if (window === mainWindow && !window.isDestroyed()) window.webContents.send("kompyle:command", id);
    },
  });
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(IS_MAC ? [{
        label: app.name,
        submenu: [{ role: "about" }, command("settings"), { type: "separator" },
          { role: "services" }, { type: "separator" }, { role: "hide" }, { role: "hideOthers" }, { role: "unhide" },
          { type: "separator" }, { role: "quit" }],
      }] : []),
      {
        label: menu.file,
        submenu: [command("import"), command("library"), { type: "separator" },
          command("save"), command("export"), { type: "separator" }, { role: "close" }],
      },
      {
        role: "editMenu",
        label: menu.edit,
        submenu: [{ role: "undo" }, { role: "redo", accelerator: accelerator(canvasShortcuts.redo[process.platform]) },
          { type: "separator" }, { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }],
      },
      {
        role: "viewMenu",
        label: menu.view,
        submenu: [
          command("commands"), { type: "separator" }, command("viewHome"), command("viewCV"), command("viewLetter"), command("viewATS"), command("viewApplications"),
          { type: "separator" }, command("togglePanel"), command("cyclePanes"),
          { type: "separator" },
          // Primary+0 fits the CV canvas. Whole-window zoom can still be reset from this menu.
          { role: "resetZoom", accelerator: "CommandOrControl+Shift+0" },
          { role: "zoomIn", accelerator: "CmdOrCtrl+=" },
          { role: "zoomOut" },
          { type: "separator" },
          { role: "togglefullscreen" },
          ...(app.isPackaged ? [] : [{ role: "toggleDevTools" }]),
        ],
      },
      ...(IS_MAC ? [{ role: "windowMenu", label: menu.window }] : []),
      {
        role: "help",
        label: menu.help,
        submenu: [command("tour"), ...(!IS_MAC ? [command("settings")] : [])],
      },
    ]),
  );
}

ipcMain.on("kompyle:theme", (event, { dark, oled }) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win && !win.isDestroyed()) {
    win.__dark = !!dark;
    win.__oled = !!oled;
    syncWindowAppearance(win);
  }
});

/** Darkens a #rrggbb color as a black backdrop of the given opacity would. */
function dim(hex, opacity) {
  const channels = [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - opacity)));
  return "#" + channels.map((c) => c.toString(16).padStart(2, "0")).join("");
}

/** Caption overlay colors (Windows, Linux). Always opaque: a translucent
 *  overlay hides the hover and pressed states of the native buttons. */
function overlayColors(theme, scrim) {
  const opacity = scrim ? theme.scrim : 0;
  return { color: dim(theme.color, opacity), symbolColor: dim(theme.symbolColor, opacity), height: TITLEBAR_HEIGHT };
}

function syncWindowAppearance(win) {
  const dark = win.__dark ?? nativeTheme.shouldUseDarkColors;
  const theme = dark ? (win.__oled ? THEMES.oled : THEMES.dark) : THEMES.light;
  // Vibrancy on macOS only: the native buttons sit on the page there. Windows
  // keeps an opaque title bar so the caption buttons match it exactly.
  const material = IS_MAC && win.__materials && !nativeTheme.shouldUseHighContrastColors;
  if (IS_MAC) win.setVibrancy(material ? "titlebar" : null);
  win.setBackgroundColor(material ? "#00000000" : theme.color);
  if (!IS_MAC) win.setTitleBarOverlay(overlayColors(theme, win.__scrim));
  return !!material;
}

// A modal dialog dims the page, title bar included: the caption overlay follows.
ipcMain.on("kompyle:scrim", (event, open) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || win.isDestroyed() || win.__scrim === !!open) return;
  win.__scrim = !!open;
  syncWindowAppearance(win);
});

ipcMain.handle("kompyle:materials", (event, enabled) => {
  if (!fromAppPage(event)) return false;
  mainWindow.__materials = enabled === true && IS_MAC;
  return syncWindowAppearance(mainWindow);
});

ipcMain.on("kompyle:document-title", (event, title, locale) => {
  if (!fromAppPage(event)) return;
  const name = typeof title === "string" ? title.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 180) : "";
  mainWindow.setTitle(name ? `${name} — Kompyle` : "Kompyle");
  if (typeof locale === "string" && Object.hasOwn(LOCALES, locale)) setApplicationMenu(locale);
});

ipcMain.handle("kompyle:info", () => ({ version: app.getVersion(), dataDir: dataDir(), logsDir: logsDir() }));
ipcMain.handle("kompyle:open-data-folder", () => shell.openPath(dataDir()).then(() => undefined));
ipcMain.handle("kompyle:open-logs-folder", () => shell.openPath(logsDir()).then(() => undefined));
ipcMain.handle("kompyle:show-in-folder", (_event, filePath) => {
  if (!exportedFiles.has(filePath) || !fs.existsSync(filePath)) return false;
  shell.showItemInFolder(filePath);
  return true;
});

// Unsaved edits reported by the page (see the "close" handler).
ipcMain.on("kompyle:unsaved", (event, value) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win && typeof win.__setUnsaved === "function") {
    win.__setUnsaved(value);
    if (IS_MAC) win.setDocumentEdited(!!value);
  }
});

/** Asks the page to save its pending edits; resolves true once it confirms. */
function requestSave(win) {
  return new Promise((resolve) => {
    const id = Math.random().toString(36).slice(2);
    const timer = setTimeout(() => finish(false), SAVE_ON_CLOSE_TIMEOUT_MS);
    function onReply(event, reply) {
      if (event.sender !== win.webContents || reply?.id !== id) return;
      finish(reply.saved === true);
    }
    function finish(saved) {
      clearTimeout(timer);
      ipcMain.removeListener("kompyle:save-reply", onReply);
      resolve(saved);
    }
    ipcMain.on("kompyle:save-reply", onReply);
    win.webContents.send("kompyle:save-request", { id });
  });
}

const SAVE_ON_CLOSE_TIMEOUT_MS = 10_000;

// ── In-app updates (see updater.cjs) ─────────────────────────────────────────

const PKG = require("./package.json");
const REPOSITORY = "omarouertani/Kompyle";

/** Appends updater lines to logs/updater.log (no user data is ever logged). */
function updaterLog() {
  const file = () => path.join(logsDir(), "updater.log");
  const write = (level, args) => {
    try {
      fs.mkdirSync(logsDir(), { recursive: true });
      fs.appendFileSync(file(), `${new Date().toISOString()} ${level} ${args.map((a) => (a instanceof Error ? a.message : String(a))).join(" ")}\n`);
    } catch {
      /* logging must never break updates */
    }
  };
  return { info: (...a) => write("info", a), warn: (...a) => write("warn", a), error: (...a) => write("error", a), debug: () => {} };
}

/**
 * Test or mirror source: KOMPYLE_DESKTOP_UPDATE_FEED=<folder URL> holding
 * latest*.yml, the installers and release.json (electron-updater "generic"
 * provider). HTTPS only, or http on this computer (loopback) for tests.
 */
function updateFeedOverride() {
  const raw = process.env.KOMPYLE_DESKTOP_UPDATE_FEED;
  if (!raw) return null;
  try {
    const url = new URL(raw);
    const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
    if (url.protocol === "https:" || (url.protocol === "http:" && loopback)) return url.toString();
  } catch {
    /* ignored below */
  }
  return null;
}

/** File or folder an update replaces: the install folder (Windows), the AppImage, the .app. */
function installTarget() {
  if (process.platform === "linux") return process.env.APPIMAGE ? path.dirname(process.env.APPIMAGE) : null;
  if (process.platform === "darwin") return path.resolve(process.execPath, "..", "..", "..", "..");
  return path.dirname(process.execPath);
}

function createUpdates() {
  const feed = updateFeedOverride();
  const platform = process.platform;
  let disabledReason = null;
  if (process.env.KOMPYLE_UPDATE_CHECK === "false") disabledReason = "preference";
  else if (!app.isPackaged && !feed) disabledReason = "unpackaged";

  // In-app install where it can be verified and carried out; elsewhere the
  // update is still found, and "Download" opens the release page.
  const inApp =
    platform === "win32" ? true
      : platform === "darwin" ? PKG.kompyleUpdates?.macInApp === true
        : platform === "linux" ? !!process.env.APPIMAGE
          : false;

  let autoUpdater = null;
  if (!disabledReason && inApp) {
    autoUpdater = require("electron-updater").autoUpdater;
    autoUpdater.logger = updaterLog();
    if (feed) {
      autoUpdater.setFeedURL({ provider: "generic", url: feed });
      if (!app.isPackaged) autoUpdater.forceDevUpdateConfig = true;
    }
  }

  return createUpdateService({
    autoUpdater,
    currentVersion: app.getVersion(),
    mode: inApp ? "in-app" : "external",
    disabledReason,
    repository: REPOSITORY,
    notesBaseUrl: feed,
    fetchJson: async (url) => {
      const res = await electronNet.fetch(url, { headers: { Accept: "application/json", "User-Agent": "Kompyle-Desktop" } });
      if (!res.ok) {
        const err = new Error(`HttpError: ${res.status}`);
        err.code = res.status === 404 ? "ERR_UPDATER_LATEST_VERSION_NOT_FOUND" : undefined;
        throw err;
      }
      return res.json();
    },
    store: { read: readSettings, write: writeSettings },
    log: updaterLog(),
    installTarget,
    // An AppImage in a read-only folder cannot be replaced: say so before
    // saving and quitting (manual download instead).
    preflight: () => (platform === "linux" && process.env.APPIMAGE && !canWrite(path.dirname(process.env.APPIMAGE)) ? "permission" : null),
    onInstallAborted: () => {
      // The server was stopped for the install, which did not start: bring it back.
      if (!serverProcess && !DEV_URL && appOrigin && mainWindow) {
        serverProcess = startServer(Number(new URL(appOrigin).port), path.join(logsDir(), "server.log"));
        waitForServer(appOrigin, START_TIMEOUT_MS).then(() => mainWindow?.webContents.reload(), () => {});
      }
    },
  });
}

/** Only the app's own page (local server origin) may use the update API. */
function fromAppPage(event) {
  const url = event.senderFrame?.url ?? "";
  return !!appOrigin && url.startsWith(appOrigin) && mainWindow && event.sender === mainWindow.webContents;
}

ipcMain.handle("kompyle:update-state", (event) => (fromAppPage(event) && updates ? updates.getState() : null));
ipcMain.handle("kompyle:update-check", (event) => (fromAppPage(event) && updates ? updates.check({ manual: true }) : null));
ipcMain.handle("kompyle:update-download", (event) => {
  if (!fromAppPage(event) || !updates) return null;
  void updates.download();
  return updates.getState();
});
ipcMain.handle("kompyle:update-open-page", (event) => {
  if (!fromAppPage(event) || !updates) return false;
  shell.openExternal(updates.releasePageUrl());
  return true;
});
ipcMain.handle("kompyle:update-install", async (event) => {
  if (!fromAppPage(event) || !updates) return { ok: false, code: "unsupported" };
  const win = mainWindow;
  return updates.install(async () => {
    // 1. The page saves pending edits and confirms (same handshake as closing).
    if (win && !win.isDestroyed() && !win.webContents.isCrashed()) {
      const saved = await requestSave(win);
      if (!saved) return "save_failed";
      win.__allowClose?.();
    }
    // 2. The local server stops before its files are replaced.
    await stopServerAndWait();
    return true;
  });
});

let keyVault = null;
const vault = () => keyVault ??= createKeyVault({ file: path.join(app.getPath("userData"), "ai-keys.json"), safeStorage });

/** Keys only go to the main frame of the app's own page, on its exact origin. */
function fromMainFrame(event) {
  const frame = event.senderFrame;
  return !!frame && !!mainWindow && frame === mainWindow.webContents.mainFrame && URL.parse(frame.url)?.origin === appOrigin;
}

ipcMain.handle("kompyle:keys-load", (event) => (fromMainFrame(event) ? vault().load() : null));
ipcMain.handle("kompyle:keys-save", (event, id, value) => (fromMainFrame(event) ? vault().save(id, value) : false));

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function start() {
  setApplicationMenu();
  const splash = createSplash();
  const splashShownAt = Date.now();
  mainWindow = createMainWindow();
  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  const port = DEV_URL ? null : await pickPort();
  const origin = DEV_URL ?? `http://127.0.0.1:${port}`;
  appOrigin = origin;

  updates = createUpdates();
  updates.subscribe((state) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("kompyle:update-changed", state);
  });
  powerMonitor.on("resume", () => {
    updates.onResume();
    reminderTick();
  });
  setInterval(reminderTick, 30_000).unref();
  const logFile = path.join(logsDir(), "server.log");
  if (!DEV_URL) serverProcess = startServer(port, logFile);

  // Links to other sites open in the user's browser, not in the app window.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(origin)) return { action: "allow" };
    openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (url.startsWith(origin)) return;
    event.preventDefault();
    openExternal(url);
  });

  const first = firstUrl(origin, process.argv);
  try {
    await waitForServer(origin, START_TIMEOUT_MS);
    if (!mainWindow) return;
    // The main window is loaded while hidden, so it appears fully drawn.
    await mainWindow.loadURL(first.url);
    if (!splash.isDestroyed()) {
      await splash.webContents.executeJavaScript("document.body.classList.add('ready')").catch(() => {});
    }
    await delay(Math.max(0, SPLASH_MIN_MS - (Date.now() - splashShownAt)));
    if (!splash.isDestroyed()) {
      await splash.webContents.executeJavaScript("document.body.classList.add('out')").catch(() => {});
      await delay(200);
    }
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
    if (!splash.isDestroyed()) splash.destroy();
    updates.start();
  } catch {
    if (!splash.isDestroyed()) splash.destroy();
    const { failedTitle, failedBody } = shellText(first.language);
    dialog.showErrorBox(failedTitle, `${failedBody}\n${logFile}`);
    app.quit();
  }
}

function stopServer() {
  if (serverProcess && !serverProcess.killed) serverProcess.kill();
  serverProcess = null;
}

/** Stops the local server and waits until it has exited (files unlocked), at most 5 s. */
function stopServerAndWait(timeoutMs = 5000) {
  const child = serverProcess;
  if (!child || child.exitCode !== null) {
    serverProcess = null;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, timeoutMs);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
    stopServer();
  });
}

app.on("window-all-closed", () => app.quit());
app.on("before-quit", () => { quitting = true; });
app.on("will-quit", stopServer);
process.on("exit", stopServer);

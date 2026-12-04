// Kompyle desktop — Electron shell around the Next.js "standalone" server.
//
// 1. Starts the bundled server (`server.js`) with Electron's own Node runtime,
//    on 127.0.0.1 only, with the embedded database (PGlite) stored in the
//    user's app-data folder. No Docker, no PostgreSQL, no Node install needed.
// 2. Shows the animated launch screen (splash.html), then the app window,
//    once it is fully loaded. External links open in the default browser.

const { app, BrowserWindow, Menu, dialog, ipcMain, nativeTheme, screen, shell } = require("electron");
const { spawn } = require("child_process");
const fs = require("fs");
const http = require("http");
const net = require("net");
const path = require("path");

const DEFAULT_PORT = 47310;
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

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
  app.whenReady().then(start);
}

function serverDir() {
  return app.isPackaged
    ? path.join(process.resourcesPath, "server")
    : path.join(__dirname, "..", ".next", "standalone");
}

// The port must stay the same between launches: the browser storage (API keys,
// preferences) is tied to the origin, port included.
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
// title bar (draggable, see .app-titlebar in src/app/globals.css). Windows draws
// its buttons (min, max, close) over the header's right side, in the app's
// colors, which follow the app theme (light / dark) through preload.cjs.

const TITLEBAR_HEIGHT = 40; // = the title bar height (h-10) in src/components/Header.tsx
// Window chrome colors = --chrome / --foreground in src/app/globals.css.
const THEMES = {
  light: { color: "#f6f2ec", symbolColor: "#2b2622" },
  dark: { color: "#262320", symbolColor: "#ece5dc" },
};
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
    // Windows / Linux: native caption buttons drawn over the app's title bar.
    // macOS: traffic lights, vertically centred in the 40 px title bar.
    ...(IS_MAC
      ? { trafficLightPosition: { x: 14, y: 13 } }
      : { titleBarOverlay: { ...theme, height: TITLEBAR_HEIGHT } }),
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      preload: path.join(__dirname, "preload.cjs"),
      spellcheck: true,
    },
  });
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
  win.on("close", (event) => {
    rememberBounds(win);
    if (forceClose || !unsaved || win.webContents.isCrashed()) return;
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
      if (close && !win.isDestroyed()) {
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

/**
 * Application menu: never shown (the title bar is the app's header), it only
 * provides the keyboard shortcuts of a desktop app — edit commands and zoom.
 * No reload: the app is not a web page for the user.
 */
function setApplicationMenu() {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        role: "editMenu",
        submenu: [{ role: "undo" }, { role: "redo" }, { type: "separator" }, { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }],
      },
      {
        role: "viewMenu",
        submenu: [
          { role: "resetZoom" },
          { role: "zoomIn", accelerator: "CmdOrCtrl+=" },
          { role: "zoomOut" },
          { type: "separator" },
          { role: "togglefullscreen" },
          ...(app.isPackaged ? [] : [{ role: "toggleDevTools" }]),
        ],
      },
    ]),
  );
}

ipcMain.on("kompyle:theme", (event, { dark }) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win && !win.isDestroyed()) {
    if (!IS_MAC) win.setTitleBarOverlay({ ...(dark ? THEMES.dark : THEMES.light), height: TITLEBAR_HEIGHT });
    win.setBackgroundColor((dark ? THEMES.dark : THEMES.light).color);
  }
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
  if (win && typeof win.__setUnsaved === "function") win.__setUnsaved(value);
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

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function start() {
  setApplicationMenu();
  const splash = createSplash();
  const splashShownAt = Date.now();
  mainWindow = createMainWindow();
  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  const port = await pickPort();
  const origin = `http://127.0.0.1:${port}`;
  const logFile = path.join(logsDir(), "server.log");
  serverProcess = startServer(port, logFile);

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

app.on("window-all-closed", () => app.quit());
app.on("before-quit", stopServer);
process.on("exit", stopServer);

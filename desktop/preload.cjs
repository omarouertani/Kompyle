// Bridge between the web app and the desktop shell (contextIsolation: the page
// only sees the small, typed API below — see src/lib/desktop.ts).
//
// - window.kompyleDesktop: app info, open the data/logs folder, show an export
//   in its folder, be told how an export ended (saved, cancelled, interrupted),
//   and save pending edits before the window closes.
// - Theme sync: when the app switches light/dark (next-themes sets the `dark`
//   class on <html>), the window's title-bar buttons follow its colors.

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("kompyleDesktop", {
  platform: process.platform,
  reminders: {
    background: (enabled, language) => ipcRenderer.invoke("kompyle:background-reminders", !!enabled, language),
    notify: (title, body) => ipcRenderer.send("kompyle:notify", title, body),
    subscribe: (tick, open) => {
      const onTick = () => tick();
      const onOpen = () => open();
      ipcRenderer.on("kompyle:reminder-tick", onTick);
      ipcRenderer.on("kompyle:open-reminders", onOpen);
      return () => {
        ipcRenderer.removeListener("kompyle:reminder-tick", onTick);
        ipcRenderer.removeListener("kompyle:open-reminders", onOpen);
      };
    },
  },
  // AI provider keys, encrypted by the system (desktop/key-vault.cjs).
  keys: {
    load: () => ipcRenderer.invoke("kompyle:keys-load"),
    save: (id, value) => ipcRenderer.invoke("kompyle:keys-save", String(id), String(value)),
  },
  setDocumentTitle: (title, locale) => ipcRenderer.send("kompyle:document-title", title, locale),
  setWindowMaterials: (enabled) => ipcRenderer.invoke("kompyle:materials", !!enabled),
  onCommand: (callback) => {
    const listener = (_event, command) => callback(command);
    ipcRenderer.on("kompyle:command", listener);
    return () => ipcRenderer.removeListener("kompyle:command", listener);
  },
  getInfo: () => ipcRenderer.invoke("kompyle:info"),
  openDataFolder: () => ipcRenderer.invoke("kompyle:open-data-folder"),
  openLogsFolder: () => ipcRenderer.invoke("kompyle:open-logs-folder"),
  showInFolder: (filePath) => ipcRenderer.invoke("kompyle:show-in-folder", String(filePath)),
  onDownloadDone: (callback) => {
    const listener = (_event, download) => callback(download);
    ipcRenderer.on("kompyle:download-done", listener);
    return () => ipcRenderer.removeListener("kompyle:download-done", listener);
  },
  onDownloadFailed: (callback) => {
    const listener = (_event, download) => callback(download);
    ipcRenderer.on("kompyle:download-failed", listener);
    return () => ipcRenderer.removeListener("kompyle:download-failed", listener);
  },
  // Edits not saved yet: the window asks the page to save them before closing.
  setUnsaved: (value) => ipcRenderer.send("kompyle:unsaved", !!value),
  onSaveRequest: (callback) => {
    const listener = (_event, request) => {
      Promise.resolve()
        .then(() => callback())
        .then(
          (saved) => ipcRenderer.send("kompyle:save-reply", { id: request?.id, saved: saved === true }),
          () => ipcRenderer.send("kompyle:save-reply", { id: request?.id, saved: false }),
        );
    };
    ipcRenderer.on("kompyle:save-request", listener);
    return () => ipcRenderer.removeListener("kompyle:save-request", listener);
  },
  // In-app updates (desktop/updater.cjs). The page reads one shared state and
  // can only ask for these actions: no path, URL or command crosses the bridge.
  updates: {
    getState: () => ipcRenderer.invoke("kompyle:update-state"),
    check: () => ipcRenderer.invoke("kompyle:update-check"),
    download: () => ipcRenderer.invoke("kompyle:update-download"),
    install: () => ipcRenderer.invoke("kompyle:update-install"),
    openReleasePage: () => ipcRenderer.invoke("kompyle:update-open-page"),
    onChange: (callback) => {
      const listener = (_event, state) => callback(state);
      ipcRenderer.on("kompyle:update-changed", listener);
      return () => ipcRenderer.removeListener("kompyle:update-changed", listener);
    },
  },
});

let last = null;
function sendTheme() {
  const root = document.documentElement;
  const dark = root.classList.contains("dark");
  const oled = root.dataset.black === "oled";
  const key = `${dark}:${oled}`;
  if (key === last) return;
  last = key;
  ipcRenderer.send("kompyle:theme", { dark, oled });
}

// Modal dialogs render a backdrop over the whole window; the main process
// dims the native caption buttons with it (see "kompyle:scrim").
let lastScrim = false;
function sendScrim() {
  const open = !!document.querySelector('[data-slot="dialog-backdrop"]:not([data-ending-style])');
  if (open === lastScrim) return;
  lastScrim = open;
  ipcRenderer.send("kompyle:scrim", open);
}

window.addEventListener("DOMContentLoaded", () => {
  new MutationObserver(sendScrim).observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["data-ending-style"],
  });
  // Lets the title bar keep clear of the platform's window buttons
  // (traffic lights on the left on macOS: see .app-titlebar in globals.css).
  document.documentElement.dataset.platform = process.platform;
  sendTheme();
  new MutationObserver(sendTheme).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class", "data-black"],
  });
});

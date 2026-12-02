// Bridge between the web app and the desktop shell (contextIsolation: the page
// only sees the small, typed API below — see src/lib/desktop.ts).
//
// - window.kompyleDesktop: app info, open the data/logs folder, show an export
//   in its folder, be told when an export has been saved.
// - Theme sync: when the app switches light/dark (next-themes sets the `dark`
//   class on <html>), the window's title-bar buttons follow its colors.

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("kompyleDesktop", {
  platform: process.platform,
  getInfo: () => ipcRenderer.invoke("kompyle:info"),
  openDataFolder: () => ipcRenderer.invoke("kompyle:open-data-folder"),
  openLogsFolder: () => ipcRenderer.invoke("kompyle:open-logs-folder"),
  showInFolder: (filePath) => ipcRenderer.invoke("kompyle:show-in-folder", String(filePath)),
  onDownloadDone: (callback) => {
    const listener = (_event, download) => callback(download);
    ipcRenderer.on("kompyle:download-done", listener);
    return () => ipcRenderer.removeListener("kompyle:download-done", listener);
  },
});

let last = null;
function sendTheme() {
  const dark = document.documentElement.classList.contains("dark");
  if (dark === last) return;
  last = dark;
  ipcRenderer.send("kompyle:theme", { dark });
}

window.addEventListener("DOMContentLoaded", () => {
  sendTheme();
  new MutationObserver(sendTheme).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class"],
  });
});

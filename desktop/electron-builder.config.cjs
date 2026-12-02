// electron-builder configuration of the Kompyle desktop app.
// The version always follows the root package.json (see release.json).

const rootPkg = require("../package.json");

/** @type {import('electron-builder').Configuration} */
module.exports = {
  appId: "app.kompyle.desktop",
  productName: "Kompyle",
  artifactName: "Kompyle-${version}-${os}-${arch}.${ext}",
  extraMetadata: { version: rootPkg.version },
  directories: { output: process.env.KOMPYLE_DESKTOP_OUT || "dist", buildResources: "build" },
  files: ["main.cjs", "preload.cjs", "splash.html", "build/icon.png", "locales/*.json", "launch-options.json", "package.json"],
  // The Next.js standalone server (with its own node_modules) runs outside asar,
  // in resources/server. It is copied by this hook (see the file for why).
  afterPack: "./scripts/after-pack.cjs",
  asar: true,
  win: {
    target: [{ target: "nsis", arch: ["x64"] }],
    icon: "build/icon.ico",
  },
  // The NSIS installer does the actual install (files, shortcuts, uninstaller,
  // "Apps" entry). Users get it wrapped in the custom installer
  // (scripts/build-setup.cjs → Kompyle-Setup-<version>.exe), which runs it
  // silently. Its own pages (with build/installer*.bmp) are only shown by the
  // "Classic installer" fallback; the uninstaller uses uninstallerSidebar.bmp.
  nsis: {
    artifactName: "Kompyle-${version}-classic-${arch}.${ext}",
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true,
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    shortcutName: "Kompyle",
    // Keep the user's CVs (app-data folder) when the app is uninstalled.
    deleteAppDataOnUninstall: false,
  },
  mac: {
    target: [{ target: "dmg", arch: ["arm64", "x64"] }],
    icon: "build/icon.png",
    category: "public.app-category.productivity",
  },
  linux: {
    target: [{ target: "AppImage", arch: ["x64"] }],
    icon: "build/icon.png",
    category: "Office",
  },
};

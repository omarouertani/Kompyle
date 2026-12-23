// electron-builder configuration of the Kompyle desktop app.
// The version always follows the root package.json (see release.json).

const rootPkg = require("../package.json");
const release = require("../release.json");
const [owner, repo] = release.repository.split("/");

// In-app updates on macOS need a signed and notarized app (Squirrel.Mac
// refuses unsigned updates). CI sets KOMPYLE_MAC_SIGNED=true only when the
// signing and notarization secrets are configured; otherwise the app opens the
// release page instead (see desktop/updater.cjs).
const macSigned = process.env.KOMPYLE_MAC_SIGNED === "true";
const notarize = macSigned && !!process.env.APPLE_TEAM_ID;
const hasWinCertificate = !!(process.env.WIN_CSC_LINK || process.env.CSC_LINK);

// Isolated test builds (scripts/test-desktop-update.mjs): another name, app id
// and version, so they never touch an installed Kompyle, its data or its
// uninstall entry. Never set in CI.
const testId = process.env.KOMPYLE_DESKTOP_TEST_ID || "";
const productName = testId ? `Kompyle Update Test` : "Kompyle";
const appId = testId ? `app.kompyle.desktop.test` : "app.kompyle.desktop";
const version = process.env.KOMPYLE_DESKTOP_TEST_VERSION && testId ? process.env.KOMPYLE_DESKTOP_TEST_VERSION : rootPkg.version;

/** @type {import('electron-builder').Configuration} */
module.exports = {
  appId,
  productName,
  artifactName: "Kompyle-${version}-${os}-${arch}.${ext}",
  extraMetadata: {
    version,
    productName,
    ...(testId ? { name: "kompyle-desktop-update-test" } : {}),
    kompyleUpdates: { macInApp: macSigned },
  },
  // Update feed: the published GitHub release (drafts and prereleases are never
  // offered). electron-builder writes latest.yml / latest-mac.yml /
  // latest-linux.yml next to the installers; CI validates and uploads them
  // (scripts/check-update-assets.mjs). Builds run with --publish never.
  publish: [{ provider: "github", owner, repo, releaseType: "release" }],
  // The app (and every installed copy) uses electron-updater 6: keep the JSON
  // block maps it reads for differential downloads.
  electronUpdaterCompatibility: ">=6",
  directories: { output: process.env.KOMPYLE_DESKTOP_OUT || "dist", buildResources: "build" },
  // Chromium's own texts (context menus, dialogs) only in the app's languages:
  // the other 50 locale files weigh about 45 MB and slow every install and
  // update. Other system languages fall back to en-US.
  electronLanguages: ["en-US", "en-GB", "fr"],
  fileOptions: {
    files: ["main.cjs", "preload.cjs", "updater.cjs", "key-vault.cjs", "shortcuts.json", "chrome.json", "splash.html", "build/icon.png", "locales/*.json", "launch-options.json", "package.json"],
  },
  // The app code is packed in asar (the default). The Next.js standalone server
  // (with its own node_modules) runs outside asar, in resources/server. It is
  // copied by this hook (see the file for why).
  afterPack: "./scripts/after-pack.cjs",
  win: {
    target: [{ target: "nsis", arch: ["x64"] }],
    icon: "build/icon.ico",
    // Windows builds are not code-signed, so there is no publisher name to
    // check updates against. electron-updater 6 already skips the check in that
    // case; electron-builder 27 requires saying so. A signed build keeps it.
    ...(hasWinCertificate ? {} : { verifyUpdateCodeSignature: false }),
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
    // Test builds leave the desktop alone (and never replace Kompyle's shortcut).
    createDesktopShortcut: !testId,
    createStartMenuShortcut: true,
    shortcutName: productName,
    // Keep the user's CVs (app-data folder) when the app is uninstalled.
    deleteAppDataOnUninstall: false,
  },
  mac: {
    // DMG for first installs; ZIP for in-app updates (Squirrel.Mac). Both
    // architectures are built in one run, so latest-mac.yml lists both zips.
    target: [
      { target: "dmg", arch: ["arm64", "x64"] },
      { target: "zip", arch: ["arm64", "x64"] },
    ],
    icon: "build/icon.png",
    category: "public.app-category.productivity",
    sign: { hardenedRuntime: true },
    // Signing comes from CSC_LINK / CSC_KEY_PASSWORD; notarization from
    // APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD and APPLE_TEAM_ID (docs/releasing.md › Code signing).
    notarize,
  },
  linux: {
    target: [{ target: "AppImage", arch: ["x64"] }],
    icon: "build/icon.png",
    category: "Office",
  },
};

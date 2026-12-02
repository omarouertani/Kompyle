// Builds the custom Windows installer (desktop/installer) around the NSIS
// installer made by electron-builder:
//   <out>/Kompyle-<version>-classic-x64.exe   (NSIS, from `electron-builder`)
//   <out>/Kompyle-Setup-<version>.exe         (custom installer, published)
// Requires the .NET SDK (8 or later) on Windows.

const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

if (process.platform !== "win32") {
  console.log("build-setup: Windows only, skipped");
  process.exit(0);
}

const desktop = path.join(__dirname, "..");
const version = require("../../package.json").version;
const out = path.resolve(desktop, process.env.KOMPYLE_DESKTOP_OUT || "dist");
const nsis = path.join(out, `Kompyle-${version}-classic-x64.exe`);
const unpacked = path.join(out, "win-unpacked");

for (const p of [nsis, unpacked]) {
  if (!fs.existsSync(p)) {
    console.error(`build-setup: missing ${p} (run electron-builder first)`);
    process.exit(1);
  }
}

function folderSize(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    total += entry.isDirectory() ? folderSize(p) : fs.statSync(p).size;
  }
  return total;
}

const payloadDir = path.join(desktop, "installer", "payload");
fs.rmSync(payloadDir, { recursive: true, force: true });
fs.mkdirSync(payloadDir, { recursive: true });
fs.copyFileSync(nsis, path.join(payloadDir, "payload.exe"));
fs.writeFileSync(
  path.join(payloadDir, "payload.json"),
  JSON.stringify({ version, sizeBytes: folderSize(unpacked) }),
);

const buildDir = path.join(out, "setup-build");
execFileSync(
  "dotnet",
  [
    "build",
    path.join(desktop, "installer", "KompyleSetup.csproj"),
    "-c", "Release",
    "-o", buildDir,
    "-nologo",
    "-v", "minimal",
    `-p:KompyleVersion=${version}`,
    `-p:PayloadDir=${payloadDir}`,
  ],
  { stdio: "inherit" },
);

const setup = path.join(out, `Kompyle-Setup-${version}.exe`);
fs.copyFileSync(path.join(buildDir, "KompyleSetup.exe"), setup);
fs.rmSync(payloadDir, { recursive: true, force: true });
console.log(`  • custom installer  file=${path.relative(process.cwd(), setup)}`);

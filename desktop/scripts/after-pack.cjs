// electron-builder `afterPack` hook: copies the Next.js standalone server into
// the app's resources folder. `extraResources` cannot be used because
// electron-builder always drops `node_modules` folders from it, and the
// standalone server needs its own (traced) node_modules.

const fs = require("fs");
const path = require("path");

module.exports = async function afterPack(context) {
  const standalone = path.join(__dirname, "..", "..", ".next", "standalone");
  const resources =
    context.electronPlatformName === "darwin"
      ? path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`, "Contents", "Resources")
      : path.join(context.appOutDir, "resources");
  const target = path.join(resources, "server");

  fs.rmSync(target, { recursive: true, force: true });
  fs.cpSync(standalone, target, { recursive: true, dereference: true });
  const replaced = replaceSymlinks(target);
  console.log(`  • copied Next.js standalone server  to=${path.relative(process.cwd(), target)} replacedSymlinks=${replaced}`);
};

// Turbopack links hashed external packages (.next/node_modules/pg-<hash> →
// node_modules/pg) and cpSync can keep such nested links as absolute paths to
// the build machine. They break on the user's machine, and electron-builder
// refuses links that leave the app: replace each one with a copy of its target.
function replaceSymlinks(dir) {
  let count = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) {
      const real = fs.realpathSync(full);
      fs.rmSync(full, { recursive: true, force: true });
      fs.cpSync(real, full, { recursive: true, dereference: true });
      count += 1 + (fs.statSync(full).isDirectory() ? replaceSymlinks(full) : 0);
    } else if (entry.isDirectory()) {
      count += replaceSymlinks(full);
    }
  }
  return count;
}

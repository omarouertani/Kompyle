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
  console.log(`  • copied Next.js standalone server  to=${path.relative(process.cwd(), target)}`);
};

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
  const removed = dedupeHashedPackages(target);
  console.log(
    `  • copied Next.js standalone server  to=${path.relative(process.cwd(), target)} replacedSymlinks=${replaced} dedupedPackages=${removed.join(",") || "none"}`,
  );
};

// Turbopack loads external packages through hashed copies
// (.next/node_modules/@electric-sql/pglite-<hash>). Once the links are copied,
// the same package also sits in node_modules (about 20 MB for pglite): every
// install and update writes it twice. The node_modules copy is removed when the
// hashed copy holds all its files and no other file names the package.
function dedupeHashedPackages(serverDir) {
  const hashedRoot = path.join(serverDir, ".next", "node_modules");
  if (!fs.existsSync(hashedRoot)) return [];
  const hashed = [];
  for (const entry of fs.readdirSync(hashedRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (entry.name.startsWith("@")) {
      for (const sub of fs.readdirSync(path.join(hashedRoot, entry.name), { withFileTypes: true })) {
        if (sub.isDirectory()) hashed.push(path.join(hashedRoot, entry.name, sub.name));
      }
    } else {
      hashed.push(path.join(hashedRoot, entry.name));
    }
  }

  const removed = [];
  for (const dir of hashed) {
    const name = readPackageName(dir);
    if (!name || !/-[0-9a-f]{16}$/.test(path.basename(dir))) continue;
    const original = path.join(serverDir, "node_modules", ...name.split("/"));
    if (!fs.existsSync(original) || !sameFiles(original, dir)) continue;
    if (isNamedElsewhere(serverDir, name, [original, dir])) continue;
    fs.rmSync(original, { recursive: true, force: true });
    removed.push(name);
  }
  return removed;
}

function readPackageName(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")).name || null;
  } catch {
    return null;
  }
}

/** Every file of `a` exists in `b` with the same size. */
function sameFiles(a, b) {
  for (const file of listFiles(a)) {
    const other = path.join(b, path.relative(a, file));
    if (!fs.existsSync(other) || fs.statSync(other).size !== fs.statSync(file).size) return false;
  }
  return true;
}

function listFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) listFiles(full, out);
    else out.push(full);
  }
  return out;
}

/**
 * Does a script outside `skip` load the package by its plain name ("pg",
 * 'pg/lib')? The copy of next.config in server.js lists it in
 * serverExternalPackages without loading it: that list is ignored.
 */
function isNamedElsewhere(serverDir, name, skip) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`["'\`]${escaped}(["'\`]|/)`);
  return listFiles(serverDir).some((file) => {
    if (!/\.(c|m)?js$/.test(file) || skip.some((dir) => file.startsWith(dir + path.sep))) return false;
    const text = fs.readFileSync(file, "utf8").replace(/"serverExternalPackages":\[[^\]]*\]/g, "");
    return pattern.test(text);
  });
}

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

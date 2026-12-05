// Validates the in-app update feed of a desktop release before it is
// published: latest.yml (Windows NSIS), latest-mac.yml (arm64 + x64 zips) and
// latest-linux.yml (AppImage). Every file a manifest references must exist with
// the declared size and SHA-512, the version must match the tag, and each
// architecture must point to its own file.
//
//   node scripts/check-update-assets.mjs <assets-dir> <version> [--platforms win,mac,linux]
//
// No dependency: it runs in the release job before `npm ci`.

import { createHash } from "node:crypto";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** The small subset of YAML electron-builder writes in latest*.yml. */
export function parseUpdateYaml(text) {
  const out = {};
  let list = null;
  let item = null;
  const value = (raw) => {
    const v = raw.trim();
    if (/^'.*'$/.test(v)) return v.slice(1, -1).replace(/''/g, "'");
    if (/^".*"$/.test(v)) return JSON.parse(v);
    if (/^-?\d+$/.test(v)) return Number(v);
    if (v === "true" || v === "false") return v === "true";
    return v;
  };
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const top = /^([A-Za-z0-9_]+):\s*(.*)$/.exec(line);
    if (top) {
      list = null;
      item = null;
      if (top[2] === "") {
        list = out[top[1]] = [];
      } else out[top[1]] = value(top[2]);
      continue;
    }
    const start = /^\s+-\s+([A-Za-z0-9_]+):\s*(.*)$/.exec(line);
    if (start && list) {
      item = { [start[1]]: value(start[2]) };
      list.push(item);
      continue;
    }
    const field = /^\s+([A-Za-z0-9_]+):\s*(.*)$/.exec(line);
    if (field && item) {
      item[field[1]] = value(field[2]);
      continue;
    }
    throw new Error(`Unexpected line: ${line}`);
  }
  return out;
}

/**
 * What each platform's manifest must reference (`files`), and what it may also
 * list (`optional`): electron-builder adds the DMGs to latest-mac.yml. Squirrel
 * only installs the zips, but the DMGs are checked like the rest.
 */
export function expectedFiles(platform, version) {
  switch (platform) {
    case "win":
      return { manifest: "latest.yml", files: [{ arch: "x64", name: `Kompyle-${version}-classic-x64.exe`, blockmap: true }] };
    case "mac":
      return {
        manifest: "latest-mac.yml",
        files: [
          { arch: "arm64", name: `Kompyle-${version}-mac-arm64.zip`, blockmap: true },
          { arch: "x64", name: `Kompyle-${version}-mac-x64.zip`, blockmap: true },
        ],
        optional: [
          { arch: "arm64", name: `Kompyle-${version}-mac-arm64.dmg` },
          { arch: "x64", name: `Kompyle-${version}-mac-x64.dmg` },
        ],
      };
    case "linux":
      return { manifest: "latest-linux.yml", files: [{ arch: "x64", name: `Kompyle-${version}-linux-x86_64.AppImage`, blockmap: false }] };
    default:
      throw new Error(`Unknown platform: ${platform}`);
  }
}

export function sha512(file) {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha512");
    createReadStream(file)
      .on("data", (chunk) => hash.update(chunk))
      .on("error", reject)
      .on("end", () => resolve(hash.digest("base64")));
  });
}

/**
 * Checks one platform. Returns the list of problems (empty: valid) and the
 * names of every asset the release must carry for it.
 */
export async function checkPlatform(dir, version, platform) {
  const errors = [];
  const { manifest, files, optional = [] } = expectedFiles(platform, version);
  const assets = [manifest];
  const manifestPath = path.join(dir, manifest);
  if (!existsSync(manifestPath)) return { errors: [`${manifest}: missing`], assets };

  let data;
  try {
    data = parseUpdateYaml(readFileSync(manifestPath, "utf8"));
  } catch (error) {
    return { errors: [`${manifest}: unreadable (${error.message})`], assets };
  }
  if (String(data.version) !== version) errors.push(`${manifest}: version ${data.version} does not match ${version}`);
  if (!Array.isArray(data.files) || data.files.length === 0) {
    errors.push(`${manifest}: no files`);
    return { errors, assets };
  }

  const listed = data.files.map((f) => String(f.url ?? ""));
  for (const url of listed) {
    if (url.includes("/") || url.includes("\\") || url.includes("..")) errors.push(`${manifest}: unsafe file name "${url}"`);
  }
  // Every required file (one per architecture), and no stray or foreign one.
  const expectedNames = files.map((f) => f.name);
  const allowed = new Set([...expectedNames, ...optional.map((f) => f.name)]);
  const missing = expectedNames.filter((n) => !listed.includes(n));
  const stray = listed.filter((n) => !allowed.has(n));
  if (missing.length || stray.length || new Set(listed).size !== listed.length) {
    const may = optional.length ? ` (may also list ${optional.map((f) => f.name).join(", ")})` : "";
    errors.push(`${manifest}: lists [${listed.join(", ")}], expected [${expectedNames.join(", ")}]${may}`);
  }
  // Each architecture's file must name its own architecture only.
  for (const f of [...files, ...optional]) {
    const other = platform === "mac" ? (f.arch === "arm64" ? "x64" : "arm64") : null;
    if (other && f.name.includes(`-${other}.`)) errors.push(`${manifest}: ${f.name} names the ${other} architecture`);
  }

  for (const entry of data.files) {
    const name = String(entry.url ?? "");
    const spec = files.find((f) => f.name === name) ?? optional.find((f) => f.name === name);
    if (!spec) continue;
    const file = path.join(dir, name);
    // Optional entries are installers the release already carries.
    if (files.includes(spec)) assets.push(name);
    if (!existsSync(file)) {
      errors.push(`${name}: referenced by ${manifest} but missing`);
      continue;
    }
    const size = statSync(file).size;
    if (!size) errors.push(`${name}: empty`);
    if (Number(entry.size) !== size) errors.push(`${name}: size ${size} does not match ${manifest} (${entry.size})`);
    if (!entry.sha512) errors.push(`${name}: no sha512 in ${manifest}`);
    else if ((await sha512(file)) !== entry.sha512) errors.push(`${name}: SHA-512 does not match ${manifest}`);
    if (spec.blockmap) {
      const blockmap = `${name}.blockmap`;
      assets.push(blockmap);
      if (!existsSync(path.join(dir, blockmap)) || !statSync(path.join(dir, blockmap)).size) errors.push(`${blockmap}: missing or empty`);
    }
  }
  // The legacy top-level path/sha512 must describe the same (first) file.
  if (data.path && !listed.includes(String(data.path))) errors.push(`${manifest}: path ${data.path} is not one of its files`);
  if (data.path && data.sha512) {
    const first = data.files.find((f) => f.url === data.path);
    if (first && first.sha512 !== data.sha512) errors.push(`${manifest}: top-level sha512 differs from ${data.path}`);
  }
  return { errors, assets };
}

export async function checkRelease(dir, version, platforms = ["win", "mac", "linux"]) {
  const errors = [];
  const assets = [];
  for (const platform of platforms) {
    const result = await checkPlatform(dir, version, platform);
    errors.push(...result.errors);
    assets.push(...result.assets);
  }
  return { errors, assets };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const [dir, version] = process.argv.slice(2);
  const flag = process.argv.indexOf("--platforms");
  const platforms = flag > 0 ? process.argv[flag + 1].split(",") : undefined;
  if (!dir || !version) {
    console.error("Usage: node scripts/check-update-assets.mjs <assets-dir> <version> [--platforms win,mac,linux]");
    process.exit(2);
  }
  const { errors, assets } = await checkRelease(dir, version, platforms);
  if (errors.length) {
    for (const e of errors) console.error(`::error::${e}`);
    process.exit(1);
  }
  // The update assets, one per line (the release job uploads exactly these).
  console.log([...new Set(assets)].join("\n"));
}

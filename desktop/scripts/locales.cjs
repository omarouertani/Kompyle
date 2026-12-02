// Texts of the desktop app (installer + Electron shell), one file per language
// in desktop/locales/<lang>.json. Like messages/*.json for the web app, every
// language must have exactly the same keys: loadLocales() fails the build
// otherwise, so a missing translation never ships.

const fs = require("fs");
const path = require("path");

const DIR = path.join(__dirname, "..", "locales");

/** Lists every key path ("setup.starts.import", "setup.slides[3]"…) of a value. */
function shape(value, prefix = "") {
  if (Array.isArray(value)) {
    return [`${prefix}[${value.length}]`, ...value.flatMap((v, i) => shape(v, `${prefix}[${i}]`))];
  }
  if (value && typeof value === "object") {
    return Object.keys(value).flatMap((k) => shape(value[k], prefix ? `${prefix}.${k}` : k));
  }
  return [prefix];
}

/** Placeholders used by a text: "{size} required" → ["size"]. */
const placeholders = (text) => [...String(text).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");

function loadLocales() {
  const files = fs.readdirSync(DIR).filter((f) => f.endsWith(".json")).sort();
  const locales = Object.fromEntries(
    files.map((f) => [path.basename(f, ".json"), JSON.parse(fs.readFileSync(path.join(DIR, f), "utf-8"))]),
  );
  const [reference, ...others] = Object.keys(locales);
  if (!reference) throw new Error(`No locale file in ${DIR}`);

  const refKeys = new Set(shape(locales[reference]));
  const problems = [];
  for (const code of others) {
    const keys = new Set(shape(locales[code]));
    for (const k of refKeys) if (!keys.has(k)) problems.push(`${code}.json is missing ${k}`);
    for (const k of keys) if (!refKeys.has(k)) problems.push(`${code}.json has an extra key ${k}`);
    // Same {placeholders} in every translation of a text.
    const walk = (a, b, at) => {
      if (typeof a === "string" && typeof b === "string") {
        if (placeholders(a) !== placeholders(b)) problems.push(`${code}.json: placeholders differ at ${at}`);
      } else if (a && b && typeof a === "object") {
        for (const k of Object.keys(a)) if (k in b) walk(a[k], b[k], `${at}.${k}`);
      }
    };
    walk(locales[reference], locales[code], code);
  }
  if (problems.length) throw new Error(`Desktop locales:\n  ${problems.join("\n  ")}`);
  return locales;
}

module.exports = { loadLocales };

if (require.main === module) {
  const locales = loadLocales();
  console.log(`desktop locales OK: ${Object.keys(locales).join(", ")}`);
}

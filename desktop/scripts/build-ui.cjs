// Generates the HTML screens of the desktop app from their templates, with the
// logo inlined (see brand.cjs):
//   ui/splash.template.html     → splash.html               (launch screen)
//   ui/setup.template.html      → installer/ui/setup.html   (custom installer)

const fs = require("fs");
const path = require("path");
const { logoSvg, markSvg, logoMetrics } = require("./brand.cjs");

const desktop = path.join(__dirname, "..");
const gradientAscii = fs.readFileSync(path.join(desktop, "ui", "gradient-ascii.js"), "utf-8");
const { loadLocales } = require("./locales.cjs");
const launchOptions = fs.readFileSync(path.join(desktop, "launch-options.json"), "utf-8");
// Installer texts per language: { en: { setup: {...} }, fr: {...} }. "<" is
// escaped so a text can never close the <script> it is inlined in.
const locales = JSON.stringify(loadLocales()).replace(/</g, "\\u003c");

const outputs = [
  ["ui/splash.template.html", "splash.html"],
  ["ui/setup.template.html", "installer/ui/setup.html"],
];

for (const [from, to] of outputs) {
  const src = path.join(desktop, from);
  if (!fs.existsSync(src)) continue;
  const m = logoMetrics();
  const html = fs
    .readFileSync(src, "utf-8")
    .replaceAll("{{K_SHIFT}}", m.kShift)
    .replaceAll("{{WORD_SLIDE}}", m.wordSlide)
    .replaceAll("{{WORD_CLIP}}", m.wordClip)
    .replaceAll("{{LOGO}}", () => logoSvg())
    .replaceAll("{{MARK}}", () => markSvg())
    // Code and data last (function replacements: they contain "$" sequences).
    .replaceAll("{{LOCALES}}", () => locales)
    .replaceAll("{{LAUNCH_OPTIONS}}", () => JSON.stringify(JSON.parse(launchOptions)).replace(/</g, "\\u003c"))
    .replaceAll("{{GRADIENT_ASCII}}", () => gradientAscii);
  const dest = path.join(desktop, to);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, html);
  console.log(`generated ${to}`);
}

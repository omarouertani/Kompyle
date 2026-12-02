// Completes the Next.js standalone output so it can run on its own:
// Next does not copy `.next/static` and `public/` into `.next/standalone`.
// Run `npm run build` at the repository root first.

const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..", "..");
const standalone = path.join(root, ".next", "standalone");

if (!fs.existsSync(path.join(standalone, "server.js"))) {
  console.error("Missing .next/standalone/server.js: run `npm run build` at the repository root first.");
  process.exit(1);
}

const copies = [
  [path.join(root, ".next", "static"), path.join(standalone, ".next", "static")],
  [path.join(root, "public"), path.join(standalone, "public")],
];

for (const [from, to] of copies) {
  fs.rmSync(to, { recursive: true, force: true });
  fs.cpSync(from, to, { recursive: true });
  console.log(`copied ${path.relative(root, from)} -> ${path.relative(root, to)}`);
}

// Never ship a local embedded database or env file in the installer.
for (const name of [".kompyle-data", ".env", ".env.local", ".env.production"]) {
  fs.rmSync(path.join(standalone, name), { recursive: true, force: true });
}

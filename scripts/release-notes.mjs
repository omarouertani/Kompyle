import { readFileSync } from "node:fs";

const manifest = JSON.parse(readFileSync(new URL("../release.json", import.meta.url), "utf8"));
const version = process.argv[2];
const index = manifest.releases.findIndex((release) => release.version === version);

if (index === -1) {
  console.error(version ? `Version ${version} was not found in release.json.` : "Usage: node scripts/release-notes.mjs <version>");
  process.exit(1);
}

const release = manifest.releases[index];
const previous = manifest.releases[index + 1];
const repository = `https://github.com/${manifest.repository}`;
const downloadUrl = `${repository}/releases/download/v${version}`;
const files = [
  `Kompyle-Setup-${version}.exe`,
  `Kompyle-${version}-mac-arm64.dmg`,
  `Kompyle-${version}-mac-x64.dmg`,
  `Kompyle-${version}-linux-x86_64.AppImage`,
];

const sections = ["fr", "en"].map((lang) => {
  const labels = manifest.releaseNotes[lang];
  const rows = files.map((file, i) => `| ${labels.platforms[i]} | [${file}](${downloadUrl}/${file}) |`);
  const lines = [
    `## ${labels.language}`,
    "",
    `### ${labels.download}`,
    "",
    `| ${labels.platform} | ${labels.file} |`,
    "| --- | --- |",
    ...rows,
    "",
    `> ${labels.unsigned}`,
    "",
    release.summary[lang],
  ];

  if (release.type === "feature") {
    for (const feature of release.features ?? []) {
      lines.push("", `#### ${feature.title[lang]}`, "", feature.body[lang]);
    }
  }

  if (previous) {
    lines.push("", `[${labels.changelog}](${repository}/compare/v${previous.version}...v${version})`);
  }

  return lines.join("\n");
});

console.log(sections.join("\n\n---\n\n"));

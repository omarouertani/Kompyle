// Reads the numbered artwork paths used by the launch screen and installer.
const fs = require("fs");
const path = require("path");

const LOGO = path.join(__dirname, "..", "build", "logo.svg");
const MARK_VIEW_BOX = "0 0 86 100";

function readLogo(file = LOGO) {
  const svg = fs.readFileSync(file, "utf-8");
  const viewBox = svg.match(/viewBox="([^"]+)"/)?.[1];
  if (!viewBox) throw new Error("logo.svg: viewBox not found");
  const mark = readGroup(svg, "mark", "k", [2, 3]);
  const word = readGroup(svg, "word", "letter", [6]);
  return { viewBox, mark, word };
}

function readGroup(svg, id, prefix, counts) {
  const group = svg.match(new RegExp('<g\\b([^>]*\\bid="' + id + '"[^>]*)>([\\s\\S]*?)</g>'));
  if (!group) throw new Error(`logo.svg: ${id} group not found`);

  const transform = group[1].match(/\btransform="[^"]+"/)?.[0];
  const paths = [...group[2].matchAll(/<path\b([^>]*)\/>/g)].map(([, attributes], index) => {
    const id = attributes.match(/\bid="([^"]+)"/)?.[1];
    const d = attributes.match(/\bd="([^"]+)"/)?.[1];
    if (id !== `${prefix}-${index + 1}` || !d) {
      throw new Error(`logo.svg: expected path ${prefix}-${index + 1}`);
    }
    return d;
  });
  if (!counts.includes(paths.length)) throw new Error(`logo.svg: unexpected path count in ${id}`);
  return { transform: transform ? ` ${transform}` : "", paths };
}

function markPaths(mark) {
  return mark.paths
    .map((d, i) => `<path class="${i === 0 ? "k-bar" : "k-chevron"}" d="${d}"/>`)
    .join("");
}

/** Inline logo for CSS animation, with a class for each of the mark pieces and letters. */
function logoSvg({ className = "logo", title = "Kompyle" } = {}) {
  const { viewBox, mark, word } = readLogo();
  const letters = word.paths
    .map((d, i) => `<path class="letter" style="--i:${i}" d="${d}"/>`)
    .join("");
  return (
    `<svg class="${className}" xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" role="img" aria-label="${title}">` +
    `<g class="mark"${mark.transform}>${markPaths(mark)}</g>` +
    `<g class="word-window"><g class="word-slide"><g class="word"${word.transform}>${letters}</g></g></g></svg>`
  );
}

/** Inline standalone K for the installer's progress indicator. */
function markSvg({ className = "mark-only" } = {}) {
  const { mark } = readLogo();
  return (
    `<svg class="${className}" xmlns="http://www.w3.org/2000/svg" viewBox="${MARK_VIEW_BOX}" aria-hidden="true">` +
    `${markPaths(mark)}</svg>`
  );
}

/** Horizontal extent of a group, in viewBox units (paths use absolute x y pairs). */
function extent(group) {
  const tx = Number(group.transform.match(/translate\(\s*([-\d.]+)/)?.[1] ?? 0);
  const xs = group.paths.flatMap((d) =>
    (d.match(/-?\d*\.?\d+/g) || []).map(Number).filter((_, i) => i % 2 === 0),
  );
  return { left: tx + Math.min(...xs), right: tx + Math.max(...xs) };
}

/**
 * Numbers for the launch animation (K alone in the center, then "ompyle"
 * slides out from behind it while the whole logo re-centers):
 *   kShift    — how far right the logo starts, in % of its width, so the K is centered
 *   wordSlide — how far left the word starts (viewBox units), fully hidden behind the K
 *   wordClip  — the K's right edge, in % of the width: the word is clipped there
 */
function logoMetrics(file = LOGO) {
  const { viewBox, mark, word } = readLogo(file);
  const width = Number(viewBox.split(/\s+/)[2]);
  const k = extent(mark);
  const w = extent(word);
  const pct = (n) => `${((n / width) * 100).toFixed(3)}%`;
  return {
    kShift: pct((k.left + w.right) / 2 - (k.left + k.right) / 2),
    wordSlide: `${(w.right - k.right).toFixed(2)}px`,
    wordClip: pct(k.right),
  };
}

module.exports = { readLogo, logoSvg, markSvg, logoMetrics, extent };

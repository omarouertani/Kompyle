import { ExtractError } from "./extract-text";

export const MAX_PAGES = 12;
export type Crop = [number, number, number, number];

export function surface(width: number, height: number) {
  if (!Number.isFinite(width * height) || width < 1 || height < 1 || width * height > 32_000_000 || Math.max(width, height) > 16384) {
    throw new ExtractError("resolution");
  }
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  return canvas;
}

export function snapshot(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new ExtractError("read_failed")), "image/jpeg", 0.94));
}

function resize(image: ImageBitmap | HTMLCanvasElement, angle = 0, crop: Crop = [0, 0, 0, 0]) {
  const [l, t, r, b] = crop;
  const w = image.width * (100 - l - r) / 100, h = image.height * (100 - t - b) / 100;
  const scale = Math.min(4, 2400 / Math.max(w, h), Math.sqrt(4_200_000 / (w * h)));
  const rotated = angle % 180 !== 0;
  const canvas = surface((rotated ? h : w) * scale, (rotated ? w : h) * scale);
  const ctx = canvas.getContext("2d")!;
  if (scale > 2) ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(angle * Math.PI / 180);
  ctx.scale(scale, scale);
  ctx.drawImage(image, image.width * l / 100, image.height * t / 100, w, h, -w / 2, -h / 2, w, h);
  return { canvas, lowResolution: Math.max(w, h) < 900 };
}

export async function raster(blob: Blob, angle = 0, crop?: Crop) {
  const image = await createImageBitmap(blob, { imageOrientation: "from-image" });
  try {
    if (image.width * image.height > 32_000_000) throw new ExtractError("resolution");
    return resize(image, angle, crop);
  } finally { image.close(); }
}

export async function* images(file: File, remaining: number) {
  if (/\.tiff?$/i.test(file.name) || file.type === "image/tiff") {
    const tiff = await import("utif");
    const bytes = await file.arrayBuffer();
    const frames = tiff.decode(bytes);
    if (!frames.length) throw new ExtractError("read_failed");
    if (frames.length > remaining) throw new ExtractError("pages");
    for (const frame of frames) {
      const canvas = surface(Number((frame.t256 as number[])?.[0]), Number((frame.t257 as number[])?.[0]));
      tiff.decodeImage(bytes, frame);
      const ctx = canvas.getContext("2d")!;
      const pixels = ctx.createImageData(canvas.width, canvas.height);
      pixels.data.set(tiff.toRGBA8(frame));
      ctx.putImageData(pixels, 0, 0);
      frame.data = new Uint8Array();
      const output = resize(canvas);
      canvas.width = 0;
      yield output;
    }
  } else if (/\.(heic|heif)$/i.test(file.name) || /^image\/hei[cf]$/.test(file.type)) {
    const { heicTo } = await import("heic-to/next");
    yield await raster(await heicTo({ blob: file, type: "image/png" }));
  } else {
    const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    if (!(head[0] === 137 && head[1] === 80 || head[0] === 255 && head[1] === 216 ||
      String.fromCharCode(...head.slice(8)) === "WEBP")) throw new ExtractError("unsupported");
    yield await raster(file);
  }
}

// Estimate the paper brightness from the upper quartile of each tile.
// Interpolate between tile centres so shadows disappear without visible seams.
export function flattenShadows(gray: Uint8Array, width: number, height: number) {
  const tile = 64;
  const cols = Math.ceil(width / tile), rows = Math.ceil(height / tile);
  const paper = new Uint8Array(cols * rows);
  const hist = new Uint16Array(256);
  let min = 255, max = 0;
  for (let y = 0; y < height; y += tile) {
    for (let x = 0; x < width; x += tile) {
      hist.fill(0);
      const right = Math.min(width, x + tile), bottom = Math.min(height, y + tile);
      for (let j = y; j < bottom; j += 2) {
        for (let k = x; k < right; k += 2) hist[gray[j * width + k]]++;
      }
      let rank = Math.ceil((bottom - y) / 2) * Math.ceil((right - x) / 2) * 0.75;
      let level = 0;
      while (level < 255 && (rank -= hist[level]) > 0) level++;
      min = Math.min(min, level);
      max = Math.max(max, level);
      paper[y / tile * cols + x / tile] = level;
    }
  }
  if (max - min < 35 || max < 105) return;
  const row = new Float32Array(cols);
  for (let y = 0; y < height; y++) {
    const v = Math.max(0, y / tile - 0.5);
    const top = Math.floor(v), bottom = Math.min(rows - 1, top + 1);
    for (let c = 0; c < cols; c++) {
      row[c] = paper[top * cols + c] * (1 - v + top) + paper[bottom * cols + c] * (v - top);
    }
    for (let x = 0; x < width; x++) {
      const u = Math.max(0, x / tile - 0.5);
      const left = Math.floor(u);
      const bg = row[left] + (row[Math.min(cols - 1, left + 1)] - row[left]) * (u - left);
      const i = y * width + x;
      gray[i] = Math.min(255, Math.round(gray[i] * 255 / Math.max(32, bg)));
    }
  }
}

// Only the OCR copy is enhanced. Preserve colour in the source preview.
export function enhance(canvas: HTMLCanvasElement) {
  const { width, height } = canvas;
  const ctx = canvas.getContext("2d")!;
  const pixels = ctx.getImageData(0, 0, width, height);
  const gray = new Uint8Array(width * height);
  const data = pixels.data;
  for (let i = 0; i < gray.length; i++) {
    gray[i] = (data[4*i] * 77 + data[4*i+1] * 150 + data[4*i+2] * 29) >> 8;
  }
  flattenShadows(gray, width, height);
  for (let i = width + 1; i < gray.length - width - 1; i++) {
    const edge = 4 * gray[i] - gray[i-1] - gray[i+1] - gray[i-width] - gray[i+width];
    data[4*i] = data[4*i+1] = data[4*i+2] = (gray[i] - 128) * 1.12 + 128 + edge * 0.18;
  }
  ctx.putImageData(pixels, 0, 0);
}

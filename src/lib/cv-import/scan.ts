import type { Worker, Page } from "tesseract.js";
import { detectKind, ExtractError, extractCvText, type ExtractedText } from "./extract-text";
import { appendLinks, cleanExtractedText, MAX_IMPORT_FILE_BYTES, MAX_IMPORT_TEXT_CHARS, meaningfulLength, MIN_IMPORT_TEXT_CHARS } from "./limits";
import { enhance, images, MAX_PAGES, raster, snapshot, surface, type Crop } from "./images";
import { pageText, readPdfPages } from "./pdf-layout";

export interface SourcePage {
  image?: Blob;
  original?: SourcePage;
  lowResolution?: boolean;
  text: string;
  confidence?: number;
  uncertain?: string[];
}
export interface DocumentSource extends ExtractedText {
  fileName: string | null;
  pages: SourcePage[];
}
export type Progress = (page: number, percent: number) => void;

export function combine(source: DocumentSource, pages: SourcePage[]): DocumentSource {
  const raw = cleanExtractedText(pages.map(p => p.text).join("\n\n"));
  return { ...source, pages, text: raw.slice(0, MAX_IMPORT_TEXT_CHARS), truncated: raw.length > MAX_IMPORT_TEXT_CHARS };
}

// Tesseract can read sideways lines with high confidence, while their boxes
// remain in the source coordinates. Normalize orientation before column sorting.
export function readingAngle(lines: { words: { bbox: { x0: number; y0: number } }[] }[]) {
  const votes = new Map<number, number>();
  for (const { words } of lines) {
    if (words.length < 2) continue;
    const first = words[0].bbox, last = words[words.length - 1].bbox;
    const dx = last.x0 - first.x0, dy = last.y0 - first.y0;
    const angle = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 180 : 0) : (dy > 0 ? 270 : 90);
    votes.set(angle, (votes.get(angle) ?? 0) + words.length);
  }
  return [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
}

export function recognized(data: Page, width: number) {
  const lines = data.blocks?.flatMap(b => b.paragraphs.flatMap(p => p.lines)) ?? [];
  const angle = readingAngle(lines);
  const uncertain = new Set<string>();
  const scale = 600 / width;
  // A gap between individual words is not a column gutter. Keep OCR lines
  // together, splitting only at a gap large enough to separate two cells.
  const marker = /^[e+«»]\s+(?=\p{Lu}\p{Ll}{2})/u;
  const repeatedMarkers = lines.filter(line => marker.test(line.text)).length >= 2;
  const items = lines.flatMap(line => {
    const size = Math.max(1, line.bbox.y1 - line.bbox.y0);
    const parts: typeof line.words[] = [];
    for (const word of line.words) {
      if (word.confidence < 70 && word.text.length > 1) uncertain.add(word.text);
      const last = parts.at(-1);
      if (!last || word.bbox.x0 - last[last.length - 1].bbox.x1 > size * 2.4) parts.push([word]);
      else last.push(word);
    }
    return parts.map(words => {
      const x = words[0].bbox.x0;
      const raw = words.map(w => w.text).join(" ");
      const text = repeatedMarkers ? raw.replace(marker, "• ") : raw;
      return {
        str: text, x: x * scale, y: -line.bbox.y1 * scale,
        width: (words[words.length - 1].bbox.x1 - x) * scale, size: size * scale,
      };
    });
  });
  return {
    angle,
    text: cleanExtractedText(angle ? data.text : pageText(items, 600) || data.text),
    confidence: Math.round(data.confidence), uncertain: [...uncertain].slice(0, 20),
  };
}

// One worker per batch. Terminating a Tesseract worker does not resolve pending jobs.
async function withScanner<T>(signal: AbortSignal, progress: Progress,
  run: (scan: (canvas: HTMLCanvasElement, index: number, auto?: boolean) => Promise<SourcePage>) => Promise<T>) {
  let worker: Worker | undefined;
  let current = 0;
  let rejectJob: (reason: unknown) => void = () => {};
  const abort = () => {
    rejectJob(signal.reason);
    void worker?.terminate();
  };
  // Tesseract can report a language load failure without settling createWorker.
  const guard = async <R>(job: Promise<R>) => {
    const failure = new Promise<never>((_, reject) => { rejectJob = reject; });
    const timer = setTimeout(() => rejectJob(new ExtractError("ocr")), 90_000);
    try { return await Promise.race([job, failure]); }
    finally {
      clearTimeout(timer);
      rejectJob = () => {};
    }
  };
  signal.addEventListener("abort", abort, { once: true });
  try {
    return await run(async (canvas, index, auto = true) => {
      current = index;
      signal.throwIfAborted();
      progress(index, 0);
      try {
        if (!worker) {
          const { createWorker, OEM, PSM } = await import("tesseract.js");
          const base = location.origin + "/ocr";
          signal.throwIfAborted();
          const loading = createWorker(["fra", "eng"], OEM.LSTM_ONLY, {
            workerPath: base + "/worker.min.js", corePath: base, langPath: base,
            workerBlobURL: false, cacheMethod: "none", errorHandler: reason => rejectJob(reason),
            logger: event => {
              if (!signal.aborted && event.status === "recognizing text")
                progress(current, Math.round(event.progress * 100));
            },
          });
          try {
            worker = await guard(loading);
          } catch (error) {
            void loading.then(late => late.terminate(), () => {});
            throw error;
          }
          signal.throwIfAborted();
          await guard(worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO, user_defined_dpi: "250" }));
        }
        const image = await snapshot(canvas);
        enhance(canvas);
        const recognize = async (input: HTMLCanvasElement) => {
          signal.throwIfAborted();
          const { data } = await guard(worker!.recognize(input, { rotateAuto: true }, { blocks: true, text: true }));
          return recognized(data, input.width);
        };
        let best = { ...await recognize(canvas), image };
        canvas.width = 0;
        if (auto && (best.angle || best.confidence < 55 || meaningfulLength(best.text) < 10)) {
          const score = (r: typeof best | Awaited<ReturnType<typeof recognize>>) =>
            r.confidence * Math.min(r.text.length, 80) * (r.angle ? 0.5 : 1);
          for (const angle of new Set([best.angle, 90, 270, 180])) {
            if (!angle) continue;
            signal.throwIfAborted();
            const { canvas: rotated } = await raster(image, angle);
            const result = await recognize(rotated);
            if (score(result) > score(best))
              best = { ...result, image: await snapshot(rotated) };
            rotated.width = 0;
            if (!best.angle && best.confidence >= 80 && best.text.length >= 40) break;
          }
        }
        return best;
      } catch {
        signal.throwIfAborted();
        throw new ExtractError("ocr");
      }
    });
  } finally {
    signal.removeEventListener("abort", abort);
    abort();
  }
}

export function rescan(image: Blob, angle: number, crop: Crop, signal: AbortSignal, progress: Progress) {
  return withScanner(signal, progress, async scan => {
    const { canvas, lowResolution } = await raster(image, angle, crop);
    return { ...await scan(canvas, 1, false), lowResolution };
  });
}

export async function readSources(files: File[], signal: AbortSignal, progress: Progress): Promise<DocumentSource> {
  signal.throwIfAborted();
  const file = files[0];
  if (!file) throw new ExtractError("empty");
  const kind = detectKind(file);
  if (!kind) throw new ExtractError("unsupported");
  if (files.length > MAX_PAGES) throw new ExtractError("pages");
  if (files.length > 1 && files.some(f => detectKind(f) !== "image")) throw new ExtractError("batch");
  if (files.some(f => f.size > MAX_IMPORT_FILE_BYTES)) throw new ExtractError("too_large");
  const fileName = file.name;
  if (kind !== "pdf" && kind !== "image") {
    const source = await extractCvText(file);
    return { ...source, fileName, pages: [{ text: source.text }] };
  }
  const pages: SourcePage[] = [];
  return withScanner(signal, progress, async scan => {
    if (kind === "image") {
      for (const input of files) {
        signal.throwIfAborted();
        if (pages.length >= MAX_PAGES) throw new ExtractError("pages");
        for await (const { canvas, lowResolution } of images(input, MAX_PAGES - pages.length)) {
          const page = await scan(canvas, pages.length + 1);
          pages.push({ ...page, lowResolution });
        }
      }
    } else {
      const { links } = await readPdfPages(new Uint8Array(await file.arrayBuffer()), async (page, layout, count) => {
        signal.throwIfAborted();
        if (count > MAX_PAGES) throw new ExtractError("pages");
        const text = pageText(layout.items, layout.width);
        const readable = text.replace(/[\u0000-\u001f\ufffd]/g, "");
        const native = meaningfulLength(readable) >= MIN_IMPORT_TEXT_CHARS && /[\p{L}]{2}/u.test(readable);
        const { width, height } = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: (native ? 1100 : 2400) / Math.max(width, height) });
        const canvas = surface(viewport.width, viewport.height);
        try {
          const task = page.render({ canvas, canvasContext: canvas.getContext("2d")!, viewport });
          const cancel = () => task.cancel();
          signal.addEventListener("abort", cancel, { once: true });
          try { await task.promise; } finally { signal.removeEventListener("abort", cancel); }
          signal.throwIfAborted();
          if (native) pages.push({ text, image: await snapshot(canvas) });
          else {
            const result = await scan(canvas, pages.length + 1);
            pages.push(meaningfulLength(result.text) > meaningfulLength(readable) ? result : { ...result, text });
          }
        } catch (error) {
          signal.throwIfAborted();
          if (!native && (!text.trim() || error instanceof ExtractError)) throw error;
          pages.push({ text });
        } finally { canvas.width = 0; }
      });
      const last = pages.at(-1);
      if (last) {
        const full = pages.map(p => p.text).join("\n");
        last.text += appendLinks(full, links).slice(full.length);
      }
    }
    return combine({ fileName, kind, pageCount: pages.length, pages, text: "", truncated: false }, pages);
  });
}

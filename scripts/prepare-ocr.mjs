import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";

// Ship all CPU variants. Tesseract loads only the best supported one.
const output = "public/ocr";
mkdirSync(output, { recursive: true });
const copy = (dir, name) => copyFileSync(join("node_modules", dir, name), join(output, name));
copy("tesseract.js/dist", "worker.min.js");
for (const file of readdirSync("node_modules/tesseract.js-core")) {
  if (file.endsWith("-lstm.wasm.js")) copy("tesseract.js-core", file);
}
for (const lang of ["eng", "fra"]) {
  copy("@tesseract.js-data/" + lang + "/4.0.0_best_int", lang + ".traineddata.gz");
}

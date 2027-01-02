/* Sprint 12: on-device text recognition for the document scanner. Tesseract (vendor/ocr, Apache-2.0) runs in a
   worker in this browser: the image is read here and never uploaded; only the text you then choose to save reaches
   the server. The engine (about 6 MB, cached by the browser for a week) loads the first time you scan. */
let worker = null, idleTimer = null, loading = null;

/** Does this browser run WebAssembly SIMD (the faster engine build)? Same check as wasm-feature-detect. */
export function hasSimd() {
  try { return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])); } catch { return false; }
}
const loadScript = (src) => new Promise((resolve, reject) => { if (window.Tesseract) return resolve(); const s = document.createElement("script"); s.src = src; s.onload = () => resolve(); s.onerror = () => reject(new Error("The text reader couldn't load")); document.head.append(s); });

async function getWorker(onProgress) {
  if (worker) return worker;
  if (!loading) loading = (async () => {
    if (typeof WebAssembly !== "object") throw new Error("This browser can't run the text reader");
    await loadScript("/vendor/ocr/tesseract.min.js");
    const core = `/vendor/ocr/tesseract-core-${hasSimd() ? "simd-" : ""}lstm.js`;
    worker = await window.Tesseract.createWorker("eng", 1, { workerPath: "/vendor/ocr/worker.min.js", corePath: core, langPath: "/vendor/ocr", workerBlobURL: false, gzip: true, logger: (m) => onProgressRef?.(m) });
    return worker;
  })().finally(() => { loading = null; });
  onProgressRef = onProgress;
  return loading;
}
let onProgressRef = null;

/** Read the text in an image (File or Blob). → { text, confidence } ; onProgress({ status, progress 0..1 }) */
export async function readImage(file, onProgress = () => {}) {
  clearTimeout(idleTimer);
  onProgressRef = onProgress;
  const w = await getWorker(onProgress);
  const { data } = await w.recognize(file);
  idleTimer = setTimeout(() => { worker?.terminate(); worker = null; }, 120_000); // free the memory when not scanning
  return { text: data.text || "", confidence: Math.round(data.confidence || 0) };
}

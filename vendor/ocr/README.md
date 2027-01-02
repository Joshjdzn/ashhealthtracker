# On-device text recognition (vendored)

Used by Ash HQ's document scanner (`js/hq/ocr.js`). Everything runs in your browser; images are never uploaded.

| File | From | Version | Licence |
|---|---|---|---|
| `tesseract.min.js`, `worker.min.js` | npm `tesseract.js` | 7.0.0 | Apache-2.0 (`LICENSE-tesseract.js.md`); bundled notices: regenerator-runtime (MIT), buffer (MIT), ieee754 (BSD-3-Clause), zlib.js (MIT) |
| `tesseract-core-simd-lstm.{js,wasm}`, `tesseract-core-lstm.{js,wasm}` | npm `tesseract.js-core` | 7.0.0 | Apache-2.0 (`LICENSE-tesseract-core.txt`) |
| `eng.traineddata.gz` | npm `@tesseract.js-data/eng`, `4.0.0_best_int` (from Tesseract's tessdata_best) | 1.0.0 | package MIT; model Apache-2.0 |

To update: install those packages at the new versions and copy the same files here (the SIMD build is chosen in the page; the plain build is the fallback).

// Reads text from a photo on the user's own device with tesseract.js (WebAssembly).
// No server, no paid API: the worker, the engine and the Vietnamese language data are
// served from /ocr (see public/ocr). The photo never leaves the browser.
export const OCR_MAX_CHARS = 3000;
const MIN_CONFIDENCE = 35;

// A word like "KRõng'BRsf" or "tiệF" is a misread: real Vietnamese words have no capital after a small letter.
// A line containing one is dropped, so noise is never shown as a quote or matched by a rule.
const isGarbled = (word) => /\p{Ll}\p{Lu}|\p{L}['’`]\p{L}/u.test(word);

// Pure helper (unit-tested): turns raw OCR output into clean lines.
export function cleanOcrText(raw) {
  const lines = String(raw ?? '')
    .normalize('NFC')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f​-‏﻿]/g, '')
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    // Lines made only of symbols are scanner noise, not text.
    .filter((line) => /[\p{L}\p{N}]/u.test(line))
    .filter((line) => !line.split(' ').some(isGarbled));
  return lines.join('\n').slice(0, OCR_MAX_CHARS);
}

// Joins the text of several photos for the analyser, labelling each one.
export function joinOcr(parts) {
  return parts
    .map((part, index) => ({ index, text: cleanOcrText(part?.text ?? part) }))
    .filter((part) => part.text)
    .map((part) => `[Chữ đọc từ ảnh #${part.index + 1}]\n${part.text}`)
    .join('\n\n');
}

let workerPromise = null;

function getWorker() {
  if (!workerPromise) {
    const base = `${import.meta.env?.BASE_URL ?? '/'}ocr`.replace(/\/{2,}/g, '/');
    workerPromise = import('tesseract.js')
      .then(({ createWorker }) => createWorker('vie', 1, {
        workerPath: `${base}/worker.min.js`,
        corePath: `${base}/core`,
        langPath: base,
        gzip: true,
      }))
      .catch((failure) => {
        workerPromise = null; // Allow a retry after a failed load.
        throw failure;
      });
  }
  return workerPromise;
}

// Returns { text, confidence }. `text` is '' when nothing readable was found.
export async function recognizeImage(source) {
  const worker = await getWorker();
  const { data } = await worker.recognize(source);
  const text = cleanOcrText(data.text);
  return { text: data.confidence >= MIN_CONFIDENCE ? text : '', confidence: Math.round(data.confidence) };
}

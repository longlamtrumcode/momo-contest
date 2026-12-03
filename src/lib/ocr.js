// Reads text from a photo on the user's own device with tesseract.js (WebAssembly).
// No server, no paid API: the worker, the engine and the Vietnamese language data are
// served from /ocr (see public/ocr). The photo never leaves the browser.
export const OCR_MAX_CHARS = 3000;
const MIN_CONFIDENCE = 25;

// A word like "KRõng'BRsf" or "tiệF" is a misread: real Vietnamese words have no capital after a small letter.
// Brand and tech spellings are exempt: MoMo, ZaloPay, VietQR, iPhone, eKYC, VNeID.
const BRAND = /^(?:\p{Lu}\p{Ll}+){2,}\p{Lu}{0,4}$|^(?:\p{Lu}\p{Ll}+)+\p{Lu}{2,4}$|^\p{Ll}\p{Lu}+\p{Ll}*$|^\p{Lu}{2,}\p{Ll}+\p{Lu}{1,3}$/u;
const isGarbled = (word) => /\p{L}['’`]\p{L}/u.test(word) || (/\p{Ll}\p{Lu}/u.test(word) && !BRAND.test(word.replace(/[^\p{L}]/gu, '')));

// Pure helper (unit-tested): turns raw OCR output into clean lines.
export function cleanOcrText(raw) {
  const lines = String(raw ?? '')
    .normalize('NFC')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f​-‏﻿]/g, '')
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    // Lines made only of symbols are scanner noise, not text.
    .filter((line) => /[\p{L}\p{N}]/u.test(line))
    // Icons, QR frames and status bars come out as lines full of #, ®, «, | and similar marks.
    .filter((line) => /https?:|www\./i.test(line) || !/[#$^*{}|<>~_\«»®©¡™•¤]/.test(line))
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

const OCR_MAX_SIDE = 2400;
const OCR_MIN_SHORT = 1100;

// Draws the photo for the OCR engine. Dark-mode chats and coloured bubbles are the usual failure,
// so the darkest colour channel is used as grey (white text on a blue bubble stays high-contrast),
// dark pictures are inverted and the contrast is stretched. Measured on light and dark chat screenshots.
export function drawForOcr(bitmap, { enhance = true, grey = 'min' } = {}) {
  // Small screenshots (a 380 px wide phone capture) are enlarged: the engine reads text best at about 1000+ px wide.
  const shortest = Math.min(bitmap.width, bitmap.height);
  const scale = Math.min(OCR_MAX_SIDE / Math.max(bitmap.width, bitmap.height), Math.max(1, OCR_MIN_SHORT / shortest));
  const canvas = Object.assign(document.createElement('canvas'), {
    width: Math.max(1, Math.round(bitmap.width * scale)),
    height: Math.max(1, Math.round(bitmap.height * scale)),
  });
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  if (!enhance) return canvas;

  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const px = image.data;
  const hist = new Array(256).fill(0);
  let sum = 0;
  for (let i = 0; i < px.length; i += 4) {
    // 'min' keeps white text on a coloured bubble; 'luma' keeps coloured links on a dark background.
    const value = Math.round(grey === 'min' ? Math.min(px[i], px[i + 1], px[i + 2]) : 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]);
    px[i] = value;
    hist[value] += 1;
    sum += value;
  }
  const total = px.length / 4;
  const invert = sum / total < 110;
  const edge = (from, step) => {
    let seen = 0;
    for (let v = from; v >= 0 && v <= 255; v += step) {
      seen += hist[v];
      if (seen > total * 0.01) return v;
    }
    return from;
  };
  const low = edge(0, 1);
  const high = edge(255, -1);
  const span = high - low;
  for (let i = 0; i < px.length; i += 4) {
    let grey = span > 20 ? Math.max(0, Math.min(255, ((px[i] - low) * 255) / span)) : px[i];
    if (invert) grey = 255 - grey;
    px[i] = px[i + 1] = px[i + 2] = grey;
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

async function recognize(worker, bitmap, options) {
  const { data } = await worker.recognize(drawForOcr(bitmap, options));
  return { text: cleanOcrText(data.text), confidence: data.confidence };
}

const words = (line) => new Set((line.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/[a-z0-9]{2,}/g)) ?? []);

// Adds the lines of `extra` that the main reading did not already contain (a line counts as present
// when most of its words appear together in one main line). Pure, unit-tested.
export function mergeLines(main, extra) {
  const mainLines = String(main).split('\n').filter(Boolean);
  const known = mainLines.map(words);
  const added = [];
  for (const line of String(extra).split('\n').filter(Boolean)) {
    const w = words(line);
    if (!w.size) continue;
    const covered = known.some((k) => [...w].filter((x) => k.has(x)).length / w.size >= 0.7);
    if (!covered) {
      added.push(line);
      known.push(w);
    }
  }
  return [...mainLines, ...added].join('\n');
}

// Returns { text, confidence }. `text` is '' when nothing readable was found. Throws when the engine
// cannot start (callers show that as an error, not as "no text").
export async function recognizeImage(blob) {
  const worker = await getWorker();
  const bitmap = await createImageBitmap(blob);
  try {
    // Two readings with different greyscale: each one misses lines the other finds (checked on a dark
    // SMS with a blue link and on white-on-blue chat bubbles).
    const dark = await recognize(worker, bitmap, { enhance: true, grey: 'min' });
    const luma = await recognize(worker, bitmap, { enhance: true, grey: 'luma' });
    const best = { text: mergeLines(dark.text, luma.text), confidence: Math.max(dark.confidence, luma.confidence) };
    // A flat or unusual picture can be damaged by the enhancement: try the untouched one too.
    if (best.text.replace(/\s/g, '').length < 25) {
      const plain = await recognize(worker, bitmap, { enhance: false });
      if (plain.text.length > best.text.length) Object.assign(best, plain);
    }
    return { text: best.confidence >= MIN_CONFIDENCE ? best.text : '', confidence: Math.round(best.confidence) };
  } finally {
    bitmap.close();
  }
}

// Prepares a photo in the browser: shrinks it to JPEG and reads a QR code in it.
export const MAX_SIDE = 1568;
const SCAN_SIDE = 2400;

export function fitSize(width, height, max = MAX_SIDE) {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

function draw(bitmap, max) {
  const { width, height } = fitSize(bitmap.width, bitmap.height, max);
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.fillStyle = '#fff'; // JPEG has no transparency.
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0, width, height);
  return { canvas, context, width, height };
}

async function readQr(bitmap) {
  try {
    const { default: jsQR } = await import('jsqr');
    // A small code may need the larger size, a noisy one may only read after shrinking.
    for (const max of [MAX_SIDE, SCAN_SIDE, 900]) {
      const { context, width, height } = draw(bitmap, max);
      const found = jsQR(context.getImageData(0, 0, width, height).data, width, height);
      if (found?.data) return found.data.trim();
    }
  } catch {
    // The photo can still be analysed without the QR text.
  }
  return '';
}

export async function prepareImage(file) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('Không đọc được ảnh này. Hãy chọn ảnh JPG, PNG hoặc WebP.');
  }
  try {
    const url = draw(bitmap, MAX_SIDE).canvas.toDataURL('image/jpeg', 0.85);
    return { media_type: 'image/jpeg', data: url.slice(url.indexOf(',') + 1), preview: url, qrPayload: await readQr(bitmap) };
  } finally {
    bitmap.close();
  }
}

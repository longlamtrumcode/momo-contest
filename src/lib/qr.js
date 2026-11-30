// Parses the text of an EMV merchant-presented payment QR (the layout VietQR uses).
// A valid CRC only shows the text is internally consistent. It says nothing about who receives the money.
import { banks } from '../data/banks.js';

const VIETQR_GUID = 'A000000727';
const services = { QRIBFTTA: 'Chuyển đến số tài khoản', QRIBFTTC: 'Chuyển đến số thẻ', QRPUSH: 'Thanh toán cho đơn vị bán hàng' };

// CRC-16/CCITT-FALSE: polynomial 0x1021, initial value 0xFFFF.
export function crc16(text) {
  let crc = 0xffff;
  for (const byte of new TextEncoder().encode(text)) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

// Returns a Map of tag -> value, or null when the structure is broken.
function readFields(text) {
  const fields = new Map();
  let at = 0;
  while (at < text.length) {
    const header = text.slice(at, at + 4);
    if (!/^\d{4}$/.test(header)) return null;
    const tag = header.slice(0, 2);
    const length = Number(header.slice(2));
    const value = text.slice(at + 4, at + 4 + length);
    if (value.length !== length || fields.has(tag)) return null;
    fields.set(tag, value);
    at += 4 + length;
  }
  return fields;
}

const cleanPayload = (content) => String(content).replace(/[\r\n]+/g, '').trim();

export const looksLikePaymentQr = (content) => cleanPayload(content).startsWith('000201');

export function parsePaymentQr(content) {
  const payload = cleanPayload(content);
  const fields = readFields(payload);
  // The CRC field must exist, be four characters long and come last.
  if (!fields || fields.get('00') !== '01' || !/6304[0-9A-Fa-f]{4}$/.test(payload) || [...fields.keys()].at(-1) !== '63') return null;

  let account = null;
  // Tags 26 to 51 hold merchant account information; VietQR normally uses 38.
  for (const [tag, value] of fields) {
    if (Number(tag) < 26 || Number(tag) > 51) continue;
    const merchant = readFields(value);
    if (merchant?.get('00') !== VIETQR_GUID) continue;
    const beneficiary = readFields(merchant.get('01') ?? '');
    account = { bin: beneficiary?.get('00') ?? '', number: beneficiary?.get('01') ?? '', service: merchant.get('02') ?? '' };
    break;
  }

  const extra = readFields(fields.get('62') ?? '') ?? new Map();
  return {
    crcValid: crc16(payload.slice(0, -4)) === fields.get('63').toUpperCase(),
    vietqr: Boolean(account?.bin && account.number),
    bin: account?.bin ?? '',
    bank: banks[account?.bin] ?? '',
    account: account?.number ?? '',
    service: services[account?.service] ?? account?.service ?? '',
    amount: fields.get('54') ?? '',
    currency: fields.get('53') === '704' ? 'VND' : fields.get('53') ?? '',
    name: fields.get('59') ?? '',
    city: fields.get('60') ?? '',
    bill: extra.get('01') ?? '',
    memo: extra.get('08') ?? '',
    reusable: fields.get('01') === '11',
  };
}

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

// Hard checks on a payment QR, run before any AI. Each check is deterministic and explainable.
// `expected` is what the payer believes they are paying (shop signage, invoice, chat): { bank_bin, account, name }.
// A mismatch there is the signature of an overlaid ("dán đè") QR sticker.
const strip = (value) => String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toUpperCase().replace(/[^A-Z0-9]/g, '');

export function checkPaymentQr(content, expected = null) {
  const payload = cleanPayload(content);
  const qr = parsePaymentQr(payload);
  const checks = [];
  const add = (id, pass, detail, points = 0) => checks.push({ id, pass, detail, points: pass ? 0 : points });

  add('tlv', Boolean(qr), qr ? 'Cấu trúc EMVCo TLV đọc được, trường 63 (CRC) nằm cuối.' : 'Cấu trúc TLV hỏng hoặc thiếu trường CRC.', 40);
  if (!qr) return { qr: null, checks, points: 40 };

  add('crc', qr.crcValid, qr.crcValid ? 'CRC-16/CCITT-FALSE khớp.' : 'CRC không khớp: chuỗi đã bị sửa hoặc chép thiếu.', 60);
  add('vietqr', qr.vietqr, qr.vietqr ? 'Có GUID NAPAS A000000727, BIN và số tài khoản.' : 'Không có khối VietQR (GUID A000000727) hợp lệ.', 10);
  if (qr.vietqr) {
    add('bin', Boolean(qr.bank), qr.bank ? `BIN ${qr.bin} là ${qr.bank}.` : `BIN ${qr.bin} không có trong danh sách ngân hàng VietQR.`, 35);
    add('account-format', /^[0-9A-Z]{6,19}$/i.test(qr.account), `Số tài khoản/thẻ: ${qr.account || '(trống)'}.`, 15);
  }
  const fields = readFields(payload);
  // Tag 01: 11 = static (reusable, payer types the amount), 12 = dynamic (one payment, amount in tag 54).
  const initiation = fields.get('01');
  if (initiation !== '11' && initiation !== '12') {
    add('initiation', false, `Trường 01 (kiểu mã) là ${initiation ? `"${initiation}"` : '(thiếu)'}, phải là 11 (tĩnh) hoặc 12 (động).`, 15);
  } else if (initiation === '12' && !fields.get('54')) {
    add('initiation', false, 'Mã động (01 = 12) nhưng không có số tiền (trường 54).', 15);
  } else {
    add('initiation', true, initiation === '12' ? 'Mã động (01 = 12), có số tiền.' : 'Mã tĩnh (01 = 11).');
  }
  const name = fields.get('59') ?? '';
  add('name-length', name.length <= 25, `Tên người nhận (trường 59) dài ${name.length}/25 ký tự.`, 10);
  const additional = fields.get('62');
  if (additional != null) {
    const ok = additional.length <= 99 && readFields(additional) !== null;
    add('additional-data', ok, ok ? `Trường 62 dài ${additional.length}/99 ký tự, cấu trúc con đọc được.` : `Trường 62 dài ${additional.length}/99 ký tự hoặc cấu trúc con hỏng.`, 10);
  }
  add('currency', !fields.get('53') || fields.get('53') === '704', `Mã tiền tệ ${fields.get('53') || '(trống)'} (704 = VND).`, 15);
  add('country', !fields.get('58') || fields.get('58') === 'VN', `Mã quốc gia ${fields.get('58') || '(trống)'}.`, 10);
  add('amount', !qr.amount || /^\d+(\.\d{1,2})?$/.test(qr.amount), qr.amount ? `Số tiền ${qr.amount}.` : 'Không cố định số tiền.', 15);

  if (expected && (expected.account || expected.bank_bin || expected.name)) {
    if (expected.account) {
      const same = strip(expected.account) === strip(qr.account);
      add('expected-account', same, same ? 'Số tài khoản trong QR trùng thông tin người nhận bạn mong đợi.' : `QR trỏ tới tài khoản ${qr.account}, khác tài khoản người nhận bạn mong đợi (${expected.account}). Dấu hiệu QR bị dán đè.`, 80);
    }
    if (expected.bank_bin) {
      const same = String(expected.bank_bin) === qr.bin;
      add('expected-bank', same, same ? 'Ngân hàng trùng khớp.' : `QR thuộc ${qr.bank || `BIN ${qr.bin}`}, khác ngân hàng mong đợi (BIN ${expected.bank_bin}).`, 40);
    }
    if (expected.name && qr.name) {
      const a = strip(expected.name);
      const b = strip(qr.name);
      const same = a.includes(b) || b.includes(a);
      add('expected-name', same, same ? 'Tên trong QR khớp tên người nhận.' : `Tên trong QR (${qr.name}) khác người nhận mong đợi (${expected.name}).`, 30);
    }
  }
  return { qr, checks, points: Math.min(100, checks.reduce((sum, c) => sum + c.points, 0)) };
}

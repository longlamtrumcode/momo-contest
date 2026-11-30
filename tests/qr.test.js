import assert from 'node:assert/strict';
import test from 'node:test';
import { onRequest } from '../functions/api/analyze.js';
import { normalizeAnalysis } from '../src/lib/api.js';
import { crc16, checkPaymentQr, parsePaymentQr } from '../src/lib/qr.js';
import { analyzeLocally } from '../src/lib/rules.js';
import { check, tamper, vietqr, withBadCrc } from './helpers/vietqr.js';

const field = (tag, value) => `${tag}${String(value.length).padStart(2, '0')}${value}`;

// Synthetic VietQR payload with a dummy account number.
function build({ bin = '970416', account = '00009999', memo = 'thanh toan don hang', amount = '180000' } = {}) {
  const merchant = field('00', 'A000000727') + field('01', field('00', bin) + field('01', account)) + field('02', 'QRIBFTTA');
  const body = [field('00', '01'), field('01', '12'), field('38', merchant), field('53', '704'), field('54', amount), field('58', 'VN'), field('62', field('08', memo))].join('');
  return `${body}6304${crc16(`${body}6304`)}`;
}

test('CRC matches the CRC-16/CCITT-FALSE check value', () => {
  assert.equal(crc16('123456789'), '29B1');
});

test('reads bank, account, amount and memo', () => {
  const qr = parsePaymentQr(`  ${build()}\n`);
  assert.deepEqual(
    [qr.crcValid, qr.vietqr, qr.bank, qr.bin, qr.account, qr.amount, qr.currency, qr.memo, qr.reusable],
    [true, true, 'ACB', '970416', '00009999', '180000', 'VND', 'thanh toan don hang', false],
  );
  assert.equal(parsePaymentQr(build({ bin: '999999' })).bank, '');
});

test('a valid code is "unknown", never safe', () => {
  const result = analyzeLocally(build());
  assert.equal(result.risk_level, 'unknown');
  assert.match(result.summary, /không xác nhận người nhận/);
});

test('an edited code is flagged', () => {
  const result = analyzeLocally(build().replace('00009999', '00001111'));
  assert.equal(result.qr.crcValid, false);
  assert.equal(result.risk_level, 'high');
});

test('broken structure is reported without guessing', () => {
  for (const payload of ['000201', build().slice(0, -6), `${build()}00`, '000201389900', '0002016304ABCD0102AA']) {
    assert.equal(parsePaymentQr(payload), null, payload);
    const result = analyzeLocally(payload);
    assert.equal(result.risk_level, 'unknown');
    assert.match(result.summary, /chưa kiểm tra được/);
  }
});

test('suspicious memo and link inside the code are checked', () => {
  const result = analyzeLocally(build({ memo: 'nhan qua http://momo-x.example' }));
  assert.ok(result.evidence.some((item) => /momo/.test(item.signal)));
});

test('API returns QR details that survive the adapter', async () => {
  for (const content of [build(), build().slice(0, -6)]) {
    const response = await onRequest({
      env: {},
      request: new Request('https://x.test/api/analyze', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ input_type: 'qr', content, source: 'web' }),
      }),
    });
    const result = normalizeAnalysis(await response.json());
    const parsed = parsePaymentQr(content);
    assert.equal(result.qr?.account ?? null, parsed?.account ?? null);
    assert.equal(result.risk_level, 'unknown');
    assert.match(result.summary, parsed ? /CRC/ : /chưa kiểm tra được/);
  }
});

// ---- VietQR hard checks (TASK 2) -----------------------------------------------------------------
const failed = (report) => report.checks.filter((c) => !c.pass).map((c) => c.id).sort();
const expected = { bank_bin: '970436', account: '0011009999', name: 'NGUYEN VAN A' };

const cases = [
  // [name, payload, expected recipient or null, ids that must fail ([] = all pass)]
  ['valid static code', vietqr(), null, []],
  ['valid dynamic code with amount', vietqr({ initiation: '12', amount: '150000' }), null, []],
  ['valid code with memo and bill', vietqr({ memo: 'thanh toan don 123', bill: 'HD001' }), null, []],
  ['valid amount with 2 decimals', vietqr({ amount: '1000.50' }), null, []],
  ['lower-case CRC is accepted', (() => { const p = vietqr(); return p.slice(0, -4) + p.slice(-4).toLowerCase(); })(), null, []],
  ['matches the expected recipient', vietqr(), expected, []],
  ['"Nguyễn Văn A" matches "NGUYEN VAN A"', vietqr(), { ...expected, name: 'Nguyễn Văn A' }, []],
  ['account typed with spaces still matches', vietqr(), { account: '0011 0099 99' }, []],
  ['name exactly 25 characters', vietqr({ name: 'CONG TY TNHH THUONG MAI A' }), null, []],
  ['wrong CRC', withBadCrc(vietqr()), null, ['crc']],
  ['account edited after the CRC was computed', tamper(vietqr(), '0011009999', '0011009990'), null, ['crc']],
  ['dynamic code without amount', vietqr({ initiation: '12' }), null, ['initiation']],
  ['initiation 13 is not valid', vietqr({ initiation: '13' }), null, ['initiation']],
  ['initiation tag missing', vietqr({ initiation: null }), null, ['initiation']],
  ['name longer than 25 characters', vietqr({ name: 'CONG TY TNHH THUONG MAI AB' }), null, ['name-length']],
  ['broken sub-fields in tag 62', vietqr({ additional: '08XXabc' }), null, ['additional-data']],
  ['unknown BIN', vietqr({ bin: '999999' }), null, ['bin']],
  ['negative amount', vietqr({ amount: '-50000' }), null, ['amount']],
  ['amount with letters', vietqr({ amount: '5O000' }), null, ['amount']],
  ['amount with thousands separator', vietqr({ amount: '1,000' }), null, ['amount']],
  ['foreign currency', vietqr({ currency: '840' }), null, ['currency']],
  ['foreign country', vietqr({ country: 'US' }), null, ['country']],
  ['account number too short', vietqr({ account: '123' }), null, ['account-format']],
  ['not a VietQR merchant block', vietqr({ guid: 'A000000999' }), null, ['vietqr']],
  ['overlay: other account', vietqr({ account: '9999000111', name: 'TRAN THI B' }), expected, ['expected-account', 'expected-name']],
  ['overlay: same account number, other bank', vietqr({ bin: '970407' }), expected, ['expected-bank']],
  ['overlay: other name only', vietqr({ name: 'TRAN THI B' }), expected, ['expected-name']],
];

for (const [name, payload, exp, ids] of cases) {
  test(`VietQR: ${name}`, () => {
    const report = checkPaymentQr(payload, exp);
    assert.ok(report.qr, 'should parse');
    assert.deepEqual(failed(report), [...ids].sort(), JSON.stringify(report.checks.filter((c) => !c.pass)));
    assert.equal(report.points, Math.min(100, report.checks.reduce((s, c) => s + c.points, 0)));
  });
}

test('VietQR: truncated, duplicated-tag and non-EMV strings do not parse', () => {
  const full = vietqr({ amount: '50000' });
  for (const payload of [
    full.slice(0, -10), // cut inside the CRC
    full.slice(0, 40), // cut inside the merchant block
    vietqr({ extra: '5405500000' }), // tag 54 twice
    vietqr({ extra: '0002AB' }), // tag 00 twice
    'https://momo.vn/pay', // not EMV
    `${full}00`, // trailing garbage after the CRC
  ]) {
    const report = checkPaymentQr(payload);
    assert.equal(report.qr, null, payload);
    assert.equal(check(report, 'tlv').pass, false);
    assert.equal(report.points, 40);
  }
});

test('VietQR: tag 62 at its 99-character maximum is accepted', () => {
  const memo = 'x'.repeat(95); // 4-character sub-field header + 95 = 99
  const report = checkPaymentQr(vietqr({ memo }));
  assert.equal(check(report, 'additional-data').pass, true);
  assert.match(check(report, 'additional-data').detail, /99\/99/);
  assert.equal(report.qr.memo, memo);
});

test('VietQR: overlay sticker gives critical with the overlay legal fact', () => {
  const result = analyzeLocally('Thanh toán tại quầy', { qrPayload: vietqr({ account: '9999000111', name: 'TRAN THI B' }), expected });
  assert.equal(result.risk_level, 'critical');
  assert.ok(result.layers.legal_facts.some((f) => f.id === 'qr-overlay'));
  const ok = analyzeLocally('Thanh toán tại quầy', { qrPayload: vietqr(), expected: { ...expected, name: 'Nguyễn Văn A' } });
  assert.equal(ok.risk_level, 'unknown');
});

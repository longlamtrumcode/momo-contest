import assert from 'node:assert/strict';
import test from 'node:test';
import { onRequest } from '../functions/api/analyze.js';
import { normalizeAnalysis } from '../src/lib/api.js';
import { crc16, parsePaymentQr } from '../src/lib/qr.js';
import { analyzeLocally } from '../src/lib/rules.js';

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

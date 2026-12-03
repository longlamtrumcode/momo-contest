import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { onRequest } from '../functions/api/analyze.js';
import { buildRequest, errorMessage, normalizeAnalysis } from '../src/lib/api.js';
import { cleanPhone, smsLink } from '../src/lib/contact.js';
import { segments } from '../src/lib/highlight.js';
import { fitSize } from '../src/lib/image.js';
import { analyzeLocally } from '../src/lib/rules.js';
import { demos } from '../src/data/demos.js';
import { featured } from '../src/data/featured.js';

const sample = (name) => JSON.parse(readFileSync(new URL(`../docs/examples/${name}.json`, import.meta.url), 'utf8'));

test('adapter keeps the v2 fields', () => {
  const payload = sample('response.message.ai');
  const result = normalizeAnalysis(payload);
  assert.equal(result.analyzed_text, payload.analyzed_text);
  assert.equal(result.layers.manipulation.length, payload.layers.manipulation.length);
  assert.equal(result.layers.legal_facts.length, payload.layers.legal_facts.length);
  assert.equal(result.layers.risk.engine, 'rules+ai');
  assert.equal(result.engine, payload.engine);
  assert.equal(result.model, payload.model);
  assert.equal(result.latency_ms, payload.latency_ms);
  assert.deepEqual(result.trace.map((item) => item.ms), payload.trace.map((item) => item.ms));
  assert.equal(result.guardrail.injection_detected, payload.guardrail.injection_detected);
  const qr = normalizeAnalysis(sample('response.qr-overlay.rules'));
  assert.ok(qr.qr_checks.some((check) => check.id === 'expected-account' && !check.pass));
});

test('adapter drops highlights whose offsets do not match, and non-https links', () => {
  const result = normalizeAnalysis({
    risk_level: 'high',
    analyzed_text: '  chuyển tiền ngay',
    layers: {
      manipulation: [
        { quote: 'chuyển tiền', start: 2, end: 13 },
        { quote: 'chuyển tiền', start: 0, end: 11 },
        { quote: 'bịa ra', start: 2, end: 8 },
        { quote: 'ngay', start: '14', end: 18 },
      ],
      legal_facts: [{ statement: 's', source_url: 'javascript:alert(1)', verified: 'yes' }],
    },
  });
  assert.deepEqual(result.layers.manipulation.map((item) => item.start), [2]);
  assert.deepEqual([result.layers.legal_facts[0].source_url, result.layers.legal_facts[0].verified], ['', false]);
});

test('demo fixtures and local rules share the same shape', () => {
  for (const input of [demos[0].result, analyzeLocally('Đọc cho em mã OTP'), analyzeLocally('xin chào')]) {
    const result = normalizeAnalysis(input);
    assert.ok(Array.isArray(result.layers.manipulation) && Array.isArray(result.qr_checks) && Array.isArray(result.image_findings));
    assert.equal(result.risk_level, input.risk_level);
  }
});

test('highlight pieces rebuild the text, with overlaps', () => {
  const text = 'abcdefghij';
  const pieces = segments(text, [{ start: 1, end: 8, tactic: 'a' }, { start: 3, end: 5, tactic: 'b' }]);
  assert.equal(pieces.map((piece) => piece.text).join(''), text);
  assert.equal(pieces.find((piece) => piece.text === 'de').spans[0].tactic, 'b');
  assert.deepEqual(pieces[0].spans, []);
});

test('request body and error messages', () => {
  assert.deepEqual(buildRequest({ mode: 'message', content: ' a ', expected: { account: ' ', name: '' } }), { input_type: 'message', content: 'a', source: 'web' });
  const full = buildRequest({ mode: 'image', content: '', qrPayload: '000201', expected: { account: '1', name: 'A' }, image: { media_type: 'image/jpeg', data: 'x', preview: 'data:' } });
  assert.deepEqual(full.image, { media_type: 'image/jpeg', data: 'x' });
  assert.deepEqual(full.expected_recipient, { account: '1', name: 'A' });
  assert.match(errorMessage(429), /thử lại sau 1 phút/);
  assert.match(errorMessage(500), /Chưa có kết luận nào/);
});

test('trusted contact number and image size', () => {
  assert.equal(cleanPhone('090 123.4567'), '0901234567');
  assert.equal(cleanPhone('+84 901 234 567'), '+84901234567');
  for (const bad of ['', '113', 'abc', '0901234567?body=x', null]) assert.equal(cleanPhone(bad), '', String(bad));
  assert.equal(smsLink('0901234567', 'a & b'), 'sms:0901234567?body=a%20%26%20b');
  assert.deepEqual(fitSize(4000, 3000), { width: 1568, height: 1176 });
  assert.deepEqual(fitSize(800, 600), { width: 800, height: 600 });
});

test('the four one-click payloads are accepted by the API', async () => {
  assert.equal(featured.length, 4);
  for (const item of featured) {
    const image = item.imageUrl ? { media_type: 'image/png', data: readFileSync(new URL(`../public${item.imageUrl}`, import.meta.url)).toString('base64') } : undefined;
    const response = await onRequest({
      env: {},
      request: new Request('https://x.test/api/analyze', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(buildRequest({ ...item, image })) }),
    });
    assert.equal(response.status, 200, item.id);
    const result = normalizeAnalysis(await response.json());
    assert.ok(['medium', 'high', 'critical'].includes(result.risk_level), `${item.id}: ${result.risk_level}`);
  }
});

test('OCR cleaning drops noise lines and keeps real text', async () => {
  const { cleanOcrText, joinOcr } = await import('../src/lib/ocr.js');
  const raw = "NGÂN HÀNG DEMO\n  Số tài khoản nhận 0000 1111 2222 \n\n— — —\nDữ Tiểũ tông hợp cũo cuộc thi KRõng'BRsf Bien Tai tiệF\nMã giao dịch FT2633 5XXXX";
  assert.equal(cleanOcrText(raw), 'NGÂN HÀNG DEMO\nSố tài khoản nhận 0000 1111 2222\nMã giao dịch FT2633 5XXXX');
  assert.equal(cleanOcrText(null), '');
  assert.equal(joinOcr(['', 'abc', { text: 'xyz' }]), '[Chữ đọc từ ảnh #2]\nabc\n\n[Chữ đọc từ ảnh #3]\nxyz');
});

test('OCR cleaning keeps brand spellings such as MoMo and VietQR', async () => {
  const { cleanOcrText } = await import('../src/lib/ocr.js');
  const text = 'Tài khoản MoMo của anh bị khóa\nQuét VietQR hoặc ZaloPay\nXác thực eKYC trên iPhone\nVNeID và MBBank';
  assert.equal(cleanOcrText(text), text);
  assert.equal(cleanOcrText("Dữ Tiểũ cũo thi KRõng'BRsf Bien\nSố 0123"), 'Số 0123');
});

test('OCR cleaning drops icon noise but keeps links and short chat words', async () => {
  const { cleanOcrText } = await import('../src/lib/ocr.js');
  const text = 'Eifcxr.#l\n®@G ® ¡ni ca\nok fen\nck chưa đó\nhttps://a.example/x?q=1&b=2';
  assert.equal(cleanOcrText(text), 'ok fen\nck chưa đó\nhttps://a.example/x?q=1&b=2');
});

test('OCR merge keeps lines found by only one reading and skips near-duplicates', async () => {
  const { mergeLines } = await import('../src/lib/ocr.js');
  const main = 'Tai khoan cua ban da mo dich vu\n2 gio. Neu khong phai ban mo';
  const extra = 'Tai khoan cua ban da mo dich vu\nhttps://techcombank.vn-pl.top de huy\nNeu khong phai ban mo dich';
  assert.equal(mergeLines(main, extra), `${main}\nhttps://techcombank.vn-pl.top de huy`);
  assert.equal(mergeLines('', 'abc def'), 'abc def');
});

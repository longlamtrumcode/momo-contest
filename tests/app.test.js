import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeAnalysis } from '../src/lib/api.js';
import { analyzeLocally, inspectUrl } from '../src/lib/rules.js';
import { levelFromScore } from '../src/lib/risk.js';
import { buildReport } from '../src/lib/report.js';
import { demos } from '../src/data/demos.js';

test('payloads without a usable verdict are rejected, never shown as low', () => {
  for (const payload of [{}, { error: 'model timeout' }, null, 'ok', [], { risk_level: 'banana' }]) {
    assert.throws(() => normalizeAnalysis(payload), /API/, JSON.stringify(payload));
  }
});

test('level aliases and score fallback fail closed', () => {
  assert.equal(normalizeAnalysis({ risk_level: 'HIGH_RISK' }).risk_level, 'high');
  assert.equal(normalizeAnalysis({ risk_level: 'nguy hiểm' }).risk_level, 'critical');
  assert.equal(normalizeAnalysis({ risk_score: 99 }).risk_level, 'critical');
  assert.equal(normalizeAnalysis({ risk_level: 'banana', evidence: ['x'] }).risk_level, 'unknown');
  const mismatch = normalizeAnalysis({ risk_level: 'low', risk_score: 90 });
  assert.equal(mismatch.risk_level, 'critical');
  assert.equal(mismatch.warnings.length, 1);
});

test('malformed fields do not throw or leak objects into the UI', () => {
  const result = normalizeAnalysis({
    risk_level: 'high', risk_score: null, summary: { a: 1 }, headline: ['x'],
    evidence: [null, { quote: { b: 1 } }, 'q'], recommendations: [null, {}, 'r'], timeline: [null, 'x'], trace: [null],
  });
  assert.equal(result.risk_score, null);
  assert.equal(typeof result.summary, 'string');
  assert.equal(typeof result.headline, 'string');
  assert.deepEqual(result.recommendations, ['r']);
  assert.equal(result.evidence.length, 1);
  assert.equal(result.osint.status, 'unverified');
});

test('local rules flag known scam patterns', () => {
  for (const demo of demos.filter((item) => !['security-log', 'qr-mismatch'].includes(item.id))) {
    const result = analyzeLocally(demo.content);
    assert.ok(['medium', 'high', 'critical'].includes(result.risk_level), `${demo.id}: ${result.risk_level}`);
  }
  assert.equal(analyzeLocally(demos.find((d) => d.id === 'police').content).risk_level, 'critical');
});

test('local rules never answer "safe" and tolerate safety advice', () => {
  for (const content of ['Tối nay ăn cơm không?', 'Ngân hàng: tuyệt đối không chia sẻ mã OTP cho bất kỳ ai.', '123456789']) {
    const result = analyzeLocally(content);
    assert.equal(result.risk_level, 'unknown', content);
    assert.match(result.summary, /KHÔNG có nghĩa là/);
  }
  assert.notEqual(analyzeLocally('Không chia sẻ OTP cho người khác. Hãy gửi mã OTP cho em.').risk_level, 'unknown');
});

test('link inspection', () => {
  const ids = (url) => inspectUrl(url).map((item) => item.id);
  assert.deepEqual(ids('https://momo.vn/uu-dai'), []);
  assert.deepEqual(ids('https://pay.momo.vn.'), []);
  assert.ok(ids('https://momo-vietnam-verify.example/x').includes('url-brand'));
  assert.ok(ids('https://momo.vn@evil.example').includes('url-userinfo'));
  assert.ok(ids('https://mоmo.vn').includes('url-unicode'));
  assert.ok(ids('http://192.168.1.1/a').includes('url-ip'));
  assert.ok(analyzeLocally('Chuy​ển tiền cọc 500k').evidence.some((item) => /ký tự ẩn/.test(item.signal)));
});

test('demo score, level and explanation agree', () => {
  assert.equal(new Set(demos.map((d) => d.id)).size, demos.length);
  for (const { id, result } of demos) {
    const sum = Math.min(100, result.evidence.reduce((total, item) => total + item.points, 0));
    assert.equal(result.risk_score, sum, id);
    assert.equal(result.risk_level, levelFromScore(sum), id);
    const { rules, osint, behavior } = result.breakdown;
    assert.equal(rules + osint + behavior, sum, id);
    assert.ok(rules >= 0 && behavior >= 0, id);
  }
});

test('matching rules cite the official advisory', () => {
  const urls = (content) => analyzeLocally(content).references.map((item) => item.url);
  assert.match(urls('Bạn bị phạt nguội, truy cập link để nộp phạt trong 24 giờ.')[0], /phat-nguoi/);
  assert.match(urls('Sản phẩm thuộc lô hàng lỗi, kết bạn Zalo để nhận bồi thường.')[0], /mua-hang-online/);
  assert.match(urls('Em đã chuyển khoản mà giao dịch bị lỗi, anh làm theo hướng dẫn nhé.')[0], /zalo-nguoi-quen/);
  assert.match(urls('Anh chuyển nhầm, em chuyển lại giúp anh.')[0], /chuyen-nham/);
  assert.deepEqual(urls('xin chào'), []);
  assert.deepEqual(urls('Mình đã chuyển khoản rồi, bạn xác nhận giúp nhé.'), []);
});

test('only https references from an API are kept', () => {
  const { references } = normalizeAnalysis({
    risk_level: 'high',
    references: [{ title: 'a', url: 'javascript:alert(1)' }, { title: 'b', url: 'https://mps.gov.vn/x' }, null],
  });
  assert.deepEqual(references.map((item) => item.title), ['b']);
});

test('report marks simulated data', () => {
  const [{ result, content }] = demos;
  assert.match(buildReport({ result, content, simulated: true }), /MÔ PHỎNG/);
  assert.doesNotMatch(buildReport({ result, content, simulated: false }), /MÔ PHỎNG/);
});

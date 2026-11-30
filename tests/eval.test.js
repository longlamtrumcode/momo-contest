import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluate } from '../eval/run.js';
import { analyzeLocally } from '../src/lib/rules.js';

// Guards against regressions on the tuning set. These are not accuracy claims.
test('dev set does not regress', () => {
  const r = evaluate('dev');
  assert.ok(r.caught >= 19, `caught ${r.caught}/${r.scams}`);
  assert.equal(r.falseAlarms, 0);
});

test('advice is ignored but threats and requests are not', () => {
  const level = (text) => analyzeLocally(text).risk_level;
  assert.equal(level('Đừng chuyển tiền đặt cọc cho người lạ'), 'unknown');
  assert.notEqual(level('Không nộp phí thì tài khoản sẽ bị khóa, chuyển 2 triệu ngay lập tức'), 'unknown');
  assert.notEqual(level('Đừng lo, đọc cho em mã OTP'), 'unknown');
  assert.notEqual(level('Không chuyển tiền trong 24 giờ sẽ bị khóa tài khoản'), 'unknown');
  assert.equal(level('Em ơi đọc cho anh 6 số vừa gửi về máy'), 'high');
});

test('short brand names only match as whole labels', () => {
  const signals = (url) => analyzeLocally(url).evidence.map((item) => item.signal).join(' ');
  assert.match(signals('https://acb-baomat.example'), /acb/);
  assert.doesNotMatch(signals('https://acb.com.vn/the'), /chính thức/);
  assert.doesNotMatch(signals('https://tacbui.example'), /chính thức/);
});

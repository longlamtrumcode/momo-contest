import assert from 'node:assert/strict';
import test from 'node:test';
import { onRequest, RATE_LIMIT, rateLimit, resetRateLimit } from '../functions/api/analyze.js';
import { normalizeUrls } from '../server/linkReputation.js';
import { normalizeAnalysis } from '../src/lib/api.js';
import { analyzeLocally } from '../src/lib/rules.js';

const keys = { GOOGLE_SAFE_BROWSING_KEY: 'g', URLHAUS_AUTH_KEY: 'u' };
const post = (body, env = {}, headers = { 'content-type': 'application/json' }) => onRequest({
  env,
  request: new Request('https://x.test/api/analyze', { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) }),
});
const message = (content) => ({ input_type: 'message', content, source: 'web' });

async function withFetch(handler, run) {
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => handler(String(url), init);
  try {
    return await run();
  } finally {
    globalThis.fetch = original;
  }
}

test('rejects bad requests', async () => {
  assert.equal((await onRequest({ env: {}, request: new Request('https://x.test/api/analyze') })).status, 405);
  assert.equal((await post('x', {}, { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await post('{')).status, 400);
  assert.equal((await post('null')).status, 400);
  assert.equal((await post(message('  '))).status, 400);
  assert.equal((await post({ input_type: 'audio', content: 'a' })).status, 400);
  assert.equal((await post(message('a'.repeat(5001)))).status, 413);
});

test('no match stays unknown through the frontend adapter', async () => {
  for (const content of ['xin chào', 'xem http://tin.example/a']) {
    const response = await post(message(content));
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const result = normalizeAnalysis(await response.json());
    assert.equal(result.risk_level, 'unknown', content);
    assert.equal(result.osint.status, 'not_run');
    assert.deepEqual(result.warnings, []);
  }
});

test('links are cleaned before leaving the server', () => {
  assert.deepEqual(normalizeUrls(['http://user:pw@A.example/p?q=1#frag.', 'momo.vn']), ['http://a.example/p?q=1', 'https://momo.vn/']);
});

test('only links are sent out; a list match raises the level', async () => {
  const sent = [];
  const result = await withFetch((url, init) => {
    sent.push(`${decodeURIComponent(url)} ${decodeURIComponent(String(init.body ?? ''))}`);
    if (url.includes('urlhaus')) return Response.json({ query_status: 'no_results' });
    return Response.json({ threats: [{ url: 'https://bad.example/x', threatTypes: ['SOCIAL_ENGINEERING'] }] });
  }, async () => normalizeAnalysis(await (await post(message('secretword https://bad.example/x'), keys)).json()));
  assert.equal(result.risk_level, 'critical');
  assert.equal(result.osint.status, 'exact');
  assert.match(result.evidence[0].quote, /^hxxps:\/\/bad\[\.\]example/);
  assert.equal(sent.length, 2);
  assert.ok(sent.every((item) => item.includes('bad.example') && !item.includes('secretword')));
});

test('clean lookup is "none", failed lookup is "unverified", neither is safe', async () => {
  const run = (handler) => withFetch(handler, async () => normalizeAnalysis(await (await post(message('http://a.example'), keys)).json()));
  const clean = await run((url) => Response.json(url.includes('urlhaus') ? { query_status: 'no_results' } : {}));
  assert.equal(clean.osint.status, 'none');
  assert.equal(clean.risk_level, 'unknown');
  const broken = await run((url) => (url.includes('urlhaus') ? new Response('', { status: 500 }) : Response.json({})));
  assert.equal(broken.osint.status, 'unverified');
  assert.equal(broken.risk_level, 'unknown');
  assert.match(broken.osint.detail, /URLhaus \(HTTP 500\)/);
});

test('Safe Browsing is asked for JSON, not the default protobuf', async () => {
  let asked;
  await withFetch((url) => {
    asked = new URL(url);
    return Response.json({});
  }, () => post(message('http://a.example'), { GOOGLE_SAFE_BROWSING_KEY: 'g' }));
  assert.equal(asked.searchParams.get('alt'), 'json');
  assert.deepEqual(asked.searchParams.getAll('urls'), ['http://a.example/']);
});

test('rate limit: 20 requests per minute per cf-connecting-ip, then 429 rate_limited', async () => {
  resetRateLimit();
  const from = (ip) => post(message('xin chào'), {}, { 'content-type': 'application/json', 'cf-connecting-ip': ip });
  for (let i = 0; i < RATE_LIMIT.max; i += 1) assert.equal((await from('203.0.113.7')).status, 200, `request ${i + 1}`);
  const blocked = await from('203.0.113.7');
  assert.equal(blocked.status, 429);
  assert.deepEqual(await blocked.json(), { error: 'rate_limited' });
  assert.ok(Number(blocked.headers.get('retry-after')) >= 1);
  assert.equal(blocked.headers.get('cache-control'), 'no-store');
  // Other IPs and requests without the header (local dev server) are not affected.
  assert.equal((await from('198.51.100.1')).status, 200);
  assert.equal((await post(message('xin chào'))).status, 200);
  resetRateLimit();
});

test('rate limit window resets after one minute', () => {
  resetRateLimit();
  const t0 = 1_000_000;
  for (let i = 0; i < RATE_LIMIT.max; i += 1) assert.equal(rateLimit('ip', t0 + i).limited, false);
  assert.equal(rateLimit('ip', t0 + 59_999).limited, true);
  assert.equal(rateLimit('ip', t0 + 60_000).limited, false);
  assert.equal(rateLimit(null, t0).limited, false);
  resetRateLimit();
});

test('rules from the backend source bundle', () => {
  for (const content of [
    'Bạn bị phạt nguội, truy cập link để nộp phạt trong 24 giờ.',
    'Anh chuyển nhầm cho em, em chuyển lại vào tài khoản này giúp anh.',
    'Cho mình mượn gấp ít tiền, đổi tài khoản nhận rồi nhé.',
    'Chị cài AnyDesk để em hỗ trợ.',
  ]) assert.notEqual(analyzeLocally(content).risk_level, 'unknown', content);
});

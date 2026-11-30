// Cloudflare Pages Function for POST /api/analyze. The pipeline lives in server/analyze.js.
// No storage and no logging of submitted content.
import { MAX_BODY, parseRequest, RequestError, runAnalysis } from '../../server/analyze.js';

const json = (body, status = 200, headers = {}) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
const fail = (status, error, headers) => json({ error }, status, headers);

// Best-effort rate limit: 20 requests per minute per IP, fixed one-minute window, kept in this isolate's memory.
// Cloudflare runs many isolates, so a determined client can exceed it; it stops casual abuse of the paid AI call.
// Requests without `cf-connecting-ip` (local `npm run api`, tests) are not limited.
export const RATE_LIMIT = { max: 20, windowMs: 60_000, maxKeys: 10_000 };
const hits = new Map();

export function rateLimit(ip, now = Date.now()) {
  if (!ip) return { limited: false };
  let entry = hits.get(ip);
  if (!entry || now - entry.start >= RATE_LIMIT.windowMs) {
    if (!entry && hits.size >= RATE_LIMIT.maxKeys) {
      for (const [key, value] of hits) if (now - value.start >= RATE_LIMIT.windowMs) hits.delete(key);
      if (hits.size >= RATE_LIMIT.maxKeys) hits.delete(hits.keys().next().value);
    }
    entry = { start: now, count: 0 };
    hits.set(ip, entry);
  }
  entry.count += 1;
  const retryAfter = Math.max(1, Math.ceil((entry.start + RATE_LIMIT.windowMs - now) / 1000));
  return { limited: entry.count > RATE_LIMIT.max, retryAfter };
}

export const resetRateLimit = () => hits.clear();

export async function onRequest({ request, env }) {
  if (request.method !== 'POST') return fail(405, 'method_not_allowed', { Allow: 'POST' });
  const limit = rateLimit(request.headers.get('cf-connecting-ip'));
  if (limit.limited) return fail(429, 'rate_limited', { 'Retry-After': String(limit.retryAfter) });
  // Requiring JSON forces a CORS preflight, so other sites cannot post here from a browser.
  if (!request.headers.get('content-type')?.includes('application/json')) return fail(415, 'json_required');
  if (Number(request.headers.get('content-length')) > MAX_BODY) return fail(413, 'too_large');

  let body;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY) return fail(413, 'too_large');
    body = JSON.parse(raw);
  } catch {
    return fail(400, 'invalid_json');
  }

  try {
    return json(await runAnalysis(parseRequest(body), env ?? {}));
  } catch (error) {
    if (error instanceof RequestError) return fail(error.status, error.message);
    return fail(500, 'internal_error');
  }
}

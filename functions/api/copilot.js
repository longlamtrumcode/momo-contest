// Cloudflare Pages Function for POST /api/copilot (Multi-turn Emergency AI Security Copilot).
import { rateLimit } from './analyze.js';
import { runCopilotReply } from '../../server/extras/copilot.js';

const json = (body, status = 200, headers = {}) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
const fail = (status, error, headers) => json({ error }, status, headers);

export async function onRequest({ request, env }) {
  if (request.method !== 'POST') return fail(405, 'method_not_allowed', { Allow: 'POST' });
  const limit = rateLimit(request.headers.get('cf-connecting-ip'));
  if (limit.limited) return fail(429, 'rate_limited', { 'Retry-After': String(limit.retryAfter) });
  if (!request.headers.get('content-type')?.includes('application/json')) return fail(415, 'json_required');

  let body;
  try {
    const raw = await request.text();
    if (raw.length > 32_000) return fail(413, 'too_large');
    body = JSON.parse(raw);
  } catch {
    return fail(400, 'invalid_json');
  }

  if (!body || typeof body !== 'object' || !String(body.question || '').trim()) {
    return fail(400, 'question_required');
  }

  try {
    return json(await runCopilotReply(body, env ?? {}));
  } catch {
    return fail(500, 'internal_error');
  }
}

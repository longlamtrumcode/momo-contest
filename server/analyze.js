// Core pipeline for POST /api/analyze, independent of the hosting runtime (Cloudflare Pages or Node).
// guardrail -> rules + VietQR hard checks -> link reputation -> AI (optional) -> fusion -> 3 layers.
import { analyzeLocally, extractUrls, readableText } from '../src/lib/rules.js';
import { looksLikePaymentQr } from '../src/lib/qr.js';
import { levelFromScore } from '../src/lib/risk.js';
import { buildLegalFacts, buildManipulation } from '../src/lib/layers.js';
import { checkLinks, normalizeUrls } from './linkReputation.js';
import { detectInjection, sanitize } from './guardrail.js';
import { aiEnabled, analyzeWithAI, DEFAULT_MODEL } from './ai.js';

export const MAX_CONTENT = 5000;
export const MAX_IMAGE_B64 = 5_500_000; // about 4 MB of image bytes
export const MAX_BODY = MAX_IMAGE_B64 + 40_000;
export const INPUT_TYPES = ['message', 'url', 'qr', 'image'];
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

const defang = (url) => {
  const safe = url.replace(/^http/i, 'hxxp').replace(/\./g, '[.]');
  return safe.length > 160 ? `${safe.slice(0, 157)}…` : safe;
};
const short = (value, max = 64) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

export class RequestError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
  }
}

export function parseRequest(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new RequestError(400, 'invalid_json');
  if (!INPUT_TYPES.includes(body.input_type)) throw new RequestError(400, 'invalid_input_type');
  const content = typeof body.content === 'string' ? body.content.trim() : '';
  if (content.length > MAX_CONTENT) throw new RequestError(413, 'too_large');

  let image = null;
  if (body.image != null) {
    const { media_type: mediaType, data } = body.image;
    if (!IMAGE_TYPES.includes(mediaType) || typeof data !== 'string' || !/^[A-Za-z0-9+/=]+$/.test(data.slice(0, 200))) throw new RequestError(400, 'invalid_image');
    if (data.length > MAX_IMAGE_B64) throw new RequestError(413, 'image_too_large');
    image = { media_type: mediaType, data };
  }
  const qrPayload = typeof body.qr_payload === 'string' && body.qr_payload.trim() ? body.qr_payload.trim().slice(0, 1000) : null;
  const e = body.expected_recipient;
  const expected = e && typeof e === 'object' ? { bank_bin: short(e.bank_bin, 8), account: short(e.account, 32), name: short(e.name, 80) } : null;
  if (!content && !image && !qrPayload) throw new RequestError(400, 'content_required');
  return { inputType: body.input_type, content, image, qrPayload, expected, useAi: body.options?.use_ai !== false };
}

export async function runAnalysis(request, env = {}) {
  const started = Date.now();
  const trace = [];
  const step = (stage, status, detail, since) => trace.push({ stage, status, detail, ms: Date.now() - since });

  // 1. Guardrail
  let t = Date.now();
  const { text, invisible } = sanitize(request.content);
  const injection = detectInjection(text);
  // Readable fields of a payment QR (name, memo, bill) can carry instructions too (tag 62/08).
  const qrSource = request.qrPayload ?? (looksLikePaymentQr(text) ? text : null);
  const qrInjection = qrSource ? detectInjection(sanitize(readableText(qrSource)).text).filter((q) => !injection.some((i) => i.id === q.id)) : [];
  const allInjection = [...injection, ...qrInjection];
  step('Guardrail', allInjection.length ? `${allInjection.length} mẫu lệnh lạ` : 'Sạch', `Bỏ ${invisible} ký tự ẩn. Nội dung được bọc trong thẻ ngẫu nhiên và coi là dữ liệu. ${allInjection.map((i) => i.id).join(', ')}`.trim(), t);

  // 2. Rules + VietQR hard checks
  t = Date.now();
  const rules = analyzeLocally(text, { qrPayload: request.qrPayload ?? undefined, expected: request.expected });
  if (allInjection.length && !rules.evidence.some((item) => /bộ phân tích/.test(item.signal))) {
    const fromQr = !injection.length;
    rules.evidence.push({ quote: allInjection[0].excerpt, signal: `Có câu lệnh nhắm vào bộ phân tích${fromQr ? ' (giấu trong nội dung mã QR)' : ''}`, points: 20 });
  }
  step('Quy tắc + VietQR', `${rules.evidence.length} tín hiệu`, rules.qr_checks.length ? `EMVCo TLV/CRC16/BIN: ${rules.qr_checks.filter((c) => c.pass).length}/${rules.qr_checks.length} đạt.` : 'Không có mã QR.', t);

  // 3 + 4. Link reputation and AI run in parallel: the AI only needs the rule results, not the link lookups.
  // Each keeps its own timing in the trace. Only links leave the server for lookups; they are never opened.
  const runAi = request.useAi && aiEnabled(env);
  const timed = async (fn) => {
    const since = Date.now();
    try {
      return { value: await fn(), ms: Date.now() - since };
    } catch (error) {
      return { error, ms: Date.now() - since };
    }
  };
  const [linkRun, aiRun] = await Promise.all([
    timed(() => checkLinks(normalizeUrls(extractUrls(text)), env)),
    runAi ? timed(() => analyzeWithAI({ env, text, image: request.image, rules, qrChecks: rules.qr_checks, injection: allInjection })) : null,
  ]);

  // checkLinks already turns lookup failures into status "unverified"; this only guards unexpected bugs.
  const links = linkRun.value ?? { matches: [], status: 'unverified', detail: 'Không tra được link do lỗi máy chủ.' };
  trace.push({ stage: 'Tra cứu link', status: `${links.matches.length} lượt khớp`, detail: links.detail, ms: linkRun.ms });

  const rulePoints = Math.min(100, rules.evidence.reduce((sum, item) => sum + item.points, 0));
  const linkPoints = links.matches.length ? Math.max(...links.matches.map((m) => m.points)) : 0;
  const hardScore = Math.min(100, rulePoints + linkPoints);

  let ai = null;
  let aiError = null;
  if (!aiRun) {
    trace.push({ stage: 'Mô hình AI', status: 'Không chạy', detail: request.useAi ? 'Chưa cấu hình ANTHROPIC_API_KEY hoặc GEMINI_API_KEY.' : 'Client tắt AI (options.use_ai=false).', ms: 0 });
  } else if (aiRun.error) {
    aiError = aiRun.error?.message ?? 'ai_error';
    trace.push({ stage: 'Mô hình AI', status: 'Lỗi, dùng kết quả quy tắc', detail: aiError.slice(0, 160), ms: aiRun.ms });
  } else {
    ai = aiRun.value;
    trace.push({ stage: 'Mô hình AI', status: `${ai.model} · ${ai.output.risk_score}/100`, detail: `Trích ${ai.output.manipulative_quotes.length} câu, chọn ${ai.output.legal_fact_ids.length} sự thật.${ai.output.injection_attempt ? ' Mô hình cũng nhận ra câu lệnh cài bẫy.' : ''} Chạy song song với tra cứu link.`, ms: aiRun.ms });
  }
  if (request.image && !ai) {
    rules.recommendations.unshift('Ảnh chưa được AI đọc. Đừng tin ảnh biên lai: chỉ tin số dư trong app ngân hàng của bạn.');
  }

  // 5. Fusion: AI can raise the score but never lower what the hard checks found.
  t = Date.now();
  const aiScore = ai?.output.risk_score ?? 0;
  const score = Math.max(hardScore, aiScore);
  const hardSignal = rules.evidence.length > 0 || links.matches.length > 0;
  const anySignal = hardSignal || (ai && aiScore >= 20);
  // "low" is only possible when the AI ran and no hard check matched: a matched rule is never downgraded to "low".
  const level = score >= 20 ? levelFromScore(score) : ai && !hardSignal ? 'low' : 'unknown';

  const analyzedText = [text, ai?.output.extracted_text ? `[Chữ đọc từ ảnh]\n${ai.output.extracted_text}` : ''].filter(Boolean).join('\n\n');
  const { manipulation, dropped } = buildManipulation(analyzedText, [
    ...rules.layers.manipulation.map(({ quote, tactic, explanation }) => ({ quote, tactic, explanation, source: 'rules' })),
    ...injection.map((i) => ({ quote: i.excerpt, tactic: 'injection', explanation: 'Câu lệnh cố điều khiển bộ phân tích, bị guardrail chặn và coi là dữ liệu.', source: 'guardrail' })),
    ...(ai?.output.manipulative_quotes ?? []).map((q) => ({ ...q, source: 'ai' })),
  ]);
  const imageDanger = Boolean(request.image && ai?.output.image_findings.some((f) => f.severity === 'danger'));
  const legalFacts = buildLegalFacts(
    [...new Set([...rules.rule_ids, ...(allInjection.length ? ['injection'] : []), ...(imageDanger ? ['image-fake-bill'] : [])])],
    ai?.output.legal_fact_ids ?? [],
  );
  step('Hợp nhất 3 lớp', `${manipulation.length} câu · ${legalFacts.length} sự thật`, `Điểm = max(quy tắc+link ${hardScore}, AI ${ai ? aiScore : '—'}). Bỏ ${dropped.length} trích dẫn không khớp nguyên văn.`, t);

  const evidence = [
    ...links.matches.map((m) => ({ quote: defang(m.url), signal: `${m.detail}. Nguồn: ${m.source}, tra lúc ${m.checkedAt}.`, points: m.points })),
    ...rules.evidence,
  ];
  const listed = links.matches.length > 0;
  const o = ai?.output;

  return {
    ...rules,
    risk_level: level,
    risk_score: anySignal ? score : ai ? score : null,
    confidence: o?.confidence ?? null,
    category: o?.scam_type || (ai ? 'Phân tích AI + quy tắc' : 'Quy tắc nội dung, VietQR và tra cứu link'),
    headline: (listed && 'Đường link nằm trong danh sách cảnh báo') || o?.headline || rules.headline,
    summary: o?.summary || rules.summary,
    evidence,
    breakdown: anySignal ? { rules: rulePoints, osint: links.status === 'exact' || links.status === 'none' ? linkPoints : null, behavior: ai ? aiScore : null } : null,
    osint: { status: links.status, detail: links.detail },
    recommendations: [...new Set([...(listed ? ['Không mở đường link này và không nhập bất kỳ thông tin nào.'] : []), ...(o?.recommendations ?? []), ...rules.recommendations])].slice(0, 7),
    questions: o?.questions?.length ? o.questions : rules.questions,
    trusted_contact_message: o?.trusted_contact_message || rules.trusted_contact_message,
    image_findings: o?.image_findings ?? [],
    analyzed_text: analyzedText,
    layers: {
      risk: { score: anySignal || ai ? score : null, level, confidence: o?.confidence ?? null, engine: ai ? 'rules+ai' : 'rules' },
      manipulation,
      legal_facts: legalFacts,
    },
    guardrail: {
      injection_detected: allInjection.length > 0 || Boolean(o?.injection_attempt),
      patterns: allInjection.map((i) => i.id),
      invisible_chars_removed: invisible,
      dropped_quotes: dropped.length,
    },
    engine: ai ? 'rules+ai' : 'rules',
    model: ai?.model ?? null,
    ai_error: aiError,
    latency_ms: Date.now() - started,
    trace,
  };
}

export { DEFAULT_MODEL };

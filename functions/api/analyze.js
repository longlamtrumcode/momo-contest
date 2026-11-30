// POST /api/analyze: shared content rules plus link reputation lookup. No AI model, no storage, no logging of content.
import { analyzeLocally, extractUrls, readableText } from '../../src/lib/rules.js';
import { levelFromScore } from '../../src/lib/risk.js';
import { looksLikePaymentQr } from '../../src/lib/qr.js';
import { checkLinks, normalizeUrls } from '../../server/linkReputation.js';

const MAX_CONTENT = 5000;
const MAX_BODY = 32000;
const INPUT_TYPES = ['message', 'url', 'qr'];

const json = (body, status = 200, headers = {}) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
const fail = (status, error, headers) => json({ error }, status, headers);
const defang = (url) => {
  const safe = url.replace(/^http/i, 'hxxp').replace(/\./g, '[.]');
  return safe.length > 160 ? `${safe.slice(0, 157)}…` : safe;
};

export async function onRequest({ request, env }) {
  if (request.method !== 'POST') return fail(405, 'method_not_allowed', { Allow: 'POST' });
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

  const content = typeof body?.content === 'string' ? body.content.trim() : '';
  if (!content) return fail(400, 'content_required');
  if (content.length > MAX_CONTENT) return fail(413, 'too_large');
  if (!INPUT_TYPES.includes(body.input_type)) return fail(400, 'invalid_input_type');

  const rules = analyzeLocally(content);
  const links = await checkLinks(normalizeUrls(extractUrls(readableText(content))), env);

  const rulePoints = Math.min(100, rules.evidence.reduce((sum, item) => sum + item.points, 0));
  const linkPoints = links.matches.length ? Math.max(...links.matches.map((match) => match.points)) : 0;
  const score = Math.min(100, rulePoints + linkPoints);
  const listed = links.matches.length > 0;
  const evidence = [
    ...links.matches.map((match) => ({
      quote: defang(match.url),
      signal: `${match.detail}. Nguồn: ${match.source}, tra lúc ${match.checkedAt}.`,
      points: match.points,
    })),
    ...rules.evidence,
  ];
  const lookedUp = links.status === 'exact' || links.status === 'none';
  const genericSummary = evidence.length
    ? 'Kết quả đến từ bộ quy tắc và danh sách cảnh báo link, không phải mô hình AI hay kết luận pháp lý. Có thể báo nhầm hoặc bỏ sót, bạn hãy xác minh thêm.'
    : 'Chưa thấy dấu hiệu nào khớp. Điều này KHÔNG có nghĩa là nội dung an toàn: quy tắc và danh sách cảnh báo đều không đầy đủ.';

  return json({
    ...rules,
    // Nothing matched stays "unknown": absence from a list is not proof of safety.
    risk_level: score >= 20 ? levelFromScore(score) : 'unknown',
    risk_score: evidence.length ? score : null,
    category: 'Quy tắc nội dung và tra cứu link',
    headline: listed ? 'Đường link nằm trong danh sách cảnh báo' : rules.headline,
    // QR results keep their own summary, which explains the limits of the CRC check.
    summary: looksLikePaymentQr(content) ? rules.summary : genericSummary,
    evidence,
    breakdown: evidence.length ? { rules: rulePoints, osint: lookedUp ? linkPoints : null, behavior: null } : null,
    osint: { status: links.status, detail: links.detail },
    recommendations: listed ? ['Không mở đường link này và không nhập bất kỳ thông tin nào.', ...rules.recommendations] : rules.recommendations,
    trace: [
      { stage: 'Tiếp nhận', status: 'Máy chủ', detail: 'Nội dung chỉ dùng để trả kết quả, không được lưu.' },
      { stage: 'Quy tắc nội dung', status: `${rules.evidence.length} tín hiệu`, detail: 'Điểm là tổng trọng số, tối đa 100.' },
      { stage: 'Tra cứu link', status: `${links.matches.length} lượt khớp`, detail: links.detail },
      { stage: 'Mô hình AI', status: 'Không chạy', detail: 'Chưa tích hợp.' },
    ],
  });
}

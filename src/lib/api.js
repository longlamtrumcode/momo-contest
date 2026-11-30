import { levelFromScore, levels, osintStatuses } from './risk.js';

const env = import.meta.env ?? {};
const API_BASE = env.VITE_API_BASE_URL || '';
// Enabled by an explicit API origin, or by the flag for a same-origin API.
export const apiEnabled = Boolean(API_BASE) || env.VITE_API_ENABLED === 'true';
const TIMEOUT_MS = 45000;

const levelAliases = {
  critical: ['critical', 'very_high', 'very high', 'rất cao', 'nghiêm trọng', 'nguy hiểm'],
  high: ['high', 'high_risk', 'dangerous', 'cao', 'đỏ', 'red'],
  medium: ['medium', 'moderate', 'suspicious', 'trung bình', 'vàng', 'cần chú ý', 'yellow', 'amber'],
  low: ['low', 'safe', 'green', 'thấp'],
};

export function normalizeLevel(value) {
  const key = String(value ?? '').trim().toLowerCase().normalize('NFC');
  return Object.keys(levelAliases).find((level) => levelAliases[level].includes(key)) ?? 'unknown';
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (...values) => {
  const found = values.find((value) => (typeof value === 'string' && value.trim()) || typeof value === 'number');
  return found === undefined ? '' : String(found).trim();
};
const list = (value) => (Array.isArray(value) ? value.filter((item) => item !== null && item !== undefined) : []);
const strings = (value) => list(value).map((item) => (isObject(item) ? text(item.text, item.label, item.question) : text(item))).filter(Boolean);

function percent(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 && number <= 100 ? number : null;
}

export function normalizeAnalysis(payload) {
  const data = payload?.result ?? payload?.data ?? payload;
  if (!isObject(data)) throw new Error('API trả về dữ liệu không hợp lệ. Chưa có kết luận nào.');

  const evidence = list(data.evidence ?? data.signals)
    .map((item) => (isObject(item)
      ? { quote: text(item.quote, item.text, item.evidence), signal: text(item.signal, item.reason, item.label), points: percent(item.points) }
      : { quote: text(item), signal: '', points: null }))
    .filter((item) => item.quote || item.signal);

  const stated = normalizeLevel(data.risk_level ?? data.riskLevel ?? data.level);
  const score = percent(data.risk_score ?? data.riskScore ?? data.score);
  // An explicit "unknown" is a real verdict; a missing or unrecognised level is not.
  const declaredUnknown = String(data.risk_level ?? '').toLowerCase() === 'unknown';
  if (stated === 'unknown' && !declaredUnknown && score === null && !evidence.length) {
    throw new Error('API không trả về mức rủi ro. Đừng coi đây là kết quả an toàn.');
  }

  // When level and score disagree, keep the more cautious one and say so.
  const fromScore = score === null ? 'unknown' : levelFromScore(score);
  // A small score must not turn an explicit "unknown" into "low".
  const keepUnknown = declaredUnknown && fromScore === 'low';
  const level = !keepUnknown && levels[fromScore].rank > levels[stated].rank ? fromScore : stated;
  const warnings = [];
  if (stated !== 'unknown' && score !== null && stated !== fromScore) {
    warnings.push('Mức rủi ro và điểm số từ máy chủ không khớp nhau. Đang hiển thị mức thận trọng hơn.');
  }

  const osint = isObject(data.osint) ? data.osint : {};
  const status = text(osint.status).toLowerCase();
  const parts = isObject(data.breakdown) ? data.breakdown : null;
  const qrFields = ['bin', 'bank', 'account', 'service', 'amount', 'currency', 'name', 'city', 'bill', 'memo'];
  const qr = isObject(data.qr)
    ? {
        ...Object.fromEntries(qrFields.map((key) => [key, text(data.qr[key])])),
        crcValid: data.qr.crcValid === true,
        vietqr: data.qr.vietqr === true,
        reusable: data.qr.reusable === true,
      }
    : null;

  return {
    risk_level: level,
    risk_score: score,
    confidence: percent(data.confidence),
    qr,
    // Only https links from the server are ever rendered.
    references: list(data.references).filter(isObject)
      .map((item) => ({ title: text(item.title), publisher: text(item.publisher), url: text(item.url) }))
      .filter((item) => item.title && item.url.startsWith('https://')),
    category: text(data.category, data.scenario),
    headline: text(data.headline, data.title, data.classification) || 'Kết quả phân tích',
    summary: text(data.summary, data.explanation, data.reasoning) || 'Chưa có phần giải thích từ API.',
    warnings,
    evidence,
    breakdown: parts ? { rules: percent(parts.rules), osint: percent(parts.osint), behavior: percent(parts.behavior) } : null,
    osint: { status: Object.hasOwn(osintStatuses, status) ? status : 'unverified', detail: text(osint.detail) },
    recommendations: strings(data.recommendations ?? data.actions),
    questions: strings(data.questions ?? data.verification_questions),
    timeline: list(data.timeline).filter(isObject)
      .map((item) => ({ stage: text(item.stage, item.title), detail: text(item.detail), state: item.state === 'next' ? 'next' : 'seen' }))
      .filter((item) => item.stage),
    trusted_contact_message: text(data.trusted_contact_message, data.share_message),
    trace: list(data.trace)
      .map((item) => (isObject(item)
        ? { stage: text(item.stage, item.name, item.tool) || 'Bước xử lý', status: text(item.status, item.result) || 'Đã chạy', detail: text(item.detail, item.message) }
        : { stage: 'Trace', status: 'Đã ghi', detail: text(item) })),
  };
}

export async function analyzeContent({ content, mode, signal }) {
  const endpoint = `${API_BASE.replace(/\/$/, '')}/api/analyze`;
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  let response;
  let payload;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input_type: mode, content, source: 'web' }),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (response.ok) payload = await response.text();
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error(timeout.aborted
      ? 'Máy chủ phản hồi quá lâu. Chưa có kết luận nào, bạn thử lại nhé.'
      : 'Chưa kết nối được máy chủ phân tích. Chưa có kết luận nào.');
  }

  if (!response.ok) throw new Error(`Máy chủ trả về lỗi ${response.status}. Chưa có kết luận nào.`);
  try {
    payload = JSON.parse(payload);
  } catch {
    throw new Error('API trả về dữ liệu không hợp lệ. Chưa có kết luận nào.');
  }
  return normalizeAnalysis(payload);
}

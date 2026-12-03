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

const count = (value) => {
  const number = Number(value);
  return value !== null && value !== undefined && Number.isFinite(number) && number >= 0 ? Math.round(number) : null;
};
const https = (value) => (text(value).startsWith('https://') ? text(value) : '');
const objects = (value) => list(value).filter(isObject);

// A highlight is only trusted when the offsets reproduce the quote exactly.
function manipulationSpans(items, source) {
  return objects(items)
    .filter(({ quote, start, end }) => typeof quote === 'string' && quote
      && Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end > start && source.slice(start, end) === quote)
    .map((item) => ({
      quote: item.quote, start: item.start, end: item.end,
      tactic: /^[a-z_]+$/.test(item.tactic) ? item.tactic : 'other',
      tactic_label: text(item.tactic_label) || 'Thao túng khác',
      explanation: text(item.explanation),
      source: text(item.source) || 'rules',
    }));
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

  // Not trimmed: the offsets in layers.manipulation count from the first character.
  const analyzedText = typeof data.analyzed_text === 'string' ? data.analyzed_text : '';
  const layers = isObject(data.layers) ? data.layers : {};
  const risk = isObject(layers.risk) ? layers.risk : {};
  const guard = isObject(data.guardrail) ? data.guardrail : null;
  const memHit = isObject(data.threat_memory_hit) ? data.threat_memory_hit : null;
  const memSimilarityRaw = memHit?.similarity;
  const memSimilarity = typeof memSimilarityRaw === 'number' && Number.isFinite(memSimilarityRaw)
    ? percent(memSimilarityRaw <= 1 ? Math.round(memSimilarityRaw * 100) : Math.round(memSimilarityRaw))
    : percent(memSimilarityRaw);
  const rawNews = isObject(data.news_verification) ? data.news_verification : null;
  const newsArticles = rawNews
    ? objects(rawNews.articles)
        .map((a) => ({
          title: text(a.title),
          url: https(a.url),
          publisher: text(a.publisher),
          trust: a.trust === 'gov' ? 'gov' : 'press',
          stance: a.stance === 'scam_warning' ? 'scam_warning' : 'policy_confirmed',
          pub_date: text(a.pub_date),
        }))
        .filter((a) => a.title && a.url)
    : [];

  return {
    analyzed_text: analyzedText,
    layers: {
      risk: { score, level, confidence: percent(risk.confidence ?? data.confidence), engine: text(risk.engine, data.engine) },
      manipulation: manipulationSpans(layers.manipulation, analyzedText),
      legal_facts: objects(layers.legal_facts)
        .map((item) => ({
          id: text(item.id), statement: text(item.statement), source_title: text(item.source_title),
          source_url: https(item.source_url), verified: item.verified === true, why_relevant: text(item.why_relevant),
        }))
        .filter((item) => item.statement),
    },
    qr_checks: objects(data.qr_checks)
      .map((item) => ({ id: text(item.id), pass: item.pass === true, detail: text(item.detail), points: count(item.points) }))
      .filter((item) => item.id || item.detail),
    image_findings: objects(data.image_findings)
      .map((item) => ({ finding: text(item.finding), severity: ['info', 'warning', 'danger'].includes(item.severity) ? item.severity : 'warning' }))
      .filter((item) => item.finding),
    guardrail: guard && {
      injection_detected: guard.injection_detected === true,
      patterns: strings(guard.patterns),
      dropped_quotes: count(guard.dropped_quotes),
      invisible_chars_removed: count(guard.invisible_chars_removed),
    },
    engine: text(data.engine),
    model: text(data.model),
    latency_ms: count(data.latency_ms),
    ai_error: text(data.ai_error),
    raw: data,
    risk_level: level,
    risk_score: score,
    confidence: percent(data.confidence),
    qr,
    // Only https links from the server are ever rendered.
    references: list(data.references).filter(isObject)
      .map((item) => ({ title: text(item.title), publisher: text(item.publisher), url: text(item.url) }))
      .filter((item) => item.title && item.url.startsWith('https://')),
    category: text(data.category, data.scenario),
    detected_mode: text(data.detected_mode),
    headline: text(data.headline, data.title, data.classification) || 'Kết quả phân tích',
    summary: text(data.summary, data.explanation, data.reasoning) || 'Chưa có phần giải thích từ API.',
    red_flags: strings(data.red_flags),
    warnings,
    evidence,
    iocs: objects(data.iocs)
      .map((item) => ({ kind: text(item.kind), value: text(item.value), status: text(item.status), note: text(item.note) }))
      .filter((item) => item.kind && item.value),
    osint_links: objects(data.osint_links)
      .map((item) => ({ indicator: text(item.indicator), provider: text(item.provider), url: https(item.url), label: text(item.label) }))
      .filter((item) => item.url && item.label),
    live_osint_hits: objects(data.live_osint_hits)
      .map((item) => ({ indicator: text(item.indicator), source: text(item.source), url: https(item.url), snippet: text(item.snippet), points: percent(item.points) }))
      .filter((item) => item.snippet),
    cyber_findings: objects(data.cyber_findings)
      .map((item) => ({
        code: text(item.code),
        category: text(item.category),
        title: text(item.title),
        severity: text(item.severity) || 'danger',
        cwe: text(item.cwe),
        evidence: text(item.evidence),
        remediation: text(item.remediation),
      }))
      .filter((item) => item.title),
    decoded_payloads: objects(data.decoded_payloads)
      .map((item) => ({ encoded: text(item.encoded), decoded: text(item.decoded) }))
      .filter((item) => item.decoded),
    entity_warnings: strings(data.entity_warnings),
    news_verification: rawNews && text(rawNews.status) && text(rawNews.status) !== 'not_run'
      ? {
          status: text(rawNews.status),
          query: text(rawNews.query),
          summary: text(rawNews.summary),
          official_count: count(rawNews.official_count) ?? 0,
          scam_warning_count: count(rawNews.scam_warning_count) ?? 0,
          sources_checked: strings(rawNews.sources_checked),
          articles: newsArticles,
        }
      : null,
    threat_memory_hit: memHit && text(memHit.title)
      ? {
          id: text(memHit.id),
          title: text(memHit.title),
          category: text(memHit.category),
          summary: text(memHit.summary),
          tactics: strings(memHit.tactics),
          severity: text(memHit.severity),
          similarity: memSimilarity,
        }
      : null,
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
        ? { stage: text(item.stage, item.name, item.tool) || 'Bước xử lý', status: text(item.status, item.result) || 'Đã chạy', detail: text(item.detail, item.message), ms: count(item.ms) }
        : { stage: 'Trace', status: 'Đã ghi', detail: text(item), ms: null })),
  };
}

export function buildRequest({ mode, content = '', qrPayload, expected, image, images, documents }) {
  const recipient = Object.fromEntries(['bank_bin', 'account', 'name']
    .map((key) => [key, expected?.[key]?.trim() ?? ''])
    .filter(([, value]) => value));
  const cleanImages = Array.isArray(images) && images.length
    ? images.slice(0, 8).map((im) => ({ media_type: im.media_type, data: im.data }))
    : null;
  const cleanDocs = Array.isArray(documents) && documents.length
    ? documents.slice(0, 4).map((d) => ({ filename: d.filename, content: d.content }))
    : null;
  return {
    input_type: mode,
    content: content.trim(),
    ...(qrPayload ? { qr_payload: qrPayload } : {}),
    ...(Object.keys(recipient).length ? { expected_recipient: recipient } : {}),
    ...(image ? { image: { media_type: image.media_type, data: image.data } } : {}),
    ...(cleanImages ? { images: cleanImages } : {}),
    ...(cleanDocs ? { documents: cleanDocs } : {}),
    source: 'web',
  };
}

export async function askCopilot({ question, result, signal }) {
  const endpoint = `${API_BASE.replace(/\/$/, '')}/api/copilot`;
  const timeout = AbortSignal.timeout(20000);
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      question,
      risk_level: result.risk_level,
      risk_score: result.risk_score,
      category: result.category,
      summary: result.summary,
      iocs: result.iocs ?? [],
    }),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) throw new Error(errorMessage(response.status));
  return response.json();
}

export function errorMessage(status) {
  if (status === 429) return 'Bạn kiểm tra hơi nhanh, thử lại sau 1 phút. Chưa có kết luận nào.';
  if (status === 413) return 'Nội dung hoặc ảnh quá lớn. Chưa có kết luận nào.';
  return `Máy chủ trả về lỗi ${status}. Chưa có kết luận nào.`;
}

export async function analyzeContent({ request, signal }) {
  const endpoint = `${API_BASE.replace(/\/$/, '')}/api/analyze`;
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  let response;
  let payload;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (response.ok) payload = await response.text();
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error(timeout.aborted
      ? 'Máy chủ phản hồi quá lâu. Chưa có kết luận nào, bạn thử lại nhé.'
      : 'Chưa kết nối được máy chủ phân tích. Chưa có kết luận nào.');
  }

  if (!response.ok) throw new Error(errorMessage(response.status));
  try {
    payload = JSON.parse(payload);
  } catch {
    throw new Error('API trả về dữ liệu không hợp lệ. Chưa có kết luận nào.');
  }
  return normalizeAnalysis(payload);
}

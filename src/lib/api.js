const DEFAULT_API_BASE = import.meta.env.VITE_API_BASE_URL || '';

function normalizeLevel(value = '') {
  const key = String(value).toLowerCase();
  if (['critical', 'very_high', 'very high', 'rất cao', 'nghiêm trọng'].includes(key)) return 'critical';
  if (['high', 'cao', 'đỏ', 'red'].includes(key)) return 'high';
  if (['medium', 'moderate', 'trung bình', 'vàng', 'cần chú ý', 'yellow', 'amber'].includes(key)) return 'medium';
  if (['green', 'safe', 'thấp'].includes(key)) return 'low';
  return 'low';
}

export function normalizeAnalysis(payload) {
  const data = payload?.result ?? payload?.data ?? payload ?? {};
  const rawEvidence = data.evidence ?? data.signals ?? [];
  const evidence = Array.isArray(rawEvidence)
    ? rawEvidence.map((item) =>
        typeof item === 'string'
          ? { quote: item, signal: '' }
          : { quote: item.quote ?? item.text ?? item.evidence ?? '', signal: item.signal ?? item.reason ?? item.label ?? '' },
      ).filter((item) => item.quote || item.signal)
    : [];

  return {
    risk_level: normalizeLevel(data.risk_level ?? data.riskLevel ?? data.level),
    risk_score: Number.isFinite(Number(data.risk_score ?? data.riskScore ?? data.score))
      ? Number(data.risk_score ?? data.riskScore ?? data.score)
      : null,
    headline: data.headline ?? data.title ?? data.classification ?? 'Kết quả phân tích',
    summary: data.summary ?? data.explanation ?? data.reasoning ?? 'Chưa có phần giải thích từ API.',
    evidence,
    recommendations: Array.isArray(data.recommendations ?? data.actions)
      ? (data.recommendations ?? data.actions).map((item) => typeof item === 'string' ? item : item.text ?? item.label ?? '').filter(Boolean)
      : [],
    trusted_contact_message: data.trusted_contact_message ?? data.share_message ?? '',
    trace: Array.isArray(data.trace)
      ? data.trace.map((item) => typeof item === 'string' ? { stage: 'Trace', status: 'Đã ghi', detail: item } : {
          stage: item.stage ?? item.name ?? item.tool ?? 'Bước xử lý',
          status: item.status ?? item.result ?? 'Đã chạy',
          detail: item.detail ?? item.message ?? '',
        })
      : [],
  };
}

export async function analyzeContent({ content, mode }) {
  const endpoint = `${DEFAULT_API_BASE.replace(/\/$/, '')}/api/analyze`;
  let response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input_type: mode, content, source: 'web' }),
    });
  } catch {
    throw new Error('API chưa kết nối. Hãy dùng kịch bản demo hoặc thử lại khi backend đã chạy.');
  }

  if (!response.ok) {
    throw new Error(`API trả về lỗi ${response.status}. Hãy dùng kịch bản demo hoặc báo nhóm backend.`);
  }

  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    throw new Error('API phân tích chưa được nối. Hiện bạn có thể dùng các kịch bản demo.');
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error('API trả về dữ liệu không hợp lệ. Hãy báo nhóm backend.');
  }
  return normalizeAnalysis(payload);
}

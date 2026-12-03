// Builds the 3-layer view (risk, verbatim manipulative quotes, legal facts) shared by the browser and the API.
// Quotes are only kept when they can be located verbatim in the user's content, so nothing shown as
// "nguyên văn" is invented by a model.
import factsDoc from '../../data/verified_facts.json' with { type: 'json' };

export const facts = factsDoc.facts;
const factById = new Map(facts.map((fact) => [fact.id, fact]));

export const tactics = {
  credential: 'Xin mã OTP / mật khẩu',
  authority: 'Mạo danh cơ quan, tổ chức',
  urgency: 'Thúc ép thời gian',
  isolation: 'Cô lập, bắt giữ bí mật',
  fear: 'Đe dọa, gây hoảng sợ',
  payment: 'Đòi chuyển / nạp tiền',
  lure: 'Mồi lợi nhuận, quà, việc nhẹ',
  impersonation: 'Mạo danh người quen',
  pretext: 'Cớ hoàn tiền, chuyển nhầm',
  fake_proof: 'Bằng chứng giả (bill, biên lai)',
  malware: 'Dụ cài ứng dụng',
  link: 'Đường link đáng ngờ',
  qr: 'Mã QR bất thường',
  injection: 'Câu lệnh nhắm vào AI',
  other: 'Thao túng khác',
};

const ruleTactic = {
  credentials: 'credential', secrecy: 'isolation', authority: 'authority', urgency: 'urgency', payment: 'payment',
  'extra-payment': 'payment', 'task-job': 'lure', investment: 'lure', reward: 'lure', 'app-install': 'malware',
  'traffic-fine': 'authority', 'wrong-transfer': 'pretext', borrow: 'impersonation', 'refund-scam': 'pretext',
  'fake-proof': 'fake_proof', emergency: 'fear', 'new-number': 'impersonation', 'advance-fee': 'payment',
  'lock-threat': 'fear', 'booking-accountant': 'pretext', 'offplatform-cod': 'pretext',
  'romance-crypto': 'lure', 'deepfake-call': 'impersonation', 'vneid-etax-2026': 'malware',
  'stranger-intro': 'impersonation', 'insurance-refund': 'pretext',
  sextortion: 'fear', 'personal-info': 'credential', 'foreign-persona': 'impersonation', 'wrong-number': 'impersonation',
  'foreign-gift': 'lure', 'off-platform': 'isolation',
  'fake-deduction': 'fear', 'spam-gambling': 'lure',
  'vote-lure': 'impersonation',
  'debt-threat': 'fear',
  'parcel-fee': 'pretext', 'fake-gov-app': 'authority', 'account-rental': 'lure', 'kidnap-hoax': 'fear', 'card-topup': 'impersonation',
  'job-deposit': 'lure', 'fake-balance-sms': 'pretext', 'fake-receipt-chat': 'pretext', 'customs-fee': 'pretext', 'tax-threat': 'authority', 'shipper-prepay': 'pretext', 'stranded-plea': 'impersonation',
  'scholarship-fee': 'lure', 'advance-promise': 'lure', 'cheap-prepay': 'lure',
  injection: 'injection', evasion: 'other',
};

export const tacticOf = (id = '') => ruleTactic[id] ?? (id.startsWith('url-') ? 'link' : id.startsWith('qr-') ? 'qr' : 'other');

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function matchSpan(content, candidate) {
  const q = String(candidate ?? '').replace(/…$/, '').trim();
  if (q.length < 4) return null;
  const start = content.indexOf(q);
  if (start >= 0) return { start, end: start + q.length };
  const pattern = new RegExp(q.split(/\s+/).map(escape).join('\\s+'), 'iu');
  const match = pattern.exec(content);
  return match ? { start: match.index, end: match.index + match[0].length } : null;
}

// Finds `quote` in `content`: exact first, then whitespace/case-insensitive, then stripping OCR speaker prefixes
// or splitting around ellipses — ALWAYS returning verbatim offsets inside `content`, or null if invented.
export function locate(content, quote) {
  const direct = matchSpan(content, quote);
  if (direct) return direct;

  const stripped = String(quote ?? '')
    .trim()
    .replace(/^[“”"']+|[“”"']+$/g, '')
    .replace(/^(?:\[(?:Ảnh\s*\d+|Đối phương|Người dùng|Thông báo[^\]]*)\]\s*:?\s*)+/i, '')
    .trim();
  if (stripped && stripped !== quote) {
    const snapped = matchSpan(content, stripped);
    if (snapped) return snapped;
  }

  const parts = stripped.split(/\.{2,}|…/).map((s) => s.trim()).filter((s) => s.length >= 12);
  parts.sort((a, b) => b.length - a.length);
  for (const part of parts) {
    const snapped = matchSpan(content, part);
    if (snapped) return snapped;
  }
  return null;
}

// Merges manipulation spans from rules and AI, drops anything not verbatim, sorts by position.
export function buildManipulation(content, items) {
  const kept = [];
  const dropped = [];
  for (const item of items) {
    const span = locate(content, item.quote);
    if (!span) {
      dropped.push(item.quote);
      continue;
    }
    const tactic = tactics[item.tactic] ? item.tactic : 'other';
    // The same sentence flagged twice becomes one entry listing both tactics.
    const same = kept.find((other) => other.start === span.start && other.end === span.end);
    if (same) {
      if (!same.tactic_label.includes(tactics[tactic])) same.tactic_label += ` · ${tactics[tactic]}`;
      if (item.explanation && !same.explanation.includes(item.explanation)) same.explanation = [same.explanation, item.explanation].filter(Boolean).join(' ');
      continue;
    }
    if (kept.some((other) => span.start < other.end && other.start < span.end && other.tactic === tactic)) continue;
    kept.push({
      quote: content.slice(span.start, span.end), ...span, tactic, tactic_label: tactics[tactic],
      explanation: item.explanation || '', source: item.source ?? 'rules',
    });
  }
  kept.sort((a, b) => a.start - b.start);
  return { manipulation: kept, dropped };
}

// Legal/official facts come only from data/verified_facts.json. The AI may pick ids and say why; it cannot add text.
export function buildLegalFacts(triggerIds, aiPicks = []) {
  const chosen = new Map();
  for (const pick of aiPicks) {
    const fact = factById.get(pick.id);
    if (fact) chosen.set(fact.id, pick.why_relevant || '');
  }
  for (const fact of facts) {
    if (fact.triggers.some((t) => triggerIds.includes(t)) && !chosen.has(fact.id)) chosen.set(fact.id, '');
  }
  if (triggerIds.length) for (const fact of facts) if (fact.triggers.includes('*') && !chosen.has(fact.id)) chosen.set(fact.id, '');
  return [...chosen].map(([id, why]) => {
    const { statement, source_title, source_url, verified } = factById.get(id);
    return { id, statement, source_title, source_url: source_url?.startsWith('https://') ? source_url : null, verified: verified === true, why_relevant: why };
  });
}

export const factCatalog = () => facts.map(({ id, statement }) => ({ id, statement }));

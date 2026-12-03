// Core pipeline for POST /api/analyze, independent of the hosting runtime (Cloudflare Pages or Node).
// guardrail -> rules + VietQR + CSCV 2026 CyberSec + IOC/Cross-Entity -> link/live OSINT || AI-First Deep Reasoning -> fusion -> 3 layers.
import { analyzeLocally, extractUrls, readableText } from '../src/lib/rules.js';
import { looksLikePaymentQr } from '../src/lib/qr.js';
import { levelFromScore } from '../src/lib/risk.js';
import { buildLegalFacts, buildManipulation } from '../src/lib/layers.js';
import { checkLinks, normalizeUrls } from './linkReputation.js';
import { detectInjection, sanitize } from './guardrail.js';
import { aiEnabled, analyzeWithAI, DEFAULT_MODEL } from './ai.js';
import { inspectCybersecurityThreats } from './cybersec.js';
import { checkOfflineThreatIntel } from './threatIntel.js';
import { matchThreatMemory } from './threatMemory.js';
import { validateReceiptEvidence } from './receiptValidator.js';
import { synthesizeOfflineCase } from './caseSynthesizer.js';
import { verifyNewsClaims } from './newsVerifier.js';
import {
  evaluateEntityConsistency,
  extractIocsAndOsintLinks,
  isBareLookupQuery,
  runLiveReputationChecks,
} from './osint.js';

export const MAX_CONTENT = 5000;
export const MAX_IMAGE_B64 = 5_500_000; // about 4 MB per image
export const MAX_IMAGES = 8;
export const MAX_DOCS = 4;
export const MAX_BODY = 14_000_000; // supports multi-image batches + documents
export const INPUT_TYPES = ['auto', 'message', 'url', 'qr', 'image'];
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

function validateImageObj(obj) {
  if (!obj || typeof obj !== 'object') throw new RequestError(400, 'invalid_image');
  const { media_type: mediaType, data } = obj;
  if (!IMAGE_TYPES.includes(mediaType) || typeof data !== 'string' || !/^[A-Za-z0-9+/=]+$/.test(data.slice(0, 200))) {
    throw new RequestError(400, 'invalid_image');
  }
  if (data.length > MAX_IMAGE_B64) throw new RequestError(413, 'image_too_large');
  return { media_type: mediaType, data };
}

export function parseRequest(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new RequestError(400, 'invalid_json');
  if (!INPUT_TYPES.includes(body.input_type)) throw new RequestError(400, 'invalid_input_type');
  const content = typeof body.content === 'string' ? body.content.trim() : '';
  if (content.length > MAX_CONTENT) throw new RequestError(413, 'too_large');

  const images = [];
  if (body.image != null) images.push(validateImageObj(body.image));
  if (Array.isArray(body.images)) {
    for (const item of body.images.slice(0, MAX_IMAGES)) {
      const valid = validateImageObj(item);
      if (!images.some((x) => x.data === valid.data)) images.push(valid);
    }
  }
  const cappedImages = images.slice(0, MAX_IMAGES);

  const documents = [];
  if (Array.isArray(body.documents)) {
    for (const d of body.documents.slice(0, MAX_DOCS)) {
      if (d && typeof d.content === 'string' && d.content.trim()) {
        documents.push({ filename: short(d.filename || 'log.txt', 80), content: d.content.trim().slice(0, 8000) });
      }
    }
  }

  const qrPayload = typeof body.qr_payload === 'string' && body.qr_payload.trim() ? body.qr_payload.trim().slice(0, 1000) : null;
  const e = body.expected_recipient;
  const expected = e && typeof e === 'object' ? { bank_bin: short(e.bank_bin, 8), account: short(e.account, 32), name: short(e.name, 80) } : null;
  if (!content && !cappedImages.length && !qrPayload && !documents.length) throw new RequestError(400, 'content_required');
  return {
    inputType: body.input_type,
    content,
    image: cappedImages[0] ?? null,
    images: cappedImages,
    documents,
    qrPayload,
    expected,
    useAi: body.options?.use_ai !== false,
  };
}

function detectSmartMode({ inputType, text, images, documents, qrPayload, cyberFindings, urls, isLookupOnly }) {
  if (images.length >= 2) return 'multi_image';
  if (images.length === 1) return 'image';
  if (qrPayload || looksLikePaymentQr(text)) return 'qr';
  if (isLookupOnly) return 'identifier_lookup';
  if (cyberFindings.length > 0 || documents.length > 0) return 'cyber_log';
  if (urls.length > 0 && text.length < 180) return 'url';
  return inputType === 'auto' ? 'message' : inputType;
}

export async function runAnalysis(request, env = {}) {
  const started = Date.now();
  const trace = [];
  const step = (stage, status, detail, since) => trace.push({ stage, status, detail, ms: Date.now() - since });

  const mergedContent = [
    request.content,
    ...(request.documents ?? []).map((d) => `[Tệp ${d.filename}]\n${d.content}`),
  ].filter(Boolean).join('\n\n');

  // 1. Guardrail
  let t = Date.now();
  const { text, invisible } = sanitize(mergedContent);
  const injection = detectInjection(text);
  const qrSource = request.qrPayload ?? (looksLikePaymentQr(text) ? text : null);
  const qrInjection = qrSource ? detectInjection(sanitize(readableText(qrSource)).text).filter((q) => !injection.some((i) => i.id === q.id)) : [];
  const cyber = inspectCybersecurityThreats(text);
  const encodedInj = cyber.findings.find((f) => f.code === 'ENCODED_PROMPT_INJECTION');
  const allInjection = [
    ...injection,
    ...qrInjection,
    ...(encodedInj ? [{ id: 'base64-encoded-injection', excerpt: encodedInj.evidence }] : []),
  ];
  step('Guardrail', allInjection.length ? `${allInjection.length} mẫu lệnh lạ` : 'Sạch', `Bỏ ${invisible} ký tự ẩn. Nội dung được bọc trong thẻ ngẫu nhiên và coi là dữ liệu. ${allInjection.map((i) => i.id).join(', ')}`.trim(), t);

  // 2. Rules + VietQR + CyberSec CSCV 2026 + IOC & Cross-Entity Consistency
  t = Date.now();
  const rules = analyzeLocally(text, { qrPayload: request.qrPayload ?? undefined, expected: request.expected });
  if (allInjection.length && !rules.evidence.some((item) => /bộ phân tích/.test(item.signal))) {
    const fromQr = !injection.length && !encodedInj;
    rules.evidence.push({ quote: allInjection[0].excerpt, signal: `Có câu lệnh nhắm vào bộ phân tích${fromQr ? ' (giấu trong nội dung mã QR)' : ''}`, points: 20 });
  }
  for (const cf of cyber.findings) {
    rules.evidence.push({ quote: cf.evidence, signal: `[${cf.cwe}] ${cf.title}`, points: cf.points });
  }
  const extractedUrls = extractUrls(text);
  const offlineIntel = checkOfflineThreatIntel(extractedUrls, text);
  for (const ih of offlineIntel.hits) {
    rules.evidence.push({ quote: defang(ih.url), signal: ih.detail, points: ih.points });
  }
  const receiptCheck = validateReceiptEvidence(text);
  for (const rf of receiptCheck.findings) {
    rules.evidence.push(rf);
  }
  const memMatch = matchThreatMemory(text);
  if (memMatch.hit && rules.evidence.length === 0) {
    rules.evidence.push({
      quote: memMatch.hit.id,
      signal: `Khớp ngữ nghĩa Bộ nhớ Miễn dịch (${memMatch.hit.title}, độ tương đồng ${Math.round(memMatch.similarity * 100)}%)`,
      points: memMatch.score,
    });
  }
  const { iocs, osintLinks } = extractIocsAndOsintLinks(text, extractedUrls, rules.qr?.account ?? null);
  const entityCheck = evaluateEntityConsistency(text, iocs);
  for (const ef of entityCheck.findings) {
    rules.evidence.push(ef);
  }
  const cyberDetail = cyber.findings.length ? ` CyberSec: ${cyber.findings.length} cảnh báo.` : '';
  const intelDetail = offlineIntel.hits.length ? ` OfflineIntel: ${offlineIntel.hits.length}.` : '';
  const memDetail = memMatch.hit ? ` ThreatMemory: ${memMatch.hit.id} (${memMatch.similarity}).` : '';
  const receiptDetail = receiptCheck.findings.length ? ` Biên lai: ${receiptCheck.findings.length} bất thường.` : '';
  const entityDetail = entityCheck.warnings.length ? ` Mâu thuẫn chủ thể: ${entityCheck.warnings.length}.` : '';
  step('Quy tắc + VietQR', `${rules.evidence.length} tín hiệu`, `${rules.qr_checks.length ? `EMVCo TLV/CRC16/BIN: ${rules.qr_checks.filter((c) => c.pass).length}/${rules.qr_checks.length} đạt.` : 'Không có mã QR.'}${cyberDetail}${intelDetail}${memDetail}${receiptDetail}${entityDetail}`, t);

  const isLookupOnly = !request.images?.length && !request.documents?.length && !qrSource && isBareLookupQuery(text);
  const detectedMode = detectSmartMode({
    inputType: request.inputType,
    text,
    images: request.images ?? [],
    documents: request.documents ?? [],
    qrPayload: request.qrPayload,
    cyberFindings: cyber.findings,
    urls: extractedUrls,
    isLookupOnly,
  });

  // 3 + 4. Multi-source Official News Verification + Link reputation + Live OSINT and AI-First Deep Reasoning.
  const runAi = request.useAi && aiEnabled(env) && !isLookupOnly;
  const timed = async (fn) => {
    const since = Date.now();
    try {
      return { value: await fn(), ms: Date.now() - since };
    } catch (error) {
      return { error, ms: Date.now() - since };
    }
  };

  // Run multi-source official news cross-check first when relevant so AI sees real .gov.vn/press facts.
  // Returns immediately (<1ms, status='not_run') for non-public texts or offline test runs.
  const newsRun = await timed(() => verifyNewsClaims(text, { env }));
  const newsCheck = newsRun.value ?? { status: 'not_run', query: '', summary: '', articles: [], official_count: 0, scam_warning_count: 0, sources_checked: [] };

  const hasNewsContext = newsCheck.status !== 'not_run' && newsCheck.articles.length > 0;
  const toolEvidence = (iocs.length || entityCheck.warnings.length || cyber.findings.length || offlineIntel.hits.length || receiptCheck.findings.length || memMatch.hit || hasNewsContext)
    ? {
        iocs: iocs.slice(0, 6).map(({ kind, value, status }) => ({ kind, value, status })),
        entity_warnings: entityCheck.warnings,
        cyber_findings: cyber.findings.map(({ code, title, cwe }) => ({ code, title, cwe })),
        offline_intel: offlineIntel.hits.map(({ type, detail }) => ({ type, detail })),
        receipt_anomalies: receiptCheck.findings.map((f) => f.signal),
        threat_memory: memMatch.hit ? { id: memMatch.hit.id, title: memMatch.hit.title, similarity: memMatch.similarity } : null,
        news_verification: hasNewsContext
          ? {
              status: newsCheck.status,
              query: newsCheck.query,
              summary: newsCheck.summary,
              official_count: newsCheck.official_count,
              scam_warning_count: newsCheck.scam_warning_count,
              headlines: newsCheck.articles.slice(0, 4).map((a) => ({ title: a.title, publisher: a.publisher, trust: a.trust, stance: a.stance })),
            }
          : null,
      }
    : null;

  const [linkRun, aiRun] = await Promise.all([
    timed(async () => {
      const [linkRes, liveOsint] = await Promise.all([
        checkLinks(normalizeUrls(extractedUrls), env),
        runLiveReputationChecks(iocs, env),
      ]);
      return { linkRes, liveOsint };
    }),
    runAi
      ? timed(() => analyzeWithAI({
          env,
          text,
          image: request.image,
          images: request.images,
          rules,
          qrChecks: rules.qr_checks,
          injection: allInjection,
          toolEvidence,
        }))
      : null,
  ]);

  const links = linkRun.value?.linkRes ?? { matches: [], status: 'unverified', detail: 'Không tra được link do lỗi máy chủ.' };
  const liveOsint = linkRun.value?.liveOsint ?? { hits: [], checked: [], status: 'not_run' };
  const liveHits = liveOsint.hits ?? [];
  if (liveHits.length) {
    for (const ioc of iocs) {
      if (liveHits.some((h) => h.indicator === ioc.value)) {
        ioc.status = 'WATCHLIST_HIT';
        ioc.note = 'CẢNH BÁO ĐỎ: Đã khớp hồ sơ tố cáo lừa đảo trực tuyến!';
      }
    }
  }
  const osintTotalHits = links.matches.length + liveHits.length;
  const osintStatus = liveHits.length ? 'exact' : links.status !== 'not_run' ? links.status : liveOsint.status;
  const liveNote = liveOsint.checked.length
    ? (liveHits.length
        ? ` Live OSINT (${liveOsint.checked.join(', ')}): phát hiện ${liveHits.length} hồ sơ tố cáo.`
        : ` Live OSINT (${liveOsint.checked.join(', ')}): chưa ghi nhận bài tố cáo công khai.`)
    : '';
  const newsNote = newsCheck.status !== 'not_run'
    ? ` Đối chiếu tin tức (${newsCheck.sources_checked.length} nguồn): ${newsCheck.official_count} tin chính thống, ${newsCheck.scam_warning_count} tin cảnh báo lừa đảo.`
    : '';
  const osintDetail = `${links.detail}${liveNote}${newsNote}`.trim();
  trace.push({ stage: 'Tra cứu link', status: `${osintTotalHits} lượt khớp`, detail: osintDetail, ms: linkRun.ms + newsRun.ms });

  const rulePoints = Math.min(100, rules.evidence.reduce((sum, item) => sum + item.points, 0));
  const linkPoints = Math.max(
    links.matches.length ? Math.max(...links.matches.map((m) => m.points)) : 0,
    liveHits.length ? Math.max(...liveHits.map((h) => h.points)) : 0,
  );
  const hardScore = Math.min(100, Math.max(rulePoints + linkPoints, cyber.score, entityCheck.score, offlineIntel.score, receiptCheck.score, memMatch.score));

  let ai = null;
  let aiError = null;
  if (!aiRun) {
    trace.push({
      stage: 'Mô hình AI',
      status: 'Không chạy',
      detail: isLookupOnly
        ? 'Tra cứu thuần mã định danh STK/SĐT (bỏ qua phân tích tâm lý để tránh báo nhầm).'
        : request.useAi
          ? 'Chưa cấu hình ANTHROPIC_API_KEY hoặc GEMINI_API_KEY.'
          : 'Client tắt AI (options.use_ai=false).',
      ms: 0,
    });
  } else if (aiRun.error) {
    aiError = aiRun.error?.message ?? 'ai_error';
    trace.push({ stage: 'Mô hình AI', status: 'Lỗi, dùng kết quả quy tắc', detail: aiError.slice(0, 160), ms: aiRun.ms });
  } else {
    ai = aiRun.value;
    trace.push({
      stage: 'Mô hình AI',
      status: `${ai.model} · ${ai.output.risk_score}/100`,
      detail: `Suy luận nguyên lý gốc (${request.images?.length || 0} ảnh): trích ${ai.output.manipulative_quotes.length} câu, ${ai.output.timeline?.length || 0} bước kịch bản, chọn ${ai.output.legal_fact_ids.length} sự thật.${ai.output.injection_attempt ? ' Mô hình cũng nhận ra câu lệnh cài bẫy.' : ''}`,
      ms: aiRun.ms,
    });
  }
  if (request.image && !ai) {
    rules.recommendations.unshift('Ảnh chưa được AI đọc. Đừng tin ảnh biên lai: chỉ tin số dư trong app ngân hàng của bạn.');
  }

  // 5. Fusion: AI can raise the score (including novel zero-regex scams!) but never lower hard checks.
  // Principled News-Grounded Calibration: when official .gov.vn / mainstream press confirms the public campaign
  // is real AND there are zero hard scam signals (no money/OTP/link/APK/threat/secrecy) AND it invites an
  // in-person office visit, prevent alarmist 90+/100 false positives while still warning to verify before sending ID photos online.
  t = Date.now();
  const rawAiScore = ai?.output.risk_score ?? 0;
  const invitesInPerson = /(?:đến|lên)\s+(?:trực\s*tiếp|bộ\s*phận\s*tiếp\s*dân|trụ\s*sở|công\s*an|ủy\s*ban|ubnd|cơ\s*quan|phòng\s*giao\s*dịch|chi\s*nhánh)/iu.test(text);
  const asksIdPhotoOnline = /(?:chụp|gửi)\s+(?:ảnh|hình)[^.!?\n]{0,40}(?:hai|2)\s*mặt|chụp[^.!?\n]{0,35}(?:cccd|cmnd|căn\s*cước|hộ\s*chiếu|gplx)/iu.test(text);
  const officialNewsBacked = newsCheck.status === 'official_confirmed' || newsCheck.status === 'official_with_scam_warning';
  const newsCalibratedAi = Boolean(ai && officialNewsBacked && hardScore === 0 && invitesInPerson && rawAiScore > 45);
  const newsIdCautionOffline = Boolean(!ai && officialNewsBacked && hardScore === 0 && invitesInPerson && asksIdPhotoOnline);

  const aiScore = newsCalibratedAi ? 45 : rawAiScore;
  const score = Math.max(hardScore, aiScore, newsIdCautionOffline ? 35 : 0);
  const hardSignal = rules.evidence.length > 0 || osintTotalHits > 0;
  const anySignal = hardSignal || newsIdCautionOffline || (ai && aiScore >= 20);
  const level = score >= 20 ? levelFromScore(score) : ai && !hardSignal ? 'low' : 'unknown';

  // Merge IOCs discovered inside Vision OCR extracted_text too!
  const analyzedText = [text, ai?.output.extracted_text ? `[Chữ đọc từ ảnh]\n${ai.output.extracted_text}` : ''].filter(Boolean).join('\n\n');
  let finalIocs = iocs;
  let finalOsintLinks = osintLinks;
  if (ai?.output.extracted_text) {
    const mergedIo = extractIocsAndOsintLinks(analyzedText, extractUrls(analyzedText), rules.qr?.account ?? null);
    for (const item of mergedIo.iocs) {
      if (liveHits.some((h) => h.indicator === item.value)) {
        item.status = 'WATCHLIST_HIT';
        item.note = 'CẢNH BÁO ĐỎ: Đã khớp hồ sơ tố cáo lừa đảo trực tuyến!';
      }
    }
    finalIocs = mergedIo.iocs;
    finalOsintLinks = mergedIo.osintLinks;
  }

  const { manipulation, dropped } = buildManipulation(analyzedText, [
    ...rules.layers.manipulation.map(({ quote, tactic, explanation }) => ({ quote, tactic, explanation, source: 'rules' })),
    ...injection.map((i) => ({ quote: i.excerpt, tactic: 'injection', explanation: 'Câu lệnh cố điều khiển bộ phân tích, bị guardrail chặn và coi là dữ liệu.', source: 'guardrail' })),
    ...(ai?.output.manipulative_quotes ?? []).map((q) => ({ ...q, source: 'ai' })),
  ]);
  const imageDanger = Boolean(request.image && ai?.output.image_findings.some((f) => f.severity === 'danger'));
  const legalFacts = buildLegalFacts(
    [
      ...new Set([
        ...rules.rule_ids,
        ...(allInjection.length ? ['injection'] : []),
        ...(imageDanger ? ['image-fake-bill'] : []),
        ...(cyber.findings.length ? ['cyber-alert'] : []),
      ]),
    ],
    ai?.output.legal_fact_ids ?? [],
  );
  step('Hợp nhất 3 lớp', `${manipulation.length} câu · ${legalFacts.length} sự thật`, `Điểm = max(quy tắc+OSINT ${hardScore}, AI ${ai ? aiScore : '—'}). Bỏ ${dropped.length} trích dẫn không khớp nguyên văn.`, t);

  const evidence = [
    ...liveHits.map((h) => ({ quote: `${h.source} · ${h.indicator}`, signal: h.snippet, points: h.points })),
    ...links.matches.map((m) => ({ quote: defang(m.url), signal: `${m.detail}. Nguồn: ${m.source}, tra lúc ${m.checkedAt}.`, points: m.points })),
    ...rules.evidence,
  ];
  const listed = links.matches.length > 0;
  const o = ai?.output;

  const redFlags = [
    ...liveHits.map((h) => `Tiền sử phốt trực tuyến [${h.source} · ${h.indicator}]: ${h.snippet}`),
    ...offlineIntel.hits.map((ih) => `${ih.detail}`),
    ...receiptCheck.findings.map((rf) => rf.signal),
    ...entityCheck.warnings,
    ...cyber.findings.map((cf) => `[${cf.cwe}] ${cf.title}: ${cf.evidence}`),
    ...(o?.red_flags ?? []),
  ].slice(0, 6);

  const offlineSynth = synthesizeOfflineCase({
    ruleIds: [...rules.rule_ids, ...(memMatch.hit?.category ? [memMatch.hit.category] : [])],
    cyberCount: cyber.findings.length,
    receiptCount: receiptCheck.findings.length,
    entityCount: entityCheck.warnings.length,
    riskScore: score,
  });

  const calibratedHeadline = (newsCalibratedAi || newsIdCautionOffline)
    ? 'Chủ trương có thật trên báo chí, nhưng cần xác minh trước khi gửi giấy tờ qua mạng'
    : null;
  const calibratedSummary = (newsCalibratedAi || newsIdCautionOffline)
    ? `${newsCheck.summary} Nội dung mời đến trực tiếp bộ phận tiếp dân và không đòi chuyển tiền, OTP hay bấm link lạ. Tuy nhiên, tuyệt đối hạn chế gửi ảnh 2 mặt giấy tờ tùy thân cho tài khoản cá nhân lạ trên mạng xã hội — tốt nhất bạn đến trực tiếp trụ sở hoặc gọi số trực ban công khai để đối chiếu.`
    : null;

  return {
    ...rules,
    detected_mode: detectedMode,
    risk_level: level,
    risk_score: anySignal ? score : ai ? score : null,
    confidence: o?.confidence ?? null,
    category: calibratedHeadline
      ? 'Thông báo hành chính cần xác minh kênh liên hệ'
      : (o?.scam_type || (liveHits.length ? 'Định danh có tiền sử bị tố cáo lừa đảo' : cyber.findings.length ? 'Cảnh báo An ninh mạng (CSCV 2026 / OWASP)' : memMatch.hit ? memMatch.hit.title : ai ? 'Phân tích AI + quy tắc' : 'Quy tắc nội dung, VietQR và tra cứu link')),
    headline:
      (liveHits.length && 'Phát hiện tiền sử tố cáo lừa đảo trực tuyến')
      || (listed && 'Đường link nằm trong danh sách cảnh báo')
      || calibratedHeadline
      || o?.headline
      || (cyber.findings.length ? 'Phát hiện dấu hiệu tấn công mạng / mã độc' : rules.headline),
    summary: calibratedSummary || o?.summary || (isLookupOnly && !liveHits.length
      ? 'Chưa ghi nhận bài tố cáo công khai khớp với mã định danh này. Tuy nhiên kẻ gian thường xuyên mua tài khoản rác mới mở — hãy dán kèm đoạn hội thoại hoặc ảnh chụp để AI phân tích sâu hơn.'
      : rules.summary),
    red_flags: redFlags,
    timeline: (newsCalibratedAi || newsIdCautionOffline) ? [] : (o?.timeline?.length ? o.timeline : (offlineSynth.timeline.length ? offlineSynth.timeline : rules.timeline)),
    evidence,
    breakdown: anySignal ? { rules: rulePoints, osint: osintStatus === 'exact' || osintStatus === 'none' ? linkPoints : null, behavior: ai ? aiScore : null } : null,
    osint: { status: osintStatus, detail: osintDetail },
    news_verification: newsCheck,
    iocs: finalIocs,
    osint_links: finalOsintLinks,
    live_osint_hits: liveHits,
    cyber_findings: cyber.findings,
    decoded_payloads: cyber.decodedPayloads,
    entity_warnings: entityCheck.warnings,
    threat_memory_hit: memMatch.hit ? { ...memMatch.hit, similarity: memMatch.similarity } : null,
    recommendations: [...new Set([
      ...(liveHits.length ? ['Dừng giao dịch ngay lập tức — định danh này đã có hồ sơ bị tố cáo công khai.'] : []),
      ...(listed ? ['Không mở đường link này và không nhập bất kỳ thông tin nào.'] : []),
      ...cyber.findings.map((cf) => cf.remediation).filter(Boolean),
      ...((newsCalibratedAi || newsIdCautionOffline) ? [
        'Ưu tiên đến trực tiếp bộ phận tiếp dân tại trụ sở cơ quan/phường/xã thay vì gửi ảnh 2 mặt giấy tờ tùy thân cho tài khoản lạ trên mạng xã hội.',
        'Nếu cần xác minh trước khi đi, gọi số điện thoại trực ban công khai của cơ quan địa phương hoặc hỏi tổ trưởng dân phố/cảnh sát khu vực quen biết.',
        'Tuyệt đối không chuyển tiền, không bấm link lạ, không cài ứng dụng ngoài kho chính thức và không đọc mã OTP cho bất kỳ ai.',
      ] : []),
      ...(o?.recommendations ?? []),
      ...rules.recommendations,
    ])].slice(0, 7),
    questions: o?.questions?.length ? o.questions : (offlineSynth.questions.length ? offlineSynth.questions : rules.questions),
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

// Multi-source IOC Extractor, Cross-Entity Consistency & Live OSINT Reputation Checks.
// Pure Web Fetch API (compatible with Cloudflare Pages Functions and Node 18+).
// Zero hardcoded scammer accounts; every reputation check queries public sources live when enabled.

const TIMEOUT_MS = 4500;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

export const BARE_ACCOUNT_QUERY_RE = /^\s*(?:(?:kiểm\s*tra|kiem\s*tra|check|tra\s*cứu|tra\s*cuu|tìm|tim|xem|stk|số\s*tài\s*khoản|so\s*tai\s*khoan|sđt|sdt|số\s*điện\s*thoại|so\s*dien\s*thoai|tài\s*khoản|tai\s*khoan)\s*[:#-]?\s*)*(\d[\d\s.\-]{5,22}\d)(?:\s*(?:có\s*lừa\s*đảo\s*không|co\s*lua\s*dao\s*khong|lừa\s*đảo\s*không|lua\s*dao\s*khong|có\s*uy\s*tín\s*không|uy\s*tín\s*không|phốt|scam|\?))*\s*$/iu;

export const VN_PHONE_FLEX_RE = /(?<!\d)(?:\+84|0)[35789](?:[\s.\-]?\d){8}(?!\d)/g;

const BANK_CTX_RE = /(?:stk(?:\s*(?:nhận\s*tiền|người\s*nhận|cá\s*nhân|chuyển\s*khoản|cọc))?|số\s*tk|so\s*tk|số\s*tài\s*khoản(?:\s*(?:nhận\s*tiền|người\s*nhận|cá\s*nhân))?|so\s*tai\s*khoan|tài\s*khoản(?:\s*(?:nhận(?:\s*tiền)?|ngân\s*hàng|tạm\s*giữ|hỗ\s*trợ|thứ\s*3|cá\s*nhân))?|tai\s*khoan|tk\s*nhận|chuyển\s*(?:vào|khoản|tiền|cọc|trả|gấp|tạm)?\s*(?:vào|cho)?|vietcombank|vcb|techcombank|tcb|mb\s*bank|mbbank|vp\s*bank|vpbank|bidv|vietinbank|agribank|acb|sacombank|tpbank|vib|hdbank|ocb|shb|lpbank|msb|eximbank|seabank|nam\s*a\s*bank|cake|timo|momo)\s*[:#-]?\s*(?:ngân\s*hàng\s+[A-Za-zÀ-ỹ\s]{2,25})?\s*(\d{6,19}|\d{3,4}(?:\s+\d{3,4}){1,4})\b|\b(\d{9,16})\s*(?:vietcombank|vcb|techcombank|tcb|mbbank|mb\s*bank|vpbank|vp\s*bank|bidv|vietinbank|agribank|acb|sacombank|tpbank|vib|ocb|shb|lpbank|msb)\b/giu;

const FB_LINK_RE = /(?:https?:\/\/)?(?:www\.|m\.)?(?:facebook\.com|fb\.com)\/([^\s<>"')\]?#]+(?:\?[^\s<>"')\]]*)?)/gi;
const EMAIL_RE = /\b([A-Za-z0-9._%+-]{3,64}@(?:gmail\.com|yahoo\.com|outlook\.com|hotmail\.com|icloud\.com|[A-Za-z0-9.-]+\.[A-Za-z]{2,}))\b/gi;
const SHA256_RE = /\b[a-fA-F0-9]{64}\b/g;

const FREE_EMAIL_DOMAINS = ['@gmail.com', '@yahoo.com', '@hotmail.com', '@outlook.com'];
const IGNORED_HOSTS = new Set([
  'facebook.com', 'www.facebook.com', 'm.facebook.com', 'fb.com',
  'gmail.com', 'google.com', 'www.google.com', 'outlook.com', 'hotmail.com', 'yahoo.com', 'icloud.com',
  'momo.vn', 'vietcombank.com.vn', 'shopee.vn', 'zalo.me', 'zalo.vn', 'gdt.gov.vn', 'dichvucong.gov.vn',
]);

// Lookup-counter / generic directory pages that are NOT scam accusation profiles.
const NOISE_URL_RE = /(?:checkscam\.vn\/thongtin\/|checkscam\.com\.vn\/tra-cuu|masothue\.|thuvienphapluat\.|dulieuphapluat\.|hsctvn\.|tratencongty\.|truecaller\.|trangtrang\.|kiemtrasola\.|maps\.google\.|youtube\.com\/watch|wikipedia\.org)/i;

const SCAM_CONFIRM_RE = /(?:lừa\s*đảo|lua\s*dao|bị\s*tố\s*cáo|bi\s*to\s*cao|bị\s*cảnh\s*báo|bi\s*canh\s*bao|bóc\s*phốt|boc\s*phot|chiếm\s*đoạt|chiem\s*doat|kẻ\s*gian|ke\s*gian|scammer|cảnh\s*báo\s*lừa|canh\s*bao\s*lua|tố\s*cáo\s*lừa|to\s*cao\s*lua)/iu;
const CLEAN_COUNTER_RE = /(?:chưa\s*ghi\s*nhận\s*cảnh\s*báo|chua\s*ghi\s*nhan\s*canh\s*bao|được\s*tổng\s*hợp\s*từ\s*những\s*đánh\s*giá|lượt\s*tra\s*cứu)/iu;

export function isNoiseOsintUrl(url) {
  return NOISE_URL_RE.test(String(url || ''));
}

export function isBareLookupQuery(text) {
  const s = String(text || '').trim();
  if (!s || s.length > 90) return false;
  if (BARE_ACCOUNT_QUERY_RE.test(s)) return true;
  const phoneOnly = s.replace(/[\s.\-]/g, '');
  return /^(?:\+84|0)[35789]\d{8}$/.test(phoneOnly);
}

function hostOf(url) {
  try {
    return new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname.toLowerCase();
  } catch {
    return '';
  }
}

export function extractIocsAndOsintLinks(text, urls = [], qrAccount = null) {
  const src = String(text || '');
  const iocs = [];
  const osintLinks = [];
  const seen = new Set();

  // 1. Vietnamese Phone Numbers
  const phonesFound = new Set();
  for (const m of src.matchAll(VN_PHONE_FLEX_RE)) {
    let norm = m[0].replace(/[\s.\-]/g, '');
    if (norm.startsWith('+84')) norm = `0${norm.slice(3)}`;
    if (norm.length === 10) phonesFound.add(norm);
  }

  // 2. Bank Account Numbers (6..19 digits)
  const accounts = [];
  const mBare = BARE_ACCOUNT_QUERY_RE.exec(src.trim());
  if (mBare) {
    const cand = mBare[1].replace(/[\s.\-]/g, '');
    if (cand.length >= 6 && cand.length <= 19 && !phonesFound.has(cand)) accounts.push(cand);
  }
  for (const m of src.matchAll(BANK_CTX_RE)) {
    const rawAcc = m[1] || m[2] || '';
    const acc = rawAcc.replace(/\s+/g, '');
    if (acc.length >= 6 && acc.length <= 19 && !accounts.includes(acc) && !phonesFound.has(acc)) {
      accounts.push(acc);
    }
  }
  if (qrAccount) {
    const cleanQrAcc = String(qrAccount).replace(/\s+/g, '');
    if (cleanQrAcc.length >= 6 && !accounts.includes(cleanQrAcc)) accounts.push(cleanQrAcc);
  }

  for (const acc of accounts.slice(0, 4)) {
    seen.add(`STK:${acc}`);
    iocs.push({
      kind: 'STK_NGAN_HANG',
      value: acc,
      status: 'VERIFY_RECOMMENDED',
      note: 'Có thể đối chiếu trực tuyến trên CheckScam.vn, CheckScam.com.vn, NCSC & Facebook',
    });
    const q = encodeURIComponent(acc);
    osintLinks.push(
      { indicator: `STK ${acc}`, provider: 'CheckScam.vn', url: `https://www.google.com/search?q=${encodeURIComponent(`site:checkscam.vn "${acc}"`)}`, label: `CheckScam.vn: STK ${acc}` },
      { indicator: `STK ${acc}`, provider: 'CheckScam.com.vn', url: `https://checkscam.com.vn/tra-cuu?q=${q}`, label: `CheckScam.com.vn: STK ${acc}` },
      { indicator: `STK ${acc}`, provider: 'Tín Nhiệm Mạng (NCSC)', url: 'https://tinnhiemmang.vn/tra-cuu-tai-khoan', label: `NCSC: STK ${acc}` },
      { indicator: `STK ${acc}`, provider: 'Google Phốt', url: `https://www.google.com/search?q=${encodeURIComponent(`"${acc}" ("lừa đảo" OR "checkscam" OR "phốt")`)}`, label: `Google: STK ${acc}` },
      { indicator: `STK ${acc}`, provider: 'Facebook Phốt', url: `https://www.facebook.com/search/posts/?q=${encodeURIComponent(`${acc} lừa đảo`)}`, label: `Facebook: STK ${acc}` },
    );
  }

  // 3. Phone Numbers
  for (const phone of [...phonesFound].slice(0, 3)) {
    seen.add(`PHONE:${phone}`);
    iocs.push({
      kind: 'SO_DIEN_THOAI',
      value: phone,
      status: 'VERIFY_RECOMMENDED',
      note: 'Tra cứu SĐT trực tuyến trên CheckScam, Google, Facebook & tổng đài 156',
    });
    const q = encodeURIComponent(phone);
    osintLinks.push(
      { indicator: `SĐT ${phone}`, provider: 'CheckScam.com.vn', url: `https://checkscam.com.vn/tra-cuu?q=${q}`, label: `CheckScam: SĐT ${phone}` },
      { indicator: `SĐT ${phone}`, provider: 'Google Phốt', url: `https://www.google.com/search?q=${encodeURIComponent(`"${phone}" ("lừa đảo" OR "mạo danh" OR "phốt")`)}`, label: `Google: SĐT ${phone}` },
      { indicator: `SĐT ${phone}`, provider: 'Facebook Phốt', url: `https://www.facebook.com/search/posts/?q=${encodeURIComponent(`${phone} lừa đảo`)}`, label: `Facebook: SĐT ${phone}` },
    );
  }

  // 4. Facebook UIDs & Pages
  for (const m of src.matchAll(FB_LINK_RE)) {
    const rawPath = m[1].trim().replace(/[.,;!?]+$/, '');
    const idMatch = rawPath.match(/profile\.php\?[^#\s]*?\bid=(\d{6,20})/i);
    if (idMatch) {
      const uid = idMatch[1];
      if (seen.has(`FB_UID:${uid}`)) continue;
      seen.add(`FB_UID:${uid}`);
      const isNewUid = uid.startsWith('615');
      iocs.push({
        kind: 'FACEBOOK_UID',
        value: uid,
        status: isNewUid ? 'WATCHLIST_HIT' : 'VERIFY_RECOMMENDED',
        note: isNewUid
          ? `Tài khoản Facebook cá nhân mới tạo (UID ${uid.slice(0, 4)}...) — cảnh giác cao khi tự xưng Kế toán/CSKH!`
          : `Định danh Facebook cá nhân (UID ${uid}) — nên kiểm tra lịch sử hoạt động`,
      });
      osintLinks.push(
        { indicator: `FB ID ${uid}`, provider: 'CheckScam.com.vn', url: `https://checkscam.com.vn/tra-cuu?q=${encodeURIComponent(uid)}`, label: `CheckScam: FB ID ${uid}` },
        { indicator: `FB ID ${uid}`, provider: 'Facebook Phốt', url: `https://www.facebook.com/search/posts/?q=${encodeURIComponent(`${uid} lừa đảo`)}`, label: `Facebook: Tìm phốt ID ${uid}` },
      );
      continue;
    }
    const slug = rawPath.replace(/^\/+/, '').split(/[/?]/)[0];
    if (slug && !['search', 'ads', 'share', 'groups', 'watch', 'profile.php', 'permalink.php', 'reel', 'story.php'].includes(slug.toLowerCase()) && !seen.has(`FB_PAGE:${slug}`)) {
      seen.add(`FB_PAGE:${slug}`);
      iocs.push({
        kind: 'FACEBOOK_PAGE',
        value: `fb.com/${slug}`,
        status: 'VERIFY_RECOMMENDED',
        note: 'Kiểm tra lịch sử đổi tên & quốc gia quản trị trên Meta Ad Library',
      });
      osintLinks.push(
        { indicator: `FB ${slug}`, provider: 'Meta Ad Library', url: `https://www.facebook.com/ads/library/?active_status=all&ad_type=all&country=VN&q=${encodeURIComponent(slug)}`, label: `Meta Ad Library: ${slug}` },
        { indicator: `FB ${slug}`, provider: 'Facebook Phốt', url: `https://www.facebook.com/search/posts/?q=${encodeURIComponent(`${slug} lừa đảo`)}`, label: `Facebook: Phốt ${slug}` },
      );
    }
  }

  // 5. Emails (flag free email for commercial/official impersonation)
  for (const m of src.matchAll(EMAIL_RE)) {
    const em = m[1].toLowerCase();
    if (seen.has(`EMAIL:${em}`)) continue;
    seen.add(`EMAIL:${em}`);
    const isFreeBiz = FREE_EMAIL_DOMAINS.some((d) => em.endsWith(d)) && /(?:homestay|resort|hotel|khách\s*sạn|villa|công\s*ty|ngân\s*hàng|thuế)/i.test(src);
    iocs.push({
      kind: 'EMAIL',
      value: em,
      status: isFreeBiz ? 'WATCHLIST_HIT' : 'VERIFY_RECOMMENDED',
      note: isFreeBiz
        ? 'Tự xưng tổ chức/cơ sở lưu trú chính chủ nhưng dùng email cá nhân miễn phí (@gmail.com)'
        : 'Địa chỉ email liên hệ trích xuất từ nội dung',
    });
  }

  // 6. External Domains & SHA-256
  for (const u of urls.slice(0, 4)) {
    const host = hostOf(u);
    if (!host || IGNORED_HOSTS.has(host) || seen.has(`DOMAIN:${host}`)) continue;
    seen.add(`DOMAIN:${host}`);
    iocs.push({
      kind: 'TEN_MIEN_URL',
      value: host,
      status: 'SUSPICIOUS_EXTERNAL',
      note: 'Đối chiếu tên miền với Chống Lừa Đảo, Google Safe Browsing & VirusTotal',
    });
    const q = encodeURIComponent(host);
    osintLinks.push(
      { indicator: host, provider: 'Chống Lừa Đảo', url: `https://chongluadao.vn/?s=${q}`, label: `Chống Lừa Đảo: ${host}` },
      { indicator: host, provider: 'Google Safe Browsing', url: `https://transparencyreport.google.com/safe-browsing/search?url=${q}`, label: `Google Safe Browsing: ${host}` },
      { indicator: host, provider: 'VirusTotal', url: `https://www.virustotal.com/gui/domain/${q}`, label: `VirusTotal: ${host}` },
    );
  }

  for (const m of src.matchAll(SHA256_RE)) {
    const h = m[0].toLowerCase();
    if (seen.has(`SHA256:${h}`)) continue;
    seen.add(`SHA256:${h}`);
    iocs.push({ kind: 'MA_BAM_SHA256', value: `${h.slice(0, 16)}...${h.slice(-8)}`, status: 'MALWARE_HASH_CHECK', note: 'Tra cứu mã băm SHA-256 trên VirusTotal' });
    osintLinks.push({ indicator: `SHA256 ${h.slice(0, 10)}...`, provider: 'VirusTotal', url: `https://www.virustotal.com/gui/file/${h}`, label: 'VirusTotal: SHA-256' });
  }

  return { iocs, osintLinks: osintLinks.slice(0, 24) };
}

// Cross-Entity Consistency: catches mismatches between claimed identity and actual payment/contact targets.
export function evaluateEntityConsistency(text, iocs = []) {
  const src = String(text || '');
  const warnings = [];
  const findings = [];
  let score = 0;

  const stks = iocs.filter((i) => i.kind === 'STK_NGAN_HANG').map((i) => i.value);
  const emails = iocs.filter((i) => i.kind === 'EMAIL').map((i) => i.value);
  const fbUids = iocs.filter((i) => i.kind === 'FACEBOOK_UID').map((i) => i.value);

  // 1. State authority / police / tax / utility demanding transfer to a commercial/personal STK
  if (/(?:công\s*an|cục\s*c02|bộ\s*công\s*an|viện\s*kiểm\s*sát|tòa\s*án|chi\s*cục\s*thuế|cơ\s*quan\s*thuế|điện\s*lực|evn|bhxh)/i.test(src) && stks.length > 0 && /(?:chuyển|nộp|tạm\s*giữ|lệ\s*phí|quyết\s*toán|đóng\s*phí|xác\s*minh)/i.test(src)) {
    const msg = `Mâu thuẫn pháp nhân nghiêm trọng: Tự xưng cơ quan Nhà nước / Công an / Thuế nhưng yêu cầu chuyển tiền trực tiếp vào STK (${stks[0]}). Cơ quan công quyền KHÔNG BAO GIỜ thu tiền xác minh qua STK cá nhân.`;
    warnings.push(msg);
    findings.push({ quote: stks[0], signal: msg, points: 45 });
    score = Math.max(score, 78);
  }

  // 2. Hotel / Resort / Company claiming official page while using free @gmail.com email
  const freeEmail = emails.find((em) => FREE_EMAIL_DOMAINS.some((d) => em.endsWith(d)));
  if (freeEmail && /(?:homestay|resort|hotel|khách\s*sạn|villa|công\s*ty|ngân\s*hàng|page\s*chính\s*chủ)/i.test(src)) {
    const msg = `Mâu thuẫn nhận diện thương hiệu: Tự xưng cơ sở lưu trú/doanh nghiệp chính chủ nhưng lại sử dụng email cá nhân miễn phí (${freeEmail}).`;
    warnings.push(msg);
    findings.push({ quote: freeEmail, signal: msg, points: 30 });
    score = Math.max(score, 45);
  }

  // 3. Redirecting refund/compensation to a newly-created personal Facebook UID (615...) posing as Accountant/Auditor
  const newUid = fbUids.find((u) => u.startsWith('615'));
  if (newUid && /(?:kế\s*toán|kiểm\s*toán|hoàn\s*tiền|bồi\s*thường|chuyển\s*sai|sai\s*nội\s*dung|đặt\s*phòng|cọc)/i.test(src)) {
    const msg = `Bẫy điều hướng đa tầng sang Facebook cá nhân mới lập (UID ${newUid}): Khách sạn/doanh nghiệp thật KHÔNG BAO GIỜ bắt khách nhắn riêng cho Facebook cá nhân tự xưng 'Kế toán / Kiểm toán' để hoàn tiền.`;
    warnings.push(msg);
    findings.push({ quote: `UID ${newUid}`, signal: msg, points: 45 });
    score = Math.max(score, 80);
  }

  return { score, warnings, findings };
}

function containsExactIndicator(haystack, indicator) {
  const digits = String(indicator || '').replace(/\D/g, '');
  if (digits.length < 6) return String(haystack || '').toLowerCase().includes(String(indicator || '').toLowerCase());
  const compact = String(haystack || '').replace(/[\s.\-_]/g, '');
  const re = new RegExp(`(?<!\\d)${digits}(?!\\d)`);
  return re.test(compact);
}

function stripTags(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#x27;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

async function queryCheckAdm(indicator, fetchImpl) {
  const qClean = indicator.replace(/\D/g, '');
  if (qClean.length < 6) return [];
  const url = `https://checkadm.vn/wp-json/wp/v2/posts?search=${encodeURIComponent(qClean.slice(0, 8))}&per_page=5`;
  try {
    const res = await fetchImpl(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) return [];
    const items = await res.json();
    if (!Array.isArray(items)) return [];
    const hits = [];
    for (const item of items) {
      const title = stripTags(item?.title?.rendered || '');
      const excerpt = stripTags(item?.excerpt?.rendered || '');
      const combined = `${title} ${excerpt}`;
      if (containsExactIndicator(combined, qClean) && SCAM_CONFIRM_RE.test(combined)) {
        hits.push({
          indicator,
          source: 'CheckAdm.vn Live',
          url: item.link || `https://checkadm.vn/?s=${encodeURIComponent(qClean)}`,
          snippet: `${title} — ${excerpt}`.slice(0, 220),
          points: 85,
        });
      }
    }
    return hits;
  } catch {
    return [];
  }
}

async function queryCheckScamComVn(indicator, fetchImpl) {
  const qClean = indicator.replace(/\D/g, '');
  if (qClean.length < 6) return [];
  const url = `https://checkscam.com.vn/tra-cuu?q=${encodeURIComponent(qClean)}`;
  try {
    const res = await fetchImpl(url, { headers: { 'User-Agent': UA, Accept: 'text/html' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) return [];
    const html = await res.text();
    const hits = [];
    const linkRe = /href="((?:https:\/\/checkscam\.com\.vn)?\/ho-so\/[^"]+)"[^>]*>([\s\S]{0,400}?)<\/a>/gi;
    for (const m of html.matchAll(linkRe)) {
      const fullUrl = m[1].startsWith('http') ? m[1] : `https://checkscam.com.vn${m[1]}`;
      const start = Math.max(0, m.index - 200);
      const ctx = stripTags(html.slice(start, m.index + 600));
      if (!containsExactIndicator(ctx, qClean)) continue;
      hits.push({
        indicator,
        source: 'CheckScam.com.vn Live',
        url: fullUrl,
        snippet: ctx.slice(0, 220),
        points: 90,
      });
      if (hits.length >= 2) break;
    }
    return hits;
  } catch {
    return [];
  }
}

async function queryYahooScamIndex(indicator, fetchImpl) {
  const hits = [];
  const queries = [
    { host: 'vn.search.yahoo.com', q: `site:checkscam.vn "${indicator}"`, src: 'CheckScam.vn Live' },
    { host: 'search.yahoo.com', q: `"${indicator}" ("lừa đảo" OR "checkscam" OR "bóc phốt")`, src: 'Web / Facebook OSINT' },
  ];
  for (const { host, q, src } of queries) {
    try {
      const res = await fetchImpl(`https://${host}/search?p=${encodeURIComponent(q)}`, {
        headers: { 'User-Agent': UA, 'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.8' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) continue;
      const html = await res.text();
      const blocks = html.split(/class="[^"]*\bdd\s+algo\b[^"]*"/i).slice(1, 7);
      for (const blk of blocks) {
        const hrefM = blk.match(/href="(https?:\/\/[^"]+)"/i);
        let href = hrefM ? hrefM[1] : '';
        const ruM = href.match(/\/RU=([^/]+)\//i);
        if (ruM) {
          try { href = decodeURIComponent(ruM[1]); } catch { /* keep */ }
        }
        if (!href || isNoiseOsintUrl(href)) continue;
        const text = stripTags(blk).slice(0, 420);
        if (!containsExactIndicator(text, indicator)) continue;
        if (CLEAN_COUNTER_RE.test(text)) continue;
        // Strip brand domain names before testing scam keywords so "CheckScam.vn" alone does not false-positive.
        const textNoBrand = text.replace(/checkscam(?:\.com)?\.vn/gi, '');
        if (!SCAM_CONFIRM_RE.test(textNoBrand)) continue;
        hits.push({
          indicator,
          source: href.includes('checkscam') ? 'CheckScam.vn Live' : href.includes('facebook.com') ? 'Facebook Phốt Live' : src,
          url: href,
          snippet: text.slice(0, 220),
          points: 88,
        });
        if (hits.length >= 3) break;
      }
    } catch {
      // Non-fatal network error; continue with other sources.
    }
  }
  return hits;
}

export async function runLiveReputationChecks(iocs, env = {}, fetchImpl = fetch) {
  // Opt-in or auto-enabled only when explicitly configured via env.ENABLE_LIVE_OSINT === 'true'
  // (keeps offline unit tests deterministic and fast while production Cloudflare/Node deployments can enable it!).
  if (env?.ENABLE_LIVE_OSINT !== 'true') {
    return { hits: [], checked: [], status: 'not_run' };
  }
  const candidates = iocs
    .filter((i) => i.kind === 'STK_NGAN_HANG' || i.kind === 'SO_DIEN_THOAI' || i.kind === 'FACEBOOK_UID')
    .map((i) => i.value)
    .slice(0, 2);

  if (!candidates.length) return { hits: [], checked: [], status: 'not_run' };

  const results = await Promise.all(
    candidates.map(async (ind) => {
      const [csCom, adm, web] = await Promise.all([
        queryCheckScamComVn(ind, fetchImpl),
        queryCheckAdm(ind, fetchImpl),
        queryYahooScamIndex(ind, fetchImpl),
      ]);
      return [...csCom, ...adm, ...web];
    }),
  );

  const dedup = [];
  const seenUrls = new Set();
  for (const h of results.flat()) {
    if (seenUrls.has(h.url)) continue;
    seenUrls.add(h.url);
    dedup.push(h);
  }
  return {
    hits: dedup.slice(0, 5),
    checked: candidates,
    status: dedup.length ? 'exact' : 'none',
  };
}

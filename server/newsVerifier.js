// Multi-source Live News & Official Policy Fact-Checker (0đ API, zero API keys, pure Web Fetch).
// Queries official Vietnamese .gov.vn portals & mainstream press via public RSS feeds
// (Google News VN, Google News site:gov.vn, Scam-Warning Cross-Check & Bing News VN)
// using strictly anonymized public-topic keywords (zero PII ever leaves the server).

const TIMEOUT_MS = 3500;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

// Trusted mainstream Vietnamese press & official government domains (never blogs/forums/social).
const TRUSTED_PRESS_DOMAINS = [
  'baochinhphu.vn', 'chinhphu.vn', 'bocongan.gov.vn', 'cand.com.vn', 'vtv.vn', 'vov.vn',
  'vnexpress.net', 'tuoitre.vn', 'thanhnien.vn', 'dantri.com.vn', 'vietnamnet.vn',
  'laodong.vn', 'nld.com.vn', 'vietnamplus.vn', 'nhandan.vn', 'thanhtra.com.vn',
  'sggp.org.vn', 'plo.vn', 'tienphong.vn', 'baotintuc.vn', 'baophapluat.vn',
  'vtcnews.vn', 'vietnam.vn', 'vneconomy.vn', 'cafef.vn', 'hanoimoi.vn',
  'kinhtedothi.vn', 'phapluatplus.vn', 'baoxaydung.com.vn', 'baodautu.vn',
  'baohaiquanvietnam.vn', 'tapchitaichinh.vn', 'thoibaotaichinhvietnam.vn',
  'sbv.gov.vn', 'gdt.gov.vn', 'dichvucong.gov.vn', 'baohiemxahoi.gov.vn',
];

const PUBLIC_CLAIM_TRIGGER_RE = /(?:công\s*an|cảnh\s*sát|bộ\s*công\s*an|viện\s*kiểm\s*sát|tòa\s*án|ubnd|ủy\s*ban\s*nhân\s*dân|cơ\s*quan\s*thuế|chi\s*cục\s*thuế|tổng\s*cục\s*thuế|bảo\s*hiểm\s*xã\s*hội|bhxh|điện\s*lực|evn|ngân\s*hàng\s*nhà\s*nước|sở\s*(?:giao\s*thông|xây\s*dựng|tài\s*nguyên|tư\s*pháp|giáo\s*dục|y\s*tế)|kế\s*hoạch|chiến\s*dịch|chủ\s*trương|nghị\s*định|thông\s*tư|quyết\s*định|tổng\s*rà\s*soát|làm\s*sạch\s*dữ\s*liệu|định\s*danh|vneid|etax|sinh\s*trắc\s*học|phạt\s*nguội|hóa\s*đơn\s*điện\s*tử|sáp\s*nhập|căn\s*cước|gplx|giấy\s*phép\s*lái\s*xe|dịch\s*vụ\s*công|thu\s*hồi\s*sản\s*phẩm|miễn\s*phí\s*học\s*phí|hỗ\s*trợ\s*tiền)/iu;

const SCAM_HEADLINE_RE = /(?:lừa\s*đảo|lua\s*dao|giả\s*mạo|gia\s*mao|mạo\s*danh|mao\s*danh|chiêu\s*trò|chieu\s*tro|thủ\s*đoạn|thu\s*doan|cảnh\s*báo\s*(?:lừa|giả|chiêu|thủ|mạo|bẫy)|đánh\s*cắp|danh\s*cap|chiếm\s*đoạt|chiem\s*doat|bẫy\s*lừa|bay\s*lua|tin\s*giả|tin\s*gia|bóc\s*trần|boc\s*tran|cẩn\s*trọng.*(?:tin\s*nhắn|cuộc\s*gọi|mất\s*tiền))/iu;

const GENERIC_STUB_RE = /^(?:cổng\s+thông\s+tin\s+điện\s+tử|trang\s+thông\s+tin\s+điện\s+tử|tin\s+tức|trang\s+chủ)(?:\s+[a-zà-ỹ\s.-]{0,45})?$/iu;

const STOPWORDS = new Set([
  'xin', 'chao', 'ong', 'ba', 'anh', 'chi', 'em', 'toi', 'ban', 'quy', 'khach',
  'kinh', 'moi', 'den', 'bo', 'phan', 'tiep', 'dan', 'cua', 'de', 'duoc', 'huong',
  'va', 'cac', 'loai', 'neu', 'khong', 'co', 'thoi', 'gian', 'thi', 'gui', 'qua',
  'con', 'da', 'len', 'roi', 'chan', 'thanh', 'cam', 'on', 'vui', 'long',
  'theo', 'tai', 'cho', 'voi', 'trong', 'nhung', 'nay', 'do', 'la', 'bi', 'se',
  'hay', 'hoac', 'nho', 'cam', 'hinh', 'anh', 'hai', 'mat', 'tong', 'hop', 'a',
  'tu', 've', 'mot', 'nguoi', 'ngay', 'hom', 'thuc', 'hien', 'khi', 'lien', 'he',
]);

function foldVi(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase();
}

export function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isFinite(n) && n > 0 && n < 0x10ffff ? String.fromCodePoint(n) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const n = parseInt(hex, 16);
      return Number.isFinite(n) && n > 0 && n < 0x10ffff ? String.fromCodePoint(n) : '';
    })
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function hostOf(url) {
  try {
    return new URL(String(url || '')).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function classifyPublisherTrust(sourceUrl, sourceName = '') {
  const host = hostOf(sourceUrl);
  if (host) {
    if (host.endsWith('.gov.vn') || host === 'baochinhphu.vn' || host === 'chinhphu.vn' || host === 'cand.com.vn') {
      return 'gov';
    }
    if (TRUSTED_PRESS_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`))) {
      return 'press';
    }
    if (/^(?:bao|congan|ubnd|hdnd|snv|sgtvt|stttt)[a-z0-9-]*\.(?:com\.vn|vn|org\.vn)$/i.test(host)) {
      return 'press';
    }
  }
  // Fallback when RSS (like Bing News) omits <source url> but provides authoritative source name or URL inside link
  const lowName = foldVi(sourceName);
  if (/(?:cong thong tin|bo cong an|cong an tinh|cong an tp|cong an thanh pho|bao chinh phu|chinh phu|uy ban nhan dan|ubnd)/.test(lowName)) {
    return 'gov';
  }
  if (/(?:vnexpress|tuoi tre|thanh nien|dan tri|vietnamnet|lao dong|nguoi lao dong|vietnamplus|nhan dan|vtv|vov|bao thanh tra|phap luat|tien phong|sai gon giai phong|vietnam\.vn|bao tin tuc|cong an nhan dan)/.test(lowName)) {
    return 'press';
  }
  return 'unknown';
}

export function shouldVerifyNews(text) {
  const s = String(text || '').trim();
  if (s.length < 24) return false;
  return PUBLIC_CLAIM_TRIGGER_RE.test(s);
}

// Privacy-safe topic extractor: removes personal names, birth years, phones, accounts & URLs
// before building a concise anonymized public-policy query.
export function extractNewsTopic(text) {
  let clean = String(text || '')
    // Remove URLs, emails, phone numbers, long numeric IDs/accounts, birth years
    .replace(/https?:\/\/\S+|www\.\S+/gi, ' ')
    .replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi, ' ')
    .replace(/(?:\+84|0)[35789](?:[\s.\-]?\d){8}\b/g, ' ')
    .replace(/\b\d{6,}\b/g, ' ')
    .replace(/\b(?:19|20)\d{2}\b/g, ' ')
    // Strip personal greeting & officer contact names (PII)
    .replace(/(?:xin\s+chào|kính\s+gửi|kính\s+mời|thân\s+gửi)\s+(?:ông\/bà|anh\/chị|ông|bà|anh|chị|quý\s+khách|công\s+dân)[^.!?\n]{0,45}/giu, ' ')
    .replace(/(?:liên\s+hệ|gặp)\s+(?:đồng\s+chí|anh|chị|ông|bà|cán\s+bộ)\s+[A-ZÀ-Ỹ][A-Za-zÀ-ỹ\s]{1,30}/gu, ' ')
    // Strip hyper-local ward/commune proper names so national/provincial policy news matches
    .replace(/(?:phường|xã|thị\s+trấn|ấp|khu\s+phố|tổ\s+dân\s+phố)\s+[A-ZÀ-Ỹ][a-zà-ỹ]+(?:\s+[A-ZÀ-Ỹ][a-zà-ỹ]+){0,2}/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Prefer extracting the core institutional/campaign phrase
  const phrasePatterns = [
    /(?:thực\s+hiện|triển\s+khai|về\s+việc)\s+([^.!?\n;]{12,95})/iu,
    /((?:kế\s+hoạch|chiến\s+dịch|chương\s+trình|tổng\s+rà\s+soát|làm\s+sạch\s+dữ\s+liệu|cập\s+nhật\s+vneid|nghị\s+định\s+\d+|sinh\s+trắc\s+học|hóa\s+đơn\s+điện\s+tử|phạt\s+nguội|định\s+danh)[^.!?\n;]{4,80})/iu,
    /((?:công\s+an|cơ\s+quan\s+thuế|chi\s+cục\s+thuế|bảo\s+hiểm\s+xã\s+hội|điện\s+lực|ngân\s+hàng)[^.!?\n;]{8,80})/iu,
  ];

  let candidate = '';
  for (const re of phrasePatterns) {
    const m = re.exec(clean);
    if (m && m[1]) {
      candidate = m[1].trim();
      break;
    }
  }
  if (!candidate) candidate = clean;

  // Keep concise high-signal words (5..9 words)
  const rawWords = candidate
    .replace(/[^\p{L}\p{N}\s/-]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);

  const selected = [];
  const seen = new Set();
  for (const w of rawWords) {
    const f = foldVi(w);
    if (STOPWORDS.has(f) || seen.has(f)) continue;
    // Skip standalone ALL-CAPS personal names (2+ uppercase letters) except known acronyms
    if (/^\p{Lu}{2,}$/u.test(w) && !/^(?:GPLX|CCCD|CMND|VNEID|ETAX|BHXH|EVN|UBND|CSGT|TNCN|GTGT|QR|OTP|APK|AI)$/i.test(w)) {
      continue;
    }
    seen.add(f);
    selected.push(w);
    if (selected.length >= 9) break;
  }

  // Ensure institutional anchor (e.g., công an / thuế / ngân hàng / điện lực) is present if mentioned in source
  const foldedSrc = foldVi(clean);
  const foldedOut = foldVi(selected.join(' '));
  const anchors = [
    ['cong an', 'công an'],
    ['co quan thue', 'cơ quan thuế'],
    ['bao hiem xa hoi', 'bảo hiểm xã hội'],
    ['dien luc', 'điện lực'],
    ['ngan hang', 'ngân hàng'],
  ];
  for (const [k, label] of anchors) {
    if (foldedSrc.includes(k) && !foldedOut.includes(k) && !foldedOut.endsWith(k.split(' ')[0]) && selected.length < 10) {
      selected.push(label);
      break;
    }
  }

  return selected.join(' ').trim();
}

function parseRssItems(xml, feedProvider) {
  const blocks = String(xml || '').split(/<item\b[^>]*>/i).slice(1, 10);
  const items = [];
  for (const block of blocks) {
    const pick = (tag) => {
      const m = block.match(new RegExp(`<${tag}[^>]*>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?<\\/${tag}>`, 'i'));
      return m ? decodeHtmlEntities(m[1]) : '';
    };
    const rawTitle = pick('title');
    if (!rawTitle) continue;
    let link = pick('link');
    // Bing News wraps real article URL inside ?url=https%3a%2f%2f...
    let realUrl = link;
    if (link.includes('bing.com/news/apiclick')) {
      try {
        const u = new URL(link).searchParams.get('url');
        if (u && u.startsWith('https://')) realUrl = u;
      } catch {
        // keep original link
      }
    }
    const sourceUrl = decodeHtmlEntities((block.match(/<source[^>]*url="([^"]+)"/i) || [])[1] || '');
    const sourceTag = pick('source') || pick('news:Source') || '';
    const pubDate = pick('pubDate');
    const description = pick('description').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

    // Clean trailing " - Publisher Name" suffix added by Google News
    let title = rawTitle;
    let publisher = sourceTag;
    if (!publisher && rawTitle.includes(' - ')) {
      const idx = rawTitle.lastIndexOf(' - ');
      if (idx > 20) {
        publisher = rawTitle.slice(idx + 3).trim();
        title = rawTitle.slice(0, idx).trim();
      }
    } else if (publisher && rawTitle.endsWith(` - ${publisher}`)) {
      title = rawTitle.slice(0, rawTitle.length - publisher.length - 3).trim();
    }

    if (GENERIC_STUB_RE.test(title) || title.length < 18) continue;

    const finalUrl = realUrl.startsWith('https://') ? realUrl : (sourceUrl.startsWith('https://') ? sourceUrl : '');
    if (!finalUrl) continue;

    const trust = classifyPublisherTrust(sourceUrl || finalUrl, publisher || title);
    items.push({
      title,
      url: finalUrl,
      publisher: publisher || hostOf(sourceUrl || finalUrl) || feedProvider,
      sourceUrl: sourceUrl || (finalUrl.startsWith('https://') ? `https://${hostOf(finalUrl)}` : ''),
      pubDate,
      description: description.slice(0, 220),
      feedProvider,
      trust,
    });
  }
  return items;
}

function relevanceScore(queryTokens, title, description) {
  if (!queryTokens.length) return 0;
  const hay = foldVi(`${title} ${description}`);
  // Expand common Vietnamese administrative abbreviations for fair matching
  const expandedHay = hay
    .replace(/\bgiay phep lai xe\b/g, 'giay phep lai xe gplx')
    .replace(/\bcan cuoc cong dan\b/g, 'can cuoc cong dan cccd')
    .replace(/\bbao hiem xa hoi\b/g, 'bao hiem xa hoi bhxh');
  let matched = 0;
  for (const tok of queryTokens) {
    if (expandedHay.includes(tok)) matched += 1;
  }
  return matched / queryTokens.length;
}

async function fetchRss(url, provider, fetchImpl) {
  const res = await fetchImpl(url, {
    headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) return [];
  const xml = await res.text();
  return parseRssItems(xml, provider);
}

export async function verifyNewsClaims(text, { env = {}, fetchImpl = fetch } = {}) {
  const isNodeTest = typeof process !== 'undefined' && Boolean(process.env?.NODE_TEST_CONTEXT);
  const explicitOn = env.ENABLE_LIVE_NEWS === 'true';
  const explicitOff = env.ENABLE_LIVE_NEWS === 'false';
  if (explicitOff || (isNodeTest && !explicitOn)) {
    return { status: 'not_run', query: '', summary: '', articles: [], official_count: 0, scam_warning_count: 0, sources_checked: [] };
  }
  if (!shouldVerifyNews(text)) {
    return { status: 'not_run', query: '', summary: '', articles: [], official_count: 0, scam_warning_count: 0, sources_checked: [] };
  }

  const query = extractNewsTopic(text);
  if (!query || query.split(/\s+/).length < 2) {
    return { status: 'not_run', query: '', summary: '', articles: [], official_count: 0, scam_warning_count: 0, sources_checked: [] };
  }

  const qEnc = encodeURIComponent(query);
  const qGov = encodeURIComponent(`${query} site:gov.vn`);
  const qScam = encodeURIComponent(`${query} ("lừa đảo" OR "giả mạo" OR "cảnh báo")`);

  const feeds = [
    { name: 'Cổng TTĐT (.gov.vn)', url: `https://news.google.com/rss/search?q=${qGov}&hl=vi&gl=VN&ceid=VN:vi` },
    { name: 'Google News VN', url: `https://news.google.com/rss/search?q=${qEnc}&hl=vi&gl=VN&ceid=VN:vi` },
    { name: 'Báo chí Cảnh báo lừa đảo', url: `https://news.google.com/rss/search?q=${qScam}&hl=vi&gl=VN&ceid=VN:vi` },
    { name: 'Bing News VN', url: `https://www.bing.com/news/search?q=${qEnc}&format=rss&setlang=vi` },
  ];

  const settled = await Promise.allSettled(feeds.map((f) => fetchRss(f.url, f.name, fetchImpl)));
  const rawArticles = [];
  const sourcesChecked = [];
  settled.forEach((outcome, idx) => {
    if (outcome.status === 'fulfilled') {
      sourcesChecked.push(feeds[idx].name);
      rawArticles.push(...outcome.value);
    }
  });

  const queryTokens = [...new Set(foldVi(query).split(/\s+/).filter((t) => t.length >= 2 && !STOPWORDS.has(t)))];

  // Deduplicate + keep only verified gov/mainstream press articles relevant to the query
  const seenTitles = new Set();
  const curated = [];
  for (const art of rawArticles) {
    if (art.trust === 'unknown') continue;
    const rel = relevanceScore(queryTokens, art.title, art.description);
    if (rel < 0.34) continue;
    const normKey = foldVi(art.title).replace(/[^a-z0-9]/g, '').slice(0, 48);
    if (seenTitles.has(normKey)) continue;
    seenTitles.add(normKey);

    const isScamWarning = SCAM_HEADLINE_RE.test(`${art.title} ${art.description}`);
    curated.push({
      title: art.title,
      url: art.url,
      publisher: art.publisher,
      trust: art.trust, // 'gov' | 'press'
      stance: isScamWarning ? 'scam_warning' : 'policy_confirmed',
      pub_date: art.pubDate || '',
      relevance: Math.round(rel * 100),
    });
  }

  // Sort: gov & high-relevance first, balanced between policy_confirmed and scam_warning
  curated.sort((a, b) => {
    const scoreOf = (x) => (x.trust === 'gov' ? 25 : 0) + x.relevance;
    return scoreOf(b) - scoreOf(a);
  });

  const officialArticles = curated.filter((a) => a.stance === 'policy_confirmed');
  const scamArticles = curated.filter((a) => a.stance === 'scam_warning');

  const topArticles = [
    ...officialArticles.slice(0, 3),
    ...scamArticles.slice(0, 2),
  ].slice(0, 5);

  let status = 'unverified';
  let summary = `Đã đối chiếu chủ đề “${query}” qua ${sourcesChecked.length} nguồn tin tức chính thống nhưng chưa tìm thấy bài báo khớp rõ ràng.`;

  if (officialArticles.length > 0 && scamArticles.length > 0) {
    status = 'official_with_scam_warning';
    summary = `Báo chí và cổng thông tin chính thống xác nhận chủ trương liên quan đến “${query}” CÓ THẬT ngoài thực tế (${officialArticles.length} bài), nhưng đồng thời cũng có ${scamArticles.length} bài cảnh báo kẻ gian lợi dụng chủ đề này để giả mạo. Hãy xác minh đúng kênh chính thức trước khi cung cấp giấy tờ hoặc chuyển tiền.`;
  } else if (officialArticles.length > 0) {
    status = 'official_confirmed';
    summary = `Tìm thấy ${officialArticles.length} bài từ cổng thông tin .gov.vn / báo chí chính thống xác nhận chủ trương hoặc hoạt động liên quan đến “${query}” CÓ THẬT ngoài thực tế. Tuy nhiên vẫn cần xác minh danh tính người nhắn nếu liên hệ qua tài khoản cá nhân lạ.`;
  } else if (scamArticles.length > 0) {
    status = 'scam_warning_confirmed';
    summary = `Báo chí chính thống có ${scamArticles.length} bài cảnh báo thủ đoạn lừa đảo/giả mạo gắn với nội dung tương tự “${query}”. Cần đặc biệt thận trọng.`;
  }

  return {
    status,
    query,
    summary,
    articles: topArticles,
    official_count: officialArticles.length,
    scam_warning_count: scamArticles.length,
    sources_checked: sourcesChecked,
  };
}

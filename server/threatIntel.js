// Offline Threat Intelligence Engine (0 API cost, < 2ms, Cloudflare Workers & Node compatible):
// 1. Levenshtein Brand Typosquatting detection for Vietnamese banks, wallets, gov & e-commerce.
// 2. Living-off-Trusted-Sites (LotS) abuse detection (Google Forms/Sites, Firebase, Cloudflare Pages/Workers, Ngrok).
import { fold } from '../src/lib/rules.js';

const PROTECTED_BRANDS = {
  vietcombank: ['vietcombank.com.vn'],
  techcombank: ['techcombank.com.vn', 'techcombank.com'],
  vietinbank: ['vietinbank.vn'],
  agribank: ['agribank.com.vn'],
  sacombank: ['sacombank.com.vn'],
  vpbank: ['vpbank.com.vn'],
  mbbank: ['mbbank.com.vn'],
  tpbank: ['tpb.vn'],
  hdbank: ['hdbank.com.vn'],
  shinhan: ['shinhan.com.vn'],
  momo: ['momo.vn'],
  zalopay: ['zalopay.vn', 'zalo.vn', 'zalo.me'],
  vnpay: ['vnpay.vn'],
  shopee: ['shopee.vn'],
  lazada: ['lazada.vn'],
  dichvucong: ['dichvucong.gov.vn', 'dichvucong.bocongan.gov.vn'],
  vneid: ['vneid.gov.vn'],
  thuedientu: ['thuedientu.gdt.gov.vn', 'gdt.gov.vn'],
  etax: ['gdt.gov.vn'],
  baohiemxahoi: ['baohiemxahoi.gov.vn'],
};

const LOTS_GOOGLE_RE = /(?:docs\.google\.com\/forms|forms\.gle|sites\.google\.com)/i;
const LOTS_CLOUD_SUFFIXES = ['pages.dev', 'workers.dev', 'web.app', 'firebaseapp.com', 'ngrok-free.app', 'trycloudflare.com'];
const SENSITIVE_CTX_RE = /(?:otp|mat khau|ma pin|cccd|tai khoan ngan hang|xac minh|hoan tien|khoa trang|khang nghi|meta business|dang nhap|vneid|etax|thue|phat nguoi)/i;

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let prev = i - 1;
    dp[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[b.length];
}

function normalizeLeet(label) {
  return label
    .toLowerCase()
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/7/g, 't');
}

function parseHost(rawUrl) {
  try {
    const u = new URL(/^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`);
    return { host: u.hostname.toLowerCase(), href: u.href };
  } catch {
    return { host: '', href: '' };
  }
}

export function checkOfflineThreatIntel(urls = [], contextText = '') {
  const hits = [];
  const seen = new Set();
  const normCtx = fold(contextText);
  let maxScore = 0;

  for (const rawUrl of urls.slice(0, 6)) {
    const { host, href } = parseHost(rawUrl);
    if (!host) continue;

    // 1. Living-off-Trusted-Sites (Google Forms/Sites collecting OTP/passwords)
    if (LOTS_GOOGLE_RE.test(href) && SENSITIVE_CTX_RE.test(normCtx)) {
      const key = `GOOGLE_LOTS:${host}`;
      if (!seen.has(key)) {
        seen.add(key);
        hits.push({
          type: 'GOOGLE_LOTS_PHISHING',
          url: href,
          points: 70,
          detail: 'Lạm dụng Google Forms / Google Sites để thu thập mật khẩu, mã OTP hoặc dữ liệu xác minh tài khoản',
        });
        maxScore = Math.max(maxScore, 70);
      }
      continue;
    }

    // 2. Free Cloud / Tunnel hosting abuse (pages.dev, workers.dev, firebaseapp.com, ngrok...)
    if (LOTS_CLOUD_SUFFIXES.some((sfx) => host.endsWith(`.${sfx}`) || host === sfx) && SENSITIVE_CTX_RE.test(normCtx)) {
      const key = `CLOUD_LOTS:${host}`;
      if (!seen.has(key)) {
        seen.add(key);
        hits.push({
          type: 'CLOUD_HOSTING_PHISHING',
          url: href,
          points: 65,
          detail: `Trang web đặt trên hạ tầng miễn phí (${host}) kết hợp ngữ cảnh yêu cầu xác minh/kháng nghị/đăng nhập nhạy cảm`,
        });
        maxScore = Math.max(maxScore, 65);
      }
    }

    // 3. Levenshtein Brand Typosquatting (e.g., v1etcombank-vn.top, m0m0-support.site)
    const isAnyOfficial = Object.values(PROTECTED_BRANDS).flat().some((d) => host === d || host.endsWith(`.${d}`));
    if (isAnyOfficial) continue;

    const labels = host.split('.').slice(0, -1).flatMap((part) => part.split('-')).filter((p) => p.length >= 4);
    for (const [brand, officialDomains] of Object.entries(PROTECTED_BRANDS)) {
      if (officialDomains.some((d) => host === d || host.endsWith(`.${d}`))) continue;
      for (const lbl of labels) {
        const clean = normalizeLeet(lbl);
        if (clean === brand && lbl !== brand) {
          const key = `TYPO:${brand}:${host}`;
          if (!seen.has(key)) {
            seen.add(key);
            hits.push({
              type: 'BRAND_TYPOSQUAT',
              url: href,
              points: 65,
              detail: `Tên miền "${host}" thay chữ bằng số (leet-speak) để giả mạo thương hiệu "${brand}"`,
            });
            maxScore = Math.max(maxScore, 65);
          }
          break;
        }
        if (brand.length >= 6 && Math.abs(clean.length - brand.length) <= 1) {
          const dist = levenshtein(clean, brand);
          if (dist === 1) {
            const key = `TYPO:${brand}:${host}`;
            if (!seen.has(key)) {
              seen.add(key);
              hits.push({
                type: 'BRAND_TYPOSQUAT',
                url: href,
                points: 60,
                detail: `Tên miền "${host}" sai khác 1 ký tự (typosquatting) so với thương hiệu chính thức "${brand}"`,
              });
              maxScore = Math.max(maxScore, 60);
            }
            break;
          }
        }
      }
    }
  }

  return { hits, score: maxScore };
}

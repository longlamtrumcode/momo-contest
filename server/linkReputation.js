// Looks links up in public reputation lists. The links themselves are never opened.
const TIMEOUT_MS = 4000;
export const MAX_URLS = 5;

export function normalizeUrls(candidates) {
  const urls = new Set();
  for (const candidate of candidates) {
    const trimmed = candidate.replace(/[.,;:!?)\]]+$/, '');
    try {
      const url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
      url.username = '';
      url.password = '';
      url.hash = '';
      urls.add(url.href);
    } catch {
      // Not a parseable link.
    }
  }
  return [...urls];
}

async function getJson(url, init) {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const reason = body?.error?.details?.find((item) => item.reason)?.reason;
    throw new Error(/^[A-Z_]{1,60}$/.test(reason) ? `HTTP ${response.status} ${reason}` : `HTTP ${response.status}`);
  }
  return response.json();
}

async function safeBrowsing(urls, key) {
  // v5 answers in protobuf unless JSON is requested.
  const query = new URLSearchParams([['alt', 'json'], ...urls.map((url) => ['urls', url])]);
  const data = await getJson(`https://safebrowsing.googleapis.com/v5/urls:search?${query}`, { headers: { 'X-Goog-Api-Key': key } });
  return (data.threats ?? []).map((threat) => ({
    url: threat.url,
    points: 80,
    detail: `Google cảnh báo link này có thể không an toàn (${(threat.threatTypes ?? []).join(', ') || 'không rõ loại'})`,
  }));
}

async function urlhaus(urls, key) {
  const results = await Promise.all(urls.map(async (url) => {
    const data = await getJson('https://urlhaus-api.abuse.ch/v1/url/', {
      method: 'POST',
      headers: { 'Auth-Key': key },
      body: new URLSearchParams({ url }),
    });
    if (data.query_status === 'no_results') return null;
    if (data.query_status !== 'ok') throw new Error(data.query_status);
    const online = data.url_status === 'online';
    return { url, points: online ? 80 : 60, detail: `URLhaus ghi nhận link phát tán mã độc${online ? '' : ' (hiện không hoạt động hoặc chưa rõ trạng thái)'}` };
  }));
  return results.filter(Boolean);
}

const sources = [
  { name: 'Google Safe Browsing', secret: 'GOOGLE_SAFE_BROWSING_KEY', lookup: safeBrowsing },
  { name: 'URLhaus', secret: 'URLHAUS_AUTH_KEY', lookup: urlhaus },
];

export async function checkLinks(allUrls, env) {
  const urls = allUrls.slice(0, MAX_URLS);
  const configured = sources.filter((source) => env[source.secret]);
  const skipped = 'Số điện thoại, số tài khoản và trang mạng xã hội không được tra cứu.';
  if (!urls.length) return { matches: [], status: 'not_run', detail: `Không có đường link nào để tra. ${skipped}` };
  if (!configured.length) return { matches: [], status: 'not_run', detail: `Máy chủ chưa cấu hình nguồn tra link. ${skipped}` };

  const checkedAt = new Date().toISOString();
  const settled = await Promise.allSettled(configured.map((source) => source.lookup(urls, env[source.secret])));
  const matches = [];
  const answered = [];
  const failed = [];
  settled.forEach((outcome, index) => {
    const { name } = configured[index];
    if (outcome.status === 'rejected') {
      // Only the status and Google's reason code are shown: they help setup and cannot leak the key or the links.
      const code = /^HTTP \d{3}( [A-Z_]+)?$/.exec(outcome.reason?.message)?.[0];
      failed.push(code ? `${name} (${code})` : name);
      return;
    }
    answered.push(name);
    matches.push(...outcome.value.map((match) => ({ ...match, source: name, checkedAt })));
  });

  const notes = [
    answered.length ? `Đã tra ${urls.length} link qua ${answered.join(', ')} lúc ${checkedAt}.` : null,
    failed.length ? `Không tra được: ${failed.join(', ')}.` : null,
    allUrls.length > urls.length ? `Chỉ tra ${MAX_URLS} link đầu tiên.` : null,
    skipped,
  ];
  const complete = !failed.length && allUrls.length === urls.length;
  const status = matches.length ? 'exact' : complete ? 'none' : 'unverified';
  return { matches, status, detail: notes.filter(Boolean).join(' ') };
}

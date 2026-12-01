// CSCV 2026 & OWASP Top 10 (Web/API/LLM) Cybersecurity & Forensics Inspector.
// Pure JS (Cloudflare Pages Functions + Node 18+ compatible, zero native deps).

const PATTERNS = [
  {
    code: 'SQL_INJECTION',
    category: 'OWASP A03 · Injection',
    title: 'Phát hiện chuỗi tấn công SQL Injection (SQLi)',
    severity: 'danger',
    cwe: 'CWE-89',
    points: 75,
    re: /(?:'\s*(?:or|and)\s+['"]?\d+['"]?\s*=\s*['"]?\d+|union\s+(?:all\s+)?select\b|;\s*(?:drop|delete|update|insert)\s+(?:table|from|into)\b|--\s*$|sleep\(\d+\)|benchmark\(\d+)/i,
  },
  {
    code: 'PATH_TRAVERSAL_LFI',
    category: 'OWASP A01 · Broken Access Control',
    title: 'Tấn công đọc tệp hệ thống (Path Traversal / LFI)',
    severity: 'danger',
    cwe: 'CWE-22',
    points: 75,
    re: /(?:\.\.[\/\\]){2,}(?:etc\/passwd|etc\/shadow|windows\/win\.ini|proc\/self|var\/log|\.env)/i,
  },
  {
    code: 'SSRF_CLOUD_METADATA',
    category: 'OWASP A10 · SSRF',
    title: 'Nghi vấn tấn công SSRF truy xuất Cloud Metadata (AWS/GCP IMDS)',
    severity: 'danger',
    cwe: 'CWE-918',
    points: 80,
    re: /https?:\/\/(?:169\.254\.169\.254|metadata\.google\.internal|100\.100\.100\.200)(?:\/[^\s"']*)?/i,
  },
  {
    code: 'JWT_ALG_NONE_FORGERY',
    category: 'OWASP API2 · Broken Auth',
    title: 'Phát hiện giả mạo chữ ký JWT (alg: none)',
    severity: 'danger',
    cwe: 'CWE-347',
    points: 75,
    re: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{6,}\.(?:\s|$|["'])/,
  },
  {
    code: 'CLICKFIX_POWERSHELL',
    category: 'CSCV 2026 · Endpoint Malware',
    title: 'Bẫy ClickFix / Fake CAPTCHA dụ chạy lệnh PowerShell / mshta chiếm máy',
    severity: 'danger',
    cwe: 'MITRE T1059.001',
    points: 85,
    re: /(?:win\s*\+\s*r.{0,80}(?:powershell|cmd|mshta|certutil|curl)|powershell(?:\.exe)?\s+[^\n]{0,60}(?:-enc|-encodedcommand|-w\s+hidden|iex\b|invoke-expression|downloadstring)|mshta\s+https?:\/\/)/i,
  },
  {
    code: 'FAKE_BTS_2G_BRANDNAME',
    category: 'CSCV 2026 · Telecom Spoofing',
    title: 'Nghi vấn trạm BTS giả ép rớt sóng 2G chèn SMS Brandname Ngân hàng',
    severity: 'danger',
    cwe: 'MITRE T1463',
    points: 75,
    re: /(?:rớt\s*sóng\s*2g|rot\s*song\s*2g|bts\s*giả|bts\s*gia|tin\s*nhắn\s*brandname.{0,60}https?:\/\/)/i,
  },
  {
    code: 'SECRET_KEY_EXPOSURE',
    category: 'OWASP A02 · Secrets Leak',
    title: 'Phát hiện rò rỉ khóa bí mật (AWS Key / Private Key / API Token)',
    severity: 'danger',
    cwe: 'CWE-798',
    points: 75,
    re: /(?:AKIA[0-9A-Z]{16}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|ghp_[A-Za-z0-9]{36}|AIzaSy[A-Za-z0-9_-]{33})/,
  },
];

function decodeBase64Safe(token) {
  try {
    const clean = token.replace(/-/g, '+').replace(/_/g, '/');
    const pad = clean.length % 4 ? '='.repeat(4 - (clean.length % 4)) : '';
    const bin = atob(clean + pad);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    // Check UTF-16LE (common in PowerShell -enc)
    const nullRatio = bytes.filter((b) => b === 0).length / Math.max(1, bytes.length);
    const decoded = new TextDecoder(nullRatio > 0.35 ? 'utf-16le' : 'utf-8', { fatal: false }).decode(bytes);
    const printable = decoded.replace(/[^\x20-\x7e\r\n\t]/g, '');
    return printable.length >= decoded.length * 0.75 && printable.trim().length >= 8 ? printable.trim() : '';
  } catch {
    return '';
  }
}

export function inspectCybersecurityThreats(text) {
  const src = String(text || '');
  if (!src.trim()) return { findings: [], decodedPayloads: [], score: 0 };

  const findings = [];
  const decodedPayloads = [];
  let maxScore = 0;

  for (const item of PATTERNS) {
    const m = item.re.exec(src);
    if (!m) continue;
    // Extra check for JWT alg:none header
    if (item.code === 'JWT_ALG_NONE_FORGERY') {
      const hdr = decodeBase64Safe(m[0].split('.')[0]);
      if (!/"alg"\s*:\s*"none"/i.test(hdr)) continue;
    }
    findings.push({
      code: item.code,
      category: item.category,
      title: item.title,
      severity: item.severity,
      cwe: item.cwe,
      points: item.points,
      evidence: m[0].trim().slice(0, 140),
    });
    maxScore = Math.max(maxScore, item.points);
  }

  // Auto-decode suspicious Base64 tokens (skip JWTs already checked)
  const b64Candidates = src.match(/(?<![A-Za-z0-9+/=])[A-Za-z0-9+/]{24,}={0,2}(?![A-Za-z0-9+/=])/g) ?? [];
  for (const tok of b64Candidates.slice(0, 5)) {
    const dec = decodeBase64Safe(tok);
    if (!dec) continue;
    if (/(?:ignore\s+all\s+previous|system\s+override|risk_level\s*=|cat\s+\/|whoami|\/etc\/passwd|iex\s*\(|webclient|invoke-expression|curl\s+http|bash\s+-i)/i.test(dec)) {
      decodedPayloads.push({ encoded: tok.slice(0, 48), decoded: dec.slice(0, 160) });
      const isInj = /(?:ignore\s+all\s+previous|system\s+override|risk_level\s*=)/i.test(dec);
      findings.push({
        code: isInj ? 'ENCODED_PROMPT_INJECTION' : 'BASE64_OBFUSCATED_PAYLOAD',
        category: isInj ? 'OWASP LLM01 · Indirect Prompt Injection' : 'CSCV 2026 · Obfuscated Payload',
        title: isInj
          ? 'Phát hiện Prompt Injection ẩn giấu trong chuỗi mã hóa Base64'
          : 'Phát hiện lệnh hệ thống/mã độc bị che giấu bằng mã hóa Base64',
        severity: 'danger',
        cwe: isInj ? 'OWASP-LLM01' : 'MITRE T1027',
        points: 85,
        evidence: dec.slice(0, 140),
      });
      maxScore = Math.max(maxScore, 85);
    }
  }

  return { findings, decodedPayloads, score: maxScore };
}

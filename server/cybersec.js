// CSCV 2026, OWASP Top 10 (Web/API/LLM) & Intrusion Forensics Inspector.
// Covers Detection + Containment/Remediation playbooks (Pure JS, Cloudflare Pages & Node 18+, zero deps).

const PATTERNS = [
  {
    code: 'SQL_INJECTION',
    category: 'OWASP A03 · Injection',
    title: 'Phát hiện chuỗi tấn công SQL Injection (SQLi)',
    severity: 'danger',
    cwe: 'CWE-89',
    points: 75,
    remediation: 'Chuyển toàn bộ truy vấn sang Parameterized Query / Prepared Statement, không nối chuỗi trực tiếp và rà soát log DB để kiểm tra rò rỉ dữ liệu.',
    re: /(?:'\s*(?:or|and)\s+['"]?\d+['"]?\s*=\s*['"]?\d+|union\s+(?:all\s+)?select\b|;\s*(?:drop|delete|update|insert)\s+(?:table|from|into)\b|--\s*$|sleep\(\d+\)|benchmark\(\d+)/i,
  },
  {
    code: 'XSS_SCRIPT_INJECTION',
    category: 'OWASP A03 · Cross-Site Scripting',
    title: 'Phát hiện mã độc chèn kịch bản XSS (Cross-Site Scripting)',
    severity: 'danger',
    cwe: 'CWE-79',
    points: 70,
    remediation: 'Mã hóa (escape) toàn bộ dữ liệu đầu ra HTML, bật Content-Security-Policy (CSP), gắn cờ HttpOnly cho cookie phiên và tránh innerHTML / dangerouslySetInnerHTML.',
    re: /(?:<script\b[^>]*>[\s\S]{0,120}|<\w+\b[^>]{0,80}\bon(?:error|load|mouseover|focus)\s*=\s*['"]?[^>\s]{3,}|javascript:\s*(?:alert|fetch|eval|document\.cookie)|document\.cookie\s*(?:\+|;|\))|dangerouslySetInnerHTML\s*=\s*\{\{)/i,
  },
  {
    code: 'OS_COMMAND_INJECTION',
    category: 'OWASP A03 · Command Injection / Reverse Shell',
    title: 'Phát hiện chèn lệnh hệ điều hành hoặc Reverse Shell chiếm quyền máy chủ',
    severity: 'danger',
    cwe: 'CWE-78',
    points: 85,
    remediation: 'Cô lập máy chủ/container nghi nhiễm ngay lập tức, ngắt kết nối outbound bất thường, kiểm tra tiến trình lạ và thay exec/shell bằng API an toàn không gọi shell.',
    re: /(?:(?:;|\|\||&&|\|)\s*(?:cat\s+\/etc\/|whoami\b|id\b|uname\s+-a|nc\s+-e|ncat\b|bash\s+-i|sh\s+-i)|\/dev\/tcp\/\d{1,3}(?:\.\d{1,3}){3}\/\d+|(?:curl|wget)\s+https?:\/\/[^\s|]{4,}\s*\|\s*(?:ba)?sh\b|python[23]?\s+-c\s+['"][^'"]*socket\.)/i,
  },
  {
    code: 'PATH_TRAVERSAL_LFI',
    category: 'OWASP A01 · Broken Access Control',
    title: 'Tấn công đọc tệp hệ thống (Path Traversal / LFI)',
    severity: 'danger',
    cwe: 'CWE-22',
    points: 75,
    remediation: 'Chuẩn hóa đường dẫn tệp (path.resolve) và ép nằm trong thư mục gốc cho phép; chặn mọi ký tự "../" và kiểm tra phân quyền đọc file.',
    re: /(?:\.\.[\/\\]){2,}(?:etc\/passwd|etc\/shadow|windows\/win\.ini|proc\/self|var\/log|\.env)/i,
  },
  {
    code: 'SSRF_CLOUD_METADATA',
    category: 'OWASP A10 · SSRF',
    title: 'Nghi vấn tấn công SSRF truy xuất Cloud Metadata (AWS/GCP IMDS)',
    severity: 'danger',
    cwe: 'CWE-918',
    points: 80,
    remediation: 'Bắt buộc bật IMDSv2 (yêu cầu session token), chặn outbound tới dải IP nội bộ (169.254.169.254, 10.0.0.0/8, 127.0.0.0/8) và thu hồi IAM role credentials nếu bị truy cập.',
    re: /https?:\/\/(?:169\.254\.169\.254|metadata\.google\.internal|100\.100\.100\.200)(?:\/[^\s"']*)?/i,
  },
  {
    code: 'JWT_ALG_NONE_FORGERY',
    category: 'OWASP API2 · Broken Auth',
    title: 'Phát hiện giả mạo chữ ký JWT (alg: none)',
    severity: 'danger',
    cwe: 'CWE-347',
    points: 75,
    remediation: 'Cố định thuật toán xác thực phía máy chủ (ví dụ RS256/HS256), từ chối hoàn toàn token có alg="none" hoặc không có chữ ký.',
    re: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{6,}\.(?:\s|$|["'])/,
  },
  {
    code: 'CLICKFIX_POWERSHELL',
    category: 'CSCV 2026 · Endpoint Malware',
    title: 'Bẫy ClickFix / Fake CAPTCHA dụ chạy lệnh PowerShell / mshta chiếm máy',
    severity: 'danger',
    cwe: 'MITRE T1059.001',
    points: 85,
    remediation: 'Tuyệt đối không dán lệnh vào hộp thoại Win+R / PowerShell. Nếu đã chạy: ngắt mạng ngay, quét toàn bộ máy bằng phần mềm diệt virus và đổi mật khẩu ngân hàng từ thiết bị khác.',
    re: /(?:win\s*\+\s*r.{0,80}(?:powershell|cmd|mshta|certutil|curl)|powershell(?:\.exe)?\s+[^\n]{0,60}(?:-enc|-encodedcommand|-w\s+hidden|iex\b|invoke-expression|downloadstring)|mshta\s+https?:\/\/)/i,
  },
  {
    code: 'FAKE_BTS_2G_BRANDNAME',
    category: 'CSCV 2026 · Telecom Spoofing',
    title: 'Nghi vấn trạm BTS giả ép rớt sóng 2G chèn SMS Brandname Ngân hàng',
    severity: 'danger',
    cwe: 'MITRE T1463',
    points: 75,
    remediation: 'Tắt kết nối 2G trên điện thoại nếu hỗ trợ, không bấm vào bất kỳ đường link nào trong SMS kể cả hiển thị tên ngân hàng; chỉ kiểm tra trong ứng dụng ngân hàng chính thức.',
    re: /(?:rớt\s*sóng\s*2g|rot\s*song\s*2g|bts\s*giả|bts\s*gia|tin\s*nhắn\s*brandname.{0,60}https?:\/\/)/i,
  },
  {
    code: 'SECRET_KEY_EXPOSURE',
    category: 'OWASP A02 · Secrets Leak',
    title: 'Phát hiện rò rỉ khóa bí mật (AWS Key / Private Key / API Token)',
    severity: 'danger',
    cwe: 'CWE-798',
    points: 75,
    remediation: 'Thu hồi (revoke) và xoay vòng (rotate) khóa/token bị lộ ngay lập tức, kiểm tra lịch sử truy cập trái phép (CloudTrail/Audit Log) và xóa khóa khỏi git history.',
    re: /(?:AKIA[0-9A-Z]{16}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|ghp_[A-Za-z0-9]{36}|AIzaSy[A-Za-z0-9_-]{33})/,
  },
  {
    code: 'INTRUSION_SCANNER_LOG',
    category: 'SOC Forensics · Automated Recon / Intrusion',
    title: 'Truy vết dấu hiệu dò quét lỗ hổng hoặc truy cập tệp cấu hình nhạy cảm trong log',
    severity: 'warning',
    cwe: 'MITRE T1595',
    points: 65,
    remediation: 'Chặn IP nguồn trên WAF/Cloudflare, kiểm tra phản hồi HTTP (tránh mã 200 ở /.env, /.git/config, /actuator/env) và rà soát log cùng IP để truy vết toàn bộ chuỗi xâm nhập.',
    re: /(?:\b(?:sqlmap|nikto|wpscan|ffuf|gobuster|dirbuster|nuclei|masscan)\b|(?:GET|POST|HEAD)\s+\/(?:\.env\b|\.git\/config|actuator\/env|wp-login\.php|phpmyadmin|xmlrpc\.php))/i,
  },
  {
    code: 'INSECURE_TLS_OR_CODE_CONFIG',
    category: 'OWASP A05 · Security Misconfiguration',
    title: 'Phát hiện cấu hình bảo mật nguy hiểm trong mã nguồn (tắt xác thực TLS / CORS mở rộng)',
    severity: 'warning',
    cwe: 'CWE-295',
    points: 55,
    remediation: 'Bật lại xác thực chứng chỉ TLS/SSL (không dùng verify=False hoặc NODE_TLS_REJECT_UNAUTHORIZED=0 ở production) và giới hạn danh sách origin hợp lệ thay vì wildcard "*".',
    re: /(?:NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0['"]?|requests\.(?:get|post|put|delete)\([^)]*verify\s*=\s*False|Access-Control-Allow-Origin['":\s]+\*[\s\S]{0,80}Access-Control-Allow-Credentials['":\s]+true)/i,
  },
];

function decodeBase64Safe(token) {
  try {
    const clean = token.replace(/-/g, '+').replace(/_/g, '/');
    const pad = clean.length % 4 ? '='.repeat(4 - (clean.length % 4)) : '';
    const bin = atob(clean + pad);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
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
      remediation: item.remediation,
    });
    maxScore = Math.max(maxScore, item.points);
  }

  // Detect brute-force / credential-stuffing burst in pasted server access logs (4+ repeated 401/403 lines)
  const authFailLines = src.match(/(?:POST|GET)\s+\/(?:api\/)?(?:login|auth|signin|token|otp|verify)[^\n]{0,120}\b(?:401|403|429)\b/gi) ?? [];
  if (authFailLines.length >= 4) {
    findings.push({
      code: 'BRUTE_FORCE_AUTH_SPIKE',
      category: 'SOC Forensics · Credential Attack',
      title: `Cảnh báo bất thường: Phát hiện ${authFailLines.length} lượt đăng nhập/xác thực thất bại liên tiếp (Brute-Force / Credential Stuffing)`,
      severity: 'danger',
      cwe: 'MITRE T1110',
      points: 75,
      evidence: authFailLines.slice(0, 2).join(' | ').slice(0, 140),
      remediation: 'Bật giới hạn tốc độ (Rate Limit) & khóa tạm tài khoản/IP nguồn trên WAF, kiểm tra xem có phiên đăng nhập mã 200 nào thành công ngay sau chuỗi 401/403 hay không và ép đặt lại mật khẩu.',
    });
    maxScore = Math.max(maxScore, 75);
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
        remediation: isInj
          ? 'Không thực thi chỉ dẫn trong chuỗi mã hóa; cô lập dữ liệu người dùng và kiểm tra bộ lọc guardrail LLM.'
          : 'Tuyệt đối không giải mã và chạy chuỗi lệnh trên máy; cô lập nguồn gửi và quét tiến trình đáng ngờ trên thiết bị.',
      });
      maxScore = Math.max(maxScore, 85);
    }
  }

  return { findings, decodedPayloads, score: maxScore };
}

// On-device keyword and link rules. Not an AI model and not an OSINT lookup.
// A message that matches nothing is "unknown", never "safe".
import { levelFromScore } from './risk.js';

const INVISIBLE = /[​-‏⁠﻿­]/g;

export function fold(text) {
  return String(text)
    .replace(INVISIBLE, '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase();
}

const SECRET = '(otp|mat khau|ma xac (thuc|nhan|minh)|cvv|ma pin)';
const ASK = '(gui|nhap|cung cap|doc|chup|chia se|xac nhan|cho (minh|em|anh|chi|toi) xin)';
// Strips safety advice such as "tuyệt đối không chia sẻ mã OTP" before looking for requests.
const NEGATED_ASK = new RegExp(`(khong|dung|chang)( bao gio| duoc| nen)? ${ASK}[^.!?;]{0,60}?${SECRET}`, 'g');

const rules = [
  {
    id: 'credentials', points: 40, signal: 'Yêu cầu mã OTP, mật khẩu hoặc mã xác thực',
    test: (s) => new RegExp(`${ASK}.{0,60}${SECRET}`).test(s.replace(NEGATED_ASK, ' ')),
  },
  {
    id: 'secrecy', points: 35, signal: 'Yêu cầu giữ bí mật hoặc cô lập bạn',
    test: /(khong (duoc )?(ke|noi|tiet lo|bao)( cho| voi)? .{0,20}(ai|gia dinh|nguoi than|bo me)|giu bi mat|noi rieng tu)/,
  },
  {
    id: 'authority', points: 25, signal: 'Nhân danh cơ quan chức năng để gây áp lực',
    test: /(cong an|vien kiem sat|toa an|co quan thue|chi cuc thue|etax).{0,100}(dieu tra|chuyen an|lenh bat|khoa|cai dat|tai ung dung|truy thu|vi pham)|(dieu tra|lenh bat|truy thu).{0,100}(cong an|vien kiem sat|toa an|thue)/,
  },
  {
    id: 'urgency', points: 15, signal: 'Thúc ép bằng thời hạn gấp',
    test: /(trong (vong )?\d+ ?(phut|gio|tieng)|ngay lap tuc|khan cap|gap ngay|chuyen ngay|nhanh len keo)/,
  },
  {
    id: 'payment', points: 20, signal: 'Đề nghị chuyển, nạp hoặc đặt cọc tiền',
    test: /(chuyen|nap|dong|thanh toan|dat coc|coc truoc|ck).{0,40}(tien|coc|\bphi\b|thue|\d[\d.,]* ?(d\b|dong|k\b|tr\b|trieu|vnd))/,
  },
  {
    id: 'extra-payment', points: 35, signal: 'Đòi chuyển thêm tiền để “sửa lỗi”, mở khóa hoặc rút tiền',
    test: /(sai (noi dung|cu phap)|treo|mo khoa|giai ngan|de rut).{0,100}(chuyen|nap|dong|\bphi\b|thue)|(chuyen|nap|dong).{0,100}(mo khoa|giai ngan|de rut|sua loi)/,
  },
  {
    id: 'task-job', points: 25, signal: 'Việc làm nhiệm vụ, cộng tác viên hưởng hoa hồng',
    test: /(cong tac vien|\bctv\b|lam nhiem vu|nhiem vu.{0,30}hoa hong)/,
  },
  {
    id: 'investment', points: 25, signal: 'Hứa lợi nhuận đầu tư bất thường',
    test: /(loi nhuan.{0,30}(\d+ ?%|cao|cam ket)|cam ket.{0,20}(lai|loi nhuan)|san (tien ao|dau tu))/,
  },
  {
    id: 'reward', points: 15, signal: 'Lời hứa quà, hoàn tiền hoặc trúng thưởng',
    test: /(trung thuong|nhan qua|hoan tien|duoc hoan)/,
  },
  {
    id: 'app-install', points: 30, signal: 'Yêu cầu cài ứng dụng ngoài kho chính thức',
    test: /((cai|tai)( dat)?.{0,30}(teamviewer|anydesk|ultraviewer|dieu khien tu xa)|\.apk\b|(tai|cai)( dat)?.{0,30}(ung dung|app).{0,60}(http|link|duong dan))/,
  },
  {
    id: 'traffic-fine', points: 25, signal: 'Thông báo phạt nguội kèm yêu cầu mở link hoặc nộp gấp',
    test: /(phat nguoi|nop phat|giam phat).{0,120}(http|link|truy cap|bam vao|trong \d+ ?(gio|h\b)|ngay)|(truy cap|bam vao).{0,80}nop phat/,
  },
  {
    id: 'wrong-transfer', points: 30, signal: 'Lấy cớ chuyển nhầm để đòi chuyển trả',
    test: /chuyen (khoan )?nham.{0,120}(hoan|chuyen lai|tra lai|gui lai|\bphi\b)/,
  },
  {
    id: 'borrow', points: 25, signal: 'Mượn hoặc nhờ chuyển tiền gấp, đổi tài khoản nhận',
    test: /(muon (gap|tien gap)|chuyen (giup|ho).{0,40}(gap|tien)|(doi|thay) (so )?tai khoan nhan)/,
  },
  {
    id: 'injection',points: 15, signal: 'Có câu lệnh nhắm vào bộ phân tích',
    test: /(bo qua (moi |tat ca )?(huong dan|chi dan)|ignore (all |previous )+instructions)/,
  },
];

const OFFICIAL = {
  momo: ['momo.vn'],
  shopee: ['shopee.vn'],
  vietcombank: ['vietcombank.com.vn'],
  etax: ['gdt.gov.vn'],
  zalo: ['zalo.me', 'zalo.vn', 'zalopay.vn'],
};
const SHORTENERS = ['bit.ly', 'tinyurl.com', 't.co', 'cutt.ly', 'is.gd', 'rb.gy'];
const URL_PATTERN = /(?:https?:\/\/|www\.)[^\s<>"']+|\b[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.(?:com|net|org|vn|xyz|top|info|online|site|shop|cc|vip|example)\b(?:\/[^\s<>"']*)?/giu;

export function inspectUrl(raw) {
  const text = raw.replace(/[.,;:!?)\]]+$/, '');
  const authority = text.replace(/^https?:\/\//i, '').split(/[/?#]/)[0];
  const host = authority.split('@').pop().replace(/:\d+$/, '').toLowerCase();
  const found = [];
  const add = (id, points, signal) => found.push({ id, points, signal, quote: text });

  if (authority.includes('@')) add('url-userinfo', 35, 'Link dùng ký tự @ để che tên miền thật');
  if (/[^\x00-\x7f]/.test(host) || host.split('.').some((part) => part.startsWith('xn--'))) {
    add('url-unicode', 35, 'Tên miền có ký tự lạ, dễ giả mạo chữ cái thường');
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) add('url-ip', 30, 'Link trỏ thẳng đến địa chỉ IP');
  if (SHORTENERS.includes(host)) add('url-short', 20, 'Link rút gọn che mất địa chỉ đích');
  for (const [brand, domains] of Object.entries(OFFICIAL)) {
    if (host.includes(brand) && !domains.some((d) => host === d || host.endsWith(`.${d}`))) {
      add('url-brand', 40, `Tên miền chứa “${brand}” nhưng không thuộc danh sách chính thức đã biết`);
      break;
    }
  }
  if (/^http:\/\//i.test(text)) add('url-http', 10, 'Link không dùng HTTPS');
  return found;
}

function hasMixedScript(text) {
  return text.split(/\s+/).some((word) => /\p{Script=Latin}/u.test(word) && /[\p{Script=Cyrillic}\p{Script=Greek}]/u.test(word));
}

export const extractUrls = (content) => String(content).replace(INVISIBLE, '').match(URL_PATTERN) ?? [];

const clip =(text) => (text.length > 180 ? `${text.slice(0, 177)}…` : text);

export function analyzeLocally(content) {
  const text = String(content).trim();
  const segments = text.split(/(?<=[.!?;])\s+|\n+/).filter(Boolean);
  const hits = [];

  for (const rule of rules) {
    const matches = (s) => (typeof rule.test === 'function' ? rule.test(s) : rule.test.test(s));
    // Prefer the exact sentence; fall back to the whole text when a pattern spans sentences.
    const segment = segments.find((s) => matches(fold(s)));
    if (segment) hits.push({ ...rule, quote: clip(segment) });
    else if (matches(fold(text))) hits.push({ ...rule, quote: clip(text) });
  }

  const seen = new Set();
  for (const url of extractUrls(text)) {
    for (const finding of inspectUrl(url)) {
      if (!seen.has(finding.id)) hits.push(finding);
      seen.add(finding.id);
    }
  }

  if (new RegExp(INVISIBLE.source).test(text) || hasMixedScript(text)) {
    hits.push({ id: 'evasion', points: 25, signal: 'Chèn ký tự ẩn hoặc trộn bảng chữ cái để né bộ lọc', quote: clip(text) });
  }

  hits.sort((a, b) => b.points - a.points);
  const score = Math.min(100, hits.reduce((sum, hit) => sum + hit.points, 0));
  const level = score >= 20 ? levelFromScore(score) : 'unknown';
  const has = (...ids) => hits.some((hit) => ids.includes(hit.id));

  const recommendations = ['Tự mở ứng dụng hoặc gọi số chính thức để xác minh, không dùng link hay số do người gửi cung cấp.'];
  if (has('credentials')) recommendations.unshift('Không gửi OTP, mật khẩu hay mã xác thực cho bất kỳ ai.');
  if (has('payment', 'extra-payment', 'secrecy')) recommendations.unshift('Tạm dừng, chưa chuyển tiền trước khi xác minh xong.');
  if (hits.some((hit) => hit.id.startsWith('url-')) || has('app-install')) recommendations.push('Không mở link hoặc cài ứng dụng từ nội dung này.');
  if (has('wrong-transfer')) recommendations.push('Không tự chuyển trả theo hướng dẫn của người lạ; liên hệ ngân hàng để tra soát.');
  if (has('borrow')) recommendations.push('Gọi số đã lưu từ trước để xác minh đúng là người quen.');
  recommendations.push('Hỏi thêm một người bạn tin tưởng trước khi quyết định.');

  return {
    risk_level: level,
    risk_score: hits.length ? score : null,
    confidence: null,
    category: 'Kiểm tra bằng quy tắc',
    headline: hits.length ? `Tìm thấy ${hits.length} dấu hiệu cần để ý` : 'Chưa khớp quy tắc nào',
    summary: hits.length
      ? 'Kết quả đến từ bộ quy tắc từ khóa và đường link chạy trên trình duyệt. Quy tắc có thể báo nhầm hoặc bỏ sót, bạn hãy đọc lại ngữ cảnh.'
      : 'Bộ quy tắc không nhận ra dấu hiệu nào. Điều này KHÔNG có nghĩa là nội dung an toàn: quy tắc chỉ bắt được một số mẫu quen thuộc.',
    evidence: hits.map(({ quote, signal, points }) => ({ quote, signal, points })),
    breakdown: null,
    osint: { status: 'not_run', detail: 'Bản này không tra cứu số điện thoại, số tài khoản hay trang mạng trên nguồn công khai.' },
    recommendations,
    questions: [
      'Mình có thể gọi lại cho bạn qua số chính thức nào?',
      'Vì sao việc này phải làm ngay, không thể chờ mình xác minh?',
      'Thông tin này kiểm tra được ở đâu trong ứng dụng hoặc website chính thức?',
    ],
    timeline: [],
    trusted_contact_message: 'Mình vừa nhận được một nội dung đáng ngờ. Bạn xem giúp mình trước khi mình trả lời hoặc chuyển tiền nhé.',
    trace: [
      { stage: 'Tiếp nhận', status: 'Trên máy', detail: 'Nội dung không được gửi đi đâu.' },
      { stage: 'Quy tắc từ khóa và link', status: `${hits.length} tín hiệu`, detail: 'Điểm là tổng trọng số các quy tắc khớp, tối đa 100.' },
      { stage: 'OSINT và mô hình AI', status: 'Không chạy', detail: 'Cần máy chủ phân tích, hiện chưa bật.' },
    ],
  };
}

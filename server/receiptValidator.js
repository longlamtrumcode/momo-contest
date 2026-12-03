// Deterministic Receipt Forensics Validator (0 API cost, < 1ms):
// Detects impossible timestamps (e.g. 25:61), FakeBill tool markers, and contradictory transfer statuses.
import { fold } from '../src/lib/rules.js';

const TIME_RE = /\b(\d{1,2}):(\d{2})(?::(\d{2}))?\b/g;

export function validateReceiptEvidence(text = '') {
  const src = String(text || '');
  const norm = fold(src);
  if (!norm) return { findings: [], score: 0 };

  const findings = [];
  let score = 0;

  // 1. Impossible real-world timestamp in receipt text (hh > 23 or mm > 59 or ss > 59)
  for (const m of src.matchAll(TIME_RE)) {
    const hh = Number(m[1]);
    const mm = Number(m[2]);
    const ss = Number(m[3] ?? 0);
    if (hh > 23 || mm > 59 || ss > 59) {
      findings.push({
        quote: m[0],
        signal: `Thời gian giao dịch "${m[0]}" vô lý về mặt đồng hồ thực — dấu hiệu biên lai đã bị chỉnh sửa`,
        points: 55,
      });
      score = Math.max(score, 55);
      break;
    }
  }

  // 2. FakeBill generator traces
  const fbMatch = /(?:fakebill|tao\s*bill|bill\s*gia|web\s*tao\s*bill|demo\s*bill)/i.exec(norm);
  if (fbMatch) {
    findings.push({
      quote: fbMatch[0],
      signal: 'Phát hiện dấu vết công cụ tạo biên lai chuyển khoản giả (FakeBill)',
      points: 75,
    });
    score = Math.max(score, 75);
  }

  // 3. Contradictory transfer status ("Chuyển khoản thành công" + "Đang chờ xử lý / tiền đang treo / đóng băng")
  if (
    /(?:chuyen khoan thanh cong|giao dich thanh cong)/.test(norm)
    && /(?:dang cho xu ly|tien dang treo|bi treo|dong bang|cho kich hoat|phi mo khoa)/.test(norm)
  ) {
    findings.push({
      quote: 'Trạng thái biên lai mâu thuẫn',
      signal: 'Tiêu đề ghi "Chuyển khoản thành công" nhưng nội dung báo "đang chờ xử lý / tiền treo / cần mở khóa" — chiêu trò biên lai giả kinh điển',
      points: 50,
    });
    score = Math.max(score, 50);
  }

  return { findings, score };
}

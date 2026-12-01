import { levels } from './risk.js';

export function buildReport({ result, content, simulated }) {
  const src = result.analyzed_text || content || '';
  const iocs = result.iocs ?? [];
  const stks = iocs.filter((i) => i.kind === 'STK_NGAN_HANG').map((i) => i.value);
  const phones = iocs.filter((i) => i.kind === 'SO_DIEN_THOAI').map((i) => i.value);
  const fbIds = iocs.filter((i) => i.kind === 'FACEBOOK_UID' || i.kind === 'FACEBOOK_PAGE').map((i) => i.value);
  const emails = iocs.filter((i) => i.kind === 'EMAIL').map((i) => i.value);
  const txCodes = [...new Set(src.match(/\b(?:FT\d{10,20}|VPB\d{10,20})\b/g) ?? [])];
  const amounts = [...new Set(src.match(/\b\d{1,3}(?:[.,]\d{3})+(?:\s*(?:đ|vnd|vnđ))?\b/gi) ?? [])].slice(0, 2);
  const liveHits = result.live_osint_hits ?? [];

  const extractedIdBlock = [
    stks.length ? `  - Số tài khoản nhận tiền (STK): ${stks.join(', ')}` : '  - Số tài khoản nhận tiền (STK): [Điền nếu có]',
    phones.length ? `  - Số điện thoại liên quan: ${phones.join(', ')}` : null,
    fbIds.length ? `  - Tài khoản / Trang Facebook: ${fbIds.join(', ')}` : null,
    emails.length ? `  - Email liên quan: ${emails.join(', ')}` : null,
    txCodes.length ? `  - Mã giao dịch (FT/Trace): ${txCodes.join(', ')}` : null,
    amounts.length ? `  - Số tiền ghi nhận: ${amounts.join(', ')}` : null,
  ].filter(Boolean);

  const lines = [
    simulated ? '*** KỊCH BẢN MÔ PHỎNG – KHÔNG DÙNG ĐỂ NỘP ***\n' : null,
    'BẢN NHÁP ĐƠN TRÌNH BÁO & ĐỀ NGHỊ TRA SOÁT NGHI VẤN LỪA ĐẢO',
    'Kính gửi: [Ngân hàng / Ví điện tử / Công an xã, phường nơi tiếp nhận]',
    '',
    '1. THÔNG TIN NGƯỜI TRÌNH BÁO:',
    '  - Họ và tên: [Điền]',
    '  - Số điện thoại liên hệ: [Điền]',
    `  - Thời điểm lập đơn: ${new Date().toLocaleString('vi-VN')}`,
    '',
    '2. ĐỊNH DANH ĐỐI TƯỢNG NGHI VẤN (TRÍCH XUẤT TỰ ĐỘNG):',
    ...extractedIdBlock,
    '',
    '3. NỘI DUNG / BẰNG CHỨNG NHẬN ĐƯỢC:',
    src.trim().slice(0, 1200) || '[Dán nội dung]',
    '',
    `4. DẤU HIỆU GHI NHẬN (Mức tham khảo: ${levels[result.risk_level].short}${result.risk_score !== null ? ` · ${result.risk_score}/100` : ''}):`,
    result.summary ? `- Nhận định: ${result.summary}` : null,
    ...(result.evidence.length ? result.evidence.map((item) => `- ${item.signal || item.quote}`) : ['- [Mô tả]']),
    ...(liveHits.length ? ['', '5. ĐỐI CHIẾU TÌNH BÁO TRỰC TUYẾN:', ...liveHits.map((h) => `- [${h.source}] ${h.url || h.indicator}: ${h.snippet}`)] : []),
    '',
    'Đề nghị: kiểm tra, ghi nhận cảnh báo gian lận, hỗ trợ tra soát giao dịch (nếu kịp thời) và hướng dẫn bước tiếp theo.',
    'Tài liệu kèm theo: [Ảnh chụp hội thoại, biên lai chuyển khoản]',
    '',
    'Lưu ý: bản nháp do công cụ thử nghiệm ShieldMate tạo tự động, chưa phải kết luận xác minh. Hãy đọc và sửa trước khi gửi.',
  ];
  return lines.filter((line) => line !== null).join('\n');
}

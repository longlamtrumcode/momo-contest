import { levels } from './risk.js';

export function buildReport({ result, content, simulated }) {
  const lines = [
    simulated ? '*** KỊCH BẢN MÔ PHỎNG – KHÔNG DÙNG ĐỂ NỘP ***\n' : null,
    'BẢN NHÁP TRÌNH BÁO NGHI VẤN LỪA ĐẢO',
    'Kính gửi: [Ngân hàng / ví điện tử / cơ quan công an nơi tiếp nhận]',
    '',
    'Người trình báo: [Họ tên]',
    'Số điện thoại liên hệ: [Điền]',
    'Thời điểm sự việc: [Ngày, giờ]',
    'Tài khoản / số điện thoại / link của bên nghi vấn: [Điền]',
    'Số tiền đã chuyển (nếu có) và mã giao dịch: [Điền]',
    '',
    'Nội dung nhận được:',
    content.trim() || '[Dán nội dung]',
    '',
    `Dấu hiệu ghi nhận (mức tham khảo: ${levels[result.risk_level].short}):`,
    ...(result.evidence.length ? result.evidence.map((item) => `- ${item.signal || item.quote}`) : ['- [Mô tả]']),
    '',
    'Đề nghị: kiểm tra, hỗ trợ ngăn chặn giao dịch và hướng dẫn bước tiếp theo.',
    'Tài liệu kèm theo: [Ảnh chụp hội thoại, biên lai]',
    '',
    'Lưu ý: bản nháp do công cụ thử nghiệm ShieldMate tạo, chưa phải kết luận xác minh. Hãy đọc và sửa trước khi gửi.',
  ];
  return lines.filter((line) => line !== null).join('\n');
}

// Offline Human-Centered Attack Kill-Chain Timeline & Tailored Counter-Question Synthesizer.
// Runs at 0 API cost when AI is off; automatically superseded by bespoke AI output when AI_ENABLED=true.

const TIMELINES = {
  police: [
    { stage: 'Bước 1 · Đánh đòn tâm lý sợ hãi', detail: 'Giả danh Công an / Viện kiểm sát / Thuế vu khống liên quan chuyên án hoặc nợ thuế kèm văn bản cắt ghép.', state: 'seen' },
    { stage: 'Bước 2 · Cô lập tuyệt đối ("Bắt cóc online")', detail: 'Ép giữ bí mật, cấm kể với gia đình, bắt giữ máy liên tục để triệt tiêu khả năng kiểm chứng.', state: 'seen' },
    { stage: 'Bước 3 · Chiếm đoạt tiền "tạm giữ xác minh"', detail: 'Thúc ép chuyển toàn bộ tiền tiết kiệm hoặc vay mượn sang "tài khoản tạm giữ" rồi chiếm đoạt tức thì.', state: 'next' },
  ],
  booking: [
    { stage: 'Bước 1 · Tạo vỏ bọc cơ sở dịch vụ uy tín', detail: 'Dùng trang mạng xã hội mạo danh khách sạn/homestay, báo giá ưu đãi và gửi thông tin nhận cọc cá nhân.', state: 'seen' },
    { stage: 'Bước 2 · Viện cớ sai cú pháp / đẩy sang Kế toán cá nhân', detail: 'Báo chuyển sai nội dung đặt phòng hoặc hướng dẫn liên hệ riêng Facebook/Zalo cá nhân tự xưng "Kế toán trưởng" để hoàn tiền.', state: 'seen' },
    { stage: 'Bước 3 · Dụ chuyển tiền lần 2 & Chặn liên lạc', detail: 'Dẫn dụ chuyển lại tiền cọc hoặc chiếm OTP ngân hàng rồi khóa tin nhắn xóa dấu vết.', state: 'next' },
  ],
  task: [
    { stage: 'Bước 1 · Mồi nhử hoa hồng dễ dàng', detail: 'Tuyển CTV chốt đơn / tương tác, trả thưởng nhỏ vài lượt đầu để tạo cảm giác kiếm tiền thật.', state: 'seen' },
    { stage: 'Bước 2 · Đẩy vào gói nhiệm vụ giá trị lớn', detail: 'Đưa vào nhóm chat có nhiều tài khoản chim mồi khoe rút tiền, dụ nạp số tiền lớn hơn.', state: 'seen' },
    { stage: 'Bước 3 · Bẫy "Lỗi cú pháp / Nhiệm vụ kép"', detail: 'Khóa lệnh rút và ép nạp thêm nhiều lần nữa mới mở khóa — càng nạp thêm càng mất trắng.', state: 'next' },
  ],
  romance: [
    { stage: 'Bước 1 · Nuôi dưỡng lòng tin tình cảm', detail: 'Tạo hình tượng thành đạt nhắn tin quan tâm dài ngày để chiếm trọn sự tin tưởng.', state: 'seen' },
    { stage: 'Bước 2 · Rủ nạp vốn vào sàn đầu tư ảo', detail: 'Dẫn dụ nạp tiền/USDT vào sàn ngoại hối hoặc tiền số giả mạo, cho rút thử khoản lãi nhỏ ban đầu.', state: 'seen' },
    { stage: 'Bước 3 · Khóa rút tiền & Đòi đóng thuế cá nhân', detail: 'Khi số dư ảo tăng cao, sàn khóa rút và đòi nộp thêm 15–20% "thuế TNCN / phí xác minh" vào STK cá nhân.', state: 'next' },
  ],
  impersonation: [
    { stage: 'Bước 1 · Hack tài khoản hoặc gọi Video Deepfake ngắn', detail: 'Chiếm quyền mạng xã hội người quen hoặc gọi video mờ/giật vài giây rồi tắt máy viện cớ sóng yếu.', state: 'seen' },
    { stage: 'Bước 2 · Dựng kịch bản cấp cứu / chuyển hộ khẩn cấp', detail: 'Nhờ chuyển gấp tiền viện phí hoặc đặt cọc vào một số tài khoản mang tên người lạ.', state: 'seen' },
    { stage: 'Bước 3 · Rút tiền tức thì & Chặn số', detail: 'Ngay khi nhận được tiền, đối tượng cắt liên lạc hoặc tiếp tục nhắn mượn người khác trong danh bạ.', state: 'next' },
  ],
  receipt: [
    { stage: 'Bước 1 · Gửi ảnh biên lai giả / báo tiền đang treo', detail: 'Đưa ảnh chụp màn hình "chuyển khoản thành công" cắt ghép hoặc viện cớ mạng chậm/lệnh hoàn đang treo.', state: 'seen' },
    { stage: 'Bước 2 · Thúc giao hàng trước hoặc đóng phí mở khóa', detail: 'Tạo áp lực buộc bạn giao hàng, chuyển hoàn sang STK khác hoặc nộp phí kích hoạt giải ngân.', state: 'next' },
  ],
  cyber: [
    { stage: 'Bước 1 · Gửi đường link / lệnh độc hại hoặc khai thác lỗ hổng', detail: 'Chèn payload SQLi/LFI/SSRF, bẫy dán lệnh PowerShell (ClickFix) hoặc dụ cài tệp .apk chiếm quyền điều khiển.', state: 'seen' },
    { stage: 'Bước 2 · Đánh cắp phiên đăng nhập, OTP hoặc khóa bí mật', detail: 'Lấy cắp cookie trình duyệt, đọc trộm mã OTP ngân hàng hoặc chiếm quyền quản trị hệ thống.', state: 'next' },
  ],
  general: [
    { stage: 'Bước 1 · Tạo kịch bản hợp lý hoặc món hời bất thường', detail: 'Đánh trúng nhu cầu thực tế (hoàn tiền, giao hàng, ưu đãi, hỗ trợ sự cố) để làm giảm cảnh giác.', state: 'seen' },
    { stage: 'Bước 2 · Dẫn dụ chuyển tiền ngoài luồng hoặc bấm link lạ', detail: 'Đưa lý do gấp gáp/kỹ thuật để tách bạn khỏi kênh giao dịch chính thức có bảo vệ.', state: 'seen' },
    { stage: 'Bước 3 · Chiếm đoạt tài sản & Cắt đứt liên lạc', detail: 'Ngay khi nhận được tiền hoặc OTP, đối tượng tiếp tục vẽ thêm phí phát sinh rồi chặn liên lạc.', state: 'next' },
  ],
};

const QUESTIONS = {
  police: [
    'Đề nghị gửi Giấy mời/Giấy triệu tập bản giấy có dấu đỏ về Công an phường nơi tôi cư trú để làm việc trực tiếp.',
    'Tôi sẽ cúp máy và tự gọi trực ban Công an phường hoặc 113 để xác minh tên và đơn vị của anh/chị.',
  ],
  booking: [
    'Anh/chị bật Video Call quay trực tiếp sảnh lễ tân và biển tên cơ sở ngay bây giờ giúp mình nhé?',
    'Cho mình xin số điện thoại cố định trên Google Maps chính thức của cơ sở để mình tự gọi kiểm tra mã đặt phòng.',
    'Vì sao hoàn tiền lại phải nhắn riêng cho tài khoản Facebook cá nhân thay vì hoàn trực tiếp từ tài khoản đã nhận?',
  ],
  impersonation: [
    'Bật camera quay nghiêng mặt 90 độ và vẫy tay trước mũi trong 5 giây giúp mình (kiểm tra Deepfake).',
    'Đợi 1 phút mình gọi lại vào số SIM di động thông thường đã lưu trong danh bạ để xác nhận nhé.',
  ],
  receipt: [
    'Mình chỉ giao hàng / xác nhận hoàn tất khi tự mở app Ngân hàng của mình và thấy số dư khả dụng thực tế đã tăng.',
    'Vì sao chuyển khoản thành công lại cần mình đóng thêm phí mở khóa hoặc chuyển hoàn sang tài khoản khác?',
  ],
};

export function synthesizeOfflineCase({ ruleIds = [], cyberCount = 0, receiptCount = 0, entityCount = 0, riskScore = 0 }) {
  if (riskScore < 20) return { timeline: [], questions: [] };
  const has = (...ids) => ids.some((id) => ruleIds.includes(id));

  if (cyberCount > 0 || has('app-install', 'vneid-etax-2026')) {
    return { timeline: TIMELINES.cyber, questions: [] };
  }
  if (has('authority', 'secrecy', 'traffic-fine')) {
    return { timeline: TIMELINES.police, questions: QUESTIONS.police };
  }
  if (has('booking-accountant') || entityCount > 0) {
    return { timeline: TIMELINES.booking, questions: QUESTIONS.booking };
  }
  if (has('task-job', 'extra-payment')) {
    return { timeline: TIMELINES.task, questions: [] };
  }
  if (has('romance-crypto', 'investment')) {
    return { timeline: TIMELINES.romance, questions: [] };
  }
  if (has('deepfake-call', 'borrow', 'emergency', 'new-number')) {
    return { timeline: TIMELINES.impersonation, questions: QUESTIONS.impersonation };
  }
  if (receiptCount > 0 || has('fake-proof', 'wrong-transfer')) {
    return { timeline: TIMELINES.receipt, questions: QUESTIONS.receipt };
  }
  return { timeline: TIMELINES.general, questions: [] };
}

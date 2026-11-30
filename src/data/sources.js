// Official pages read on 30/11/2026. Re-check them before relying on them later.
export const reportChannels = [
  { title: 'Nhắn tin phản ánh lừa đảo', detail: 'Soạn: LD [số điện thoại phát tán] [nội dung] rồi gửi 5656 hoặc 156.' },
  { title: 'Gọi tổng đài 156', detail: 'Miễn phí, nhận phản ánh của người dân.', url: 'tel:156', linkText: 'Gọi 156' },
  { title: 'Cổng phòng, chống tin nhắn và cuộc gọi rác', detail: 'Phản ánh trên website.', url: 'https://nospam.vncert.vn/', linkText: 'nospam.vncert.vn' },
  { title: 'Tín nhiệm mạng', detail: 'Xem và báo cáo website giả mạo.', url: 'https://tinnhiemmang.vn/website-lua-dao', linkText: 'tinnhiemmang.vn' },
];

const MPS = 'Bộ Công an';

// Keyed by rule id in src/lib/rules.js.
export const advisories = {
  'traffic-fine': {
    publisher: MPS,
    title: 'Giả danh Công an gửi tin “phạt nguội” kèm link giả',
    url: 'https://mps.gov.vn/bai-viet/canh-bao-thu-doan-gia-danh-co-quan-cong-an-gui-tin-nhan-phat-nguoi-kem-duong-link-gia-mao-de-lua-dao-chiem-doat-tai-san-1788945012',
  },
  borrow: {
    publisher: MPS,
    title: 'Mạo danh Zalo người quen để dẫn dụ chuyển tiền',
    url: 'https://mps.gov.vn/bai-viet/phu-tho-canh-giac-thu-doan-dung-kich-ban-mao-danh-zalo-nguoi-quen-de-lua-dao-1788481818',
  },
  'refund-scam': {
    publisher: MPS,
    title: 'Thủ đoạn hoàn tiền, thu hồi hàng khi mua online',
    url: 'https://mps.gov.vn/bai-viet/xuat-hien-thu-doan-lua-dao-moi-khi-mua-hang-online-1790562304',
  },
  'wrong-transfer': {
    publisher: MPS,
    title: 'Lợi dụng chuyển nhầm tiền và cách xử lý an toàn',
    url: 'https://www.mps.gov.vn/bai-viet/canh-giac-thu-doan-lua-dao-va-quy-trinh-xu-ly-an-toan-khi-chuyen-nham-tien-qua-tai-khoan-1770361075',
  },
};
// The Zalo impersonation article also covers fake transfer proof.
advisories['fake-proof'] = advisories.borrow;

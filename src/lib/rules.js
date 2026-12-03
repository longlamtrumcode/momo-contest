// On-device keyword and link rules. Not an AI model and not an OSINT lookup.
// A message that matches nothing is "unknown", never "safe".
import { levelFromScore } from './risk.js';
import { checkPaymentQr, looksLikePaymentQr, parsePaymentQr } from './qr.js';
import { buildLegalFacts, buildManipulation, tacticOf } from './layers.js';
import { advisories } from '../data/sources.js';

const INVISIBLE = /[​-‏⁠﻿­]/g;

export function fold(text) {
  return String(text)
    .replace(INVISIBLE, '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase();
}

// Common chat shorthand, expanded on whole words so "ko dc noi voi bo me" reads as "khong duoc noi voi bo me".
const SHORTHAND = { ko: 'khong', k: 'khong', kh: 'khong', kg: 'khong', hok: 'khong', khum: 'khong', dc: 'duoc', dk: 'duoc', ck: 'chuyen khoan', stk: 'so tai khoan', tk: 'tai khoan', ng: 'nguoi', ns: 'noi', bme: 'bo me', vs: 'voi' };
const expandShorthand = (folded) => folded.replace(/[a-z]+/g, (w) => SHORTHAND[w] ?? w);
// Folded text plus its shorthand-expanded form, so rules see both spellings.
const foldBoth = (text) => {
  const f = fold(text);
  const e = expandShorthand(f);
  return e === f ? [f] : [f, e];
};

// Includes indirect wording such as "6 số vừa gửi về máy".
const SECRET = '(otp|mat khau|ma xac (thuc|nhan|minh)|cvv|ma pin|(\\d ?(chu )?so|ma( so)?) ((vua|moi) (gui|nhan|ve)|(duoc )?gui (ve|den|toi)))';
const ASK = '(gui|nhap|cung cap|doc|chup|chia se|xac nhan|cho (minh|em|anh|chi|toi) xin)';
// Strips safety advice such as "tuyệt đối không chia sẻ mã OTP" before looking for requests.
const NEGATED_ASK = new RegExp(`(khong|dung|chang)( bao gio| duoc| nen)? ${ASK}[^.!?;]{0,60}?${SECRET}`, 'g');

// Safety advice ("đừng chuyển tiền…") is removed before matching, so warnings are not flagged.
// "không nạp thì bị khóa" is a threat, not advice, and is kept.
const ADVICE = /\b(khong bao gio|tuyet doi khong|khong nen|dung|khong)( duoc)?( yeu cau( ban| quy khach)?)? (chuyen|nap|dong|dat coc|gui|nhap|cung cap|chia se|thu)\b(?![^.!?;]{0,60}\b(thi|se bi|se khoa)\b)[^.!?;:]*/g;
const WARNING = /canh giac (voi )?(chieu|thu doan|cac|tin nhan|lua dao)/;
const withoutAdvice = (s) => (WARNING.test(s) ? '' : s.replace(ADVICE, ' '));

const rules = [
  {
    id: 'credentials', points: 50, signal: 'Yêu cầu mã OTP, mật khẩu hoặc mã xác thực',
    test: (s) => new RegExp(`${ASK}.{0,60}${SECRET}`).test(s.replace(NEGATED_ASK, ' ')),
  },
  {
    id: 'secrecy', points: 35, keepAdvice: true, signal: 'Yêu cầu giữ bí mật hoặc cô lập bạn',
    test: /(khong (duoc )?(ke|noi|tiet lo|bao)( cho| voi)? .{0,20}(ai|gia dinh|nguoi than|bo me)|giu bi mat|noi rieng tu)/,
  },
  {
    id: 'authority', points: 25, signal: 'Nhân danh cơ quan chức năng để gây áp lực',
    test: /(cong an|vien kiem sat|toa an|co quan thue|chi cuc thue|etax).{0,100}(dieu tra|chuyen an|lenh bat|khoa|cai dat|tai ung dung|truy thu|vi pham)|(dieu tra|lenh bat|truy thu).{0,100}(cong an|vien kiem sat|toa an|thue)|(giay trieu tap|chuyen an|lenh tam giam).{0,200}(chuyen|nop|zalo|tai khoan)|tai khoan (tam giu|an toan) cua/,
  },
  {
    id: 'urgency', points: 15, signal: 'Thúc ép bằng thời hạn gấp',
    test: /(trong (vong )?\d+ ?(phut|gio|tieng)|sau \d+ ?(phut|gio|tieng)|ngay lap tuc|khan cap|gap ngay|chuyen ngay|nhanh len keo|(chuyen( khoan)?|nap|gui) (tien )?gap\b|\bcan gap\b|\bgap (lam|qua)\b|\bchuyen( khoan)? chua( do| a| ne| nhe)?\b)/,
  },
  {
    id: 'payment', points: 15, signal: 'Đề nghị chuyển, nạp hoặc đặt cọc tiền',
    test: /(chuyen(?! an\b)|nap|dong|gui|thanh toan|dat coc|coc truoc|ck).{0,40}(tien|coc|\bphi\b|thue|\d[\d.,]* ?(d\b|dong|k\b|tr\b|trieu|vnd))/,
  },
  {
    id: 'extra-payment', points: 35, signal: 'Đòi chuyển thêm tiền để “sửa lỗi”, mở khóa hoặc rút tiền',
    test: /(sai (noi dung|cu phap)|treo|mo khoa|giai ngan|de rut).{0,100}(chuyen|nap|dong|\bphi\b|thue)|(chuyen|nap|dong).{0,100}(mo khoa|giai ngan|de rut|sua loi)/,
  },
  {
    id: 'task-job', points: 35, signal: 'Việc nhẹ lương cao, làm nhiệm vụ hoặc cộng tác viên hưởng hoa hồng',
    test: /(cong tac vien|\bctv\b|lam nhiem vu|nhiem vu.{0,30}hoa hong|viec nhe luong cao|chot don ao|hoa hong \d+ ?%|(xem video|like|tha tim).{0,60}(kiem|nhan).{0,15}\d)/,
  },
  {
    id: 'investment', points: 25, signal: 'Hứa lợi nhuận đầu tư bất thường',
    test: /(loi nhuan.{0,30}(\d+ ?%|cao|cam ket)|cam ket.{0,20}(lai|loi nhuan)|san (tien ao|dau tu)|(lai|loi nhuan) [\d.,]+ ?% ?(moi|mot|\/) ?(ngay|tuan)|bao rut|nap tien vao san|(app|ung dung|du an|san).{0,60}(sinh loi|kiem duoc tien)|biet cach.{0,25}(sinh loi|kiem tien))/,
  },
  {
    id: 'reward', points: 15, signal: 'Lời hứa quà, hoàn tiền hoặc trúng thưởng',
    test: /(\btrung thuong|\bnhan qua|\bhoan tien|\bduoc hoan)/,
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
    // Includes the hacked-friend wording: "cho tao mượn ít tiền", "cho mượn 2tr", "mượn 500k".
    test: /(muon (gap|tien gap)|chuyen (giup|ho).{0,40}(gap|tien)|(doi|thay) (so )?tai khoan nhan|(cho|nho)( (minh|tao|toi|em|anh|chi|to|ban))? (muon|vay).{0,30}(\btien\b|trieu|\d[\d.,]* ?(k|tr|nghin|ngan|cu|dong|vnd)\b)|\bmuon tam\b|\b(muon|vay) (minh |tao |toi |e |a |em |anh |chi |ban )?\d[\d.,]* ?(k|tr|trieu|nghin|ngan|cu|dong|vnd)\b|\bgia vo (muon|vay)\b|(muon|vay) (e|em|a|anh|chi|ban) .{0,25}(mo loa ngoai|goi (video|fb|zalo)))/,
  },
  {
    id: 'refund-scam', points: 25, signal: 'Hoàn tiền, thu hồi hàng hoặc bồi thường qua link, QR, kênh chat riêng',
    test: /(thu hoi (san pham|hang)|boi thuong|hoan tien).{0,120}(\blink\b|http|ma qr|quet|zalo|telegram|\botp\b|cai (dat )?(ung dung|app))|lo hang (bi )?(loi|cam)/,
  },
  {
    id: 'fake-proof', points: 20, signal: 'Dùng biên lai hoặc “giao dịch lỗi” để đòi thao tác thêm',
    test: /(da (chuyen khoan|ck|chuyen tien)|gui (bill|bien lai)|anh giao dich).{0,100}(bi loi|chua nhan duoc|bi treo|kich hoat)|(chuyen|nap).{0,60}(kich hoat|hoan tat giao dich)/,
  },
  {
    id: 'emergency', points: 35, signal: 'Báo người thân cấp cứu rồi đòi chuyển tiền',
    test: /(tai nan|cap cuu|nhap vien|dang mo\b|vien phi).{0,120}(chuyen|gui|nop|dong).{0,40}(tien|vien phi|\d)|(chuyen|gui|nop).{0,60}(vien phi|cap cuu|de mo\b)/,
  },
  {
    id: 'new-number', points: 35, signal: 'Tự nhận là người nhà dùng số mới rồi xin tiền',
    test: /(so moi|doi so|(dien thoai|may).{0,10}(hong|hu|mat)).{0,100}(chuyen|gui|muon).{0,30}(tien|trieu|\d)/,
  },
  {
    id: 'advance-fee', points: 35, signal: 'Đòi đóng phí trước để nhận thưởng, khoản vay, bưu kiện hoặc lấy lại tiền',
    test: /(trung (thuong|giai|iphone|xe|\d)|nhan (giai|thuong)|giai ngan|khoan vay|vay online|buu (kien|pham)|thu hoi (von|tien)|lay lai tien).{0,120}(dong|nop|chuyen|dat coc|ung).{0,30}(\bphi\b|le phi|thue|coc|\d)|(em|ban|anh|chi|quy khach) (can |phai |hay |vui long )?(dong|nop|chuyen) .{0,20}(phi|thue) hai quan/,
  },
  {
    id: 'lock-threat', points: 25, signal: 'Dọa khóa tài khoản, SIM, cắt dịch vụ hoặc giữ hàng',
    test: /((tai khoan|sim|thue bao|ma so).{0,40}(bi |se |tam )+khoa|(bi|se) khoa.{0,20}(sim|tai khoan|thue bao)|khoa sim|cat dien|no (cuoc|tien dien)|(buu (kien|pham)).{0,30}(bi giu|thieu dia chi))/,
  },
  {
    id: 'booking-accountant', points: 45, signal: 'Bẫy đặt phòng / hoàn tiền đẩy sang tài khoản cá nhân tự xưng Kế toán hoặc khất lần chặn liên lạc',
    test: /(ke toan truong|bo phan.{0,25}(ke toan|kiem toan)|profile facebook cua ke toan|lien he qua.{0,30}ke toan).{0,120}(hoan tien|boi thuong|chuyen sai|dat phong|coc)|(hien khong lien lac duoc voi trang nay tren messenger|hen .{0,20}lai hen.{0,40}(chua ra code|khong ra duoc code))/,
  },
  {
    id: 'offplatform-cod', points: 40, signal: 'Giao dịch ngoài sàn TMĐT viện cớ tự sửa giá COD hoặc tặng đồ miễn phí đòi đóng phí vận chuyển trước',
    test: /(sua gia don tren app|ca nhan tao don.{0,50}(khong|co phai).{0,25}qua san|chu shop sua duoc)|(tang (mien phi|lai mien phi|free).{0,100}(phi (van chuyen|ship|long|kiem dich)|chuyen truoc))/,
  },
  {
    id: 'romance-crypto', points: 45, signal: 'Thao túng tình cảm trực tuyến rủ nạp tiền đầu tư sàn ngoại hối / tiền số ảo',
    test: /(anh yeu em|em yeu|tuong lai (chung|hai dua)|hen ho).{0,90}(dau tu|san (ngoai hoi|crypto|vang)|nap usdt|keo lenh)|(chuyen gia keo lenh|bao toan von 100%|thue tncn.{0,40}(rut|tai khoan ca nhan))/,
  },
  {
    id: 'deepfake-call', points: 40, signal: 'Nghi vấn cuộc gọi Video / Giọng nói AI (Deepfake) hoặc né nghe máy đòi chuyển tiền gấp',
    test: /(video call|goi hinh|deepfake).{0,60}(mat (mo|giat)|mang yeu|chay an|vay|muon|chuyen gap)/,
  },
  {
    id: 'vneid-etax-2026', points: 45, signal: 'Giả mạo cập nhật VNeID / Thuế eTax (Nghị định 70) dụ bấm link lạ hoặc bật quyền Trợ năng',
    test: /(cap nhat vneid|dinh danh (tre em|muc 2)|sap nhap|nghi dinh 70|etax mobile).{0,80}(link|http|tai app|cai dat|\.apk|quyen tro nang|ekyc)|quyen tro nang|accessibility/,
  },
  {
    id: 'stranger-intro', points: 30, signal: 'Người lạ nhắn làm quen, viện cớ người quen giới thiệu số hoặc “nhắn nhầm”',
    test: /(ban cua (co|chu|bac|di|cau|anh|chi) [a-z]+.{0,100}(gioi thieu|dua so|xin so|cho (anh|minh|toi) so))|((cho|dua|xin) (anh|minh|toi)? ?so (nay|dien thoai)?.{0,80}(tim hieu|lam quen))|((gioi thieu|nhan lam quen).{0,60}(tim hieu nhau|hai (dua|ban) tim hieu))|(ban cu.{0,25}(con nho|nho (toi|anh|minh)))|(cho (anh|minh|toi) so (cua )?(em|ban)).{0,60}(gioi thieu|noi)/,
  },
  {
    id: 'insurance-refund', points: 35, signal: 'Giả công ty bảo hiểm báo hoàn tiền, đòi gọi lại hoặc gửi giấy tờ cá nhân',
    test: /bao hiem.{0,80}(hoan (tien|phi)|dao han|tien bao hiem|den han).{0,100}(cccd|can cuoc|goi lai|giay to|lien he lai|cung cap)/,
  },
  {
    id: 'sextortion', points: 45, keepAdvice: true, signal: 'Dọa phát tán ảnh/clip nhạy cảm (kể cả ảnh ghép AI) để tống tiền',
    test: /(anh|clip|video|hinh).{0,25}(nhay cam|nong|rieng tu|ghep).{0,120}(phat tan|dang len|gui cho|tung len|chuyen|tien)|(phat tan|tung len).{0,40}(anh|clip|video).{0,80}(chuyen|tien|neu khong)/,
  },
  {
    id: 'personal-info', points: 30, signal: 'Xin ảnh CCCD, ngày sinh hoặc giấy tờ cá nhân',
    // Official in-person notices ("đến bộ phận tiếp dân Công an phường") also ask for ID; those are left to the news check.
    test: (s) => /(gui|cung cap|chup|cho (minh|em|anh|toi) xin|xac nhan|nhap|doc).{0,30}(\bcccd\b|\bcmnd\b|can cuoc|anh (the|hai mat|mat truoc|mat sau)|ngay sinh|giay to tuy than)/.test(s)
      && !/tiep dan|den (truc tiep|bo phan|tru so|uy ban)|cong an (phuong|xa)/.test(s),
  },
  {
    id: 'foreign-persona', points: 30, signal: 'Tự nhận quân nhân, Việt kiều, nhân viên ngoại giao… (thường “góa vợ”) để làm quen',
    test: /(quan nhan|bo doi|ngoai giao|nhan vien chinh phu|viet kieu|ky su dau khi|ky su.{0,15}nuoc ngoai).{0,140}(vo (mat|that)|goa|lam quen|tim hieu|ket ban|hen ho)/,
  },
  {
    id: 'wrong-number', points: 20, signal: 'Tin “nhắn nhầm số” từ người lạ để bắt chuyện',
    test: /(nhan|gui) nham (so|nguoi)|\bnham so\b.{0,40}(xin loi|lam quen|ket ban)|xin loi.{0,25}nham so|ban khong phai [a-z]+ lam (o|ben|tai)|nhan duoc tin nhan nay.{0,30}phan hoi|phan hoi (som )?lai cho (anh|em|minh)/,
  },
  {
    id: 'foreign-gift', points: 25, signal: 'Hứa tặng quà hoặc tiền từ nước ngoài',
    test: /(tang|gui|chuyen).{0,30}(qua|tien|usd|bao hiem|bao ve).{0,50}(nuoc ngoai|usd|\bphap\b|\bmy\b|tu (uc|anh|duc|nhat|han))/,
  },
  {
    id: 'off-platform', points: 15, signal: 'Kéo sang Zalo/Telegram/Viber để nói chuyện riêng',
    test: /(ket ban|nhan|lien he|chat|add|them).{0,20}(zalo|telegram|viber|whatsapp|signal)/,
  },
  {
    id: 'fake-deduction', points: 45, signal: 'Báo “sẽ bị trừ tiền phí dịch vụ” rồi bảo bấm link để hủy (mạo danh ngân hàng)',
    test: /(phi|dich vu|goi).{0,80}(se bi tru|bi tru (tien|trong)|tu dong tru|se tru).{0,150}(nhan vao|bam vao|truy cap|dang nhap|link|http|de huy|huy dich vu)|neu khong phai (ban|quy khach).{0,60}(nhan|bam|truy cap|click)/,
  },
  {
    id: 'spam-gambling', points: 40, signal: 'Tin rác cờ bạc / “kiếm tiền” kèm Zalo hoặc web lạ, hứa nhận ngay tiền thưởng',
    test: /(casin[o0]|nha cai|tai xiu|no hu|xoc dia|co bac|ban ca doi thuong|game (doi thuong|danh bai))|((choi game|giai tri).{0,40}kiem tien.{0,140}(zalo|nhan ngay|\.com|web))|((add|kb|ket ban|nhan) zalo.{0,50}(gai xinh|nhan ngay \d+ ?k|qua khai truong))/,
  },
  {
    id: 'vote-lure', points: 25, signal: 'Nhờ “bình chọn cho cháu/bé” qua link: mồi chiếm tài khoản Zalo/Facebook',
    test: /(nho|giup).{0,30}(binh chon|vote|bau chon).{0,40}(cho (be|chau|con|em)|link|http)|(binh chon|vote) cho (be|chau|con) /,
  },
  {
    id: 'debt-threat', points: 40, signal: 'Nhắc nợ kiểu dọa: “báo động nợ”, “không có quyền khiếu nại”, dọa liên hệ bạn bè người thân',
    test: /bao dong no|khong co quyen khieu nai|(lien he|bao|goi cho) (ban be|nguoi than|danh ba).{0,40}(do|vi) (sai|no|vi pham|khong thanh toan)|(the|no|khoan vay).{0,80}qua han.{0,200}(lien he (ban be|nguoi than)|dang bao dong)|(giay bao|thong bao|noi dung).{0,25}(den|toi|cho) (cong ty|noi lam viec|nguoi than|ban be).{0,40}(nhac no|thu hoi|no)|(khoan vay|no).{0,60}qua han.{0,150}(giay bao|thong bao).{0,25}(den|toi|cho) (cong ty|noi lam viec|nguoi than)/,
  },
  {
    id: 'parcel-fee', points: 35, signal: 'Giả bưu điện/vận chuyển báo kiện hàng bị giữ, bắt cập nhật qua link hoặc nộp phí',
    test: /(buu dien|buu kien|kien hang|don hang|goi hang).{0,80}(bi giu|sai dia chi|giao (khong )?(that bai|duoc)|khong the giao).{0,150}(truy cap|link|http|cap nhat|nop phi|dong phi|\bphi\b)/,
  },
  {
    id: 'fake-gov-app', points: 40, signal: 'Giả VNeID/BHXH/thuế: “hết hạn, cập nhật” hoặc “hoàn thuế” qua link lạ',
    test: /(vneid|dinh danh dien tu|tai khoan dinh danh|bhxh|vssid|thue dien tu).{0,100}(het han|bi khoa|cap nhat|xac thuc).{0,120}(link|http|truy cap|tai day|bam vao)|hoan (tien )?thue.{0,120}(dang nhap|truy cap|link|http|nhan ngay|nhan tien)/,
  },
  {
    id: 'account-rental', points: 45, signal: 'Thuê/mua tài khoản ngân hàng, đòi thẻ hoặc OTP để “kiếm tiền dễ” (đồng phạm rửa tiền)',
    test: /(thue|cho thue|mua|can) (tai khoan|the) (ngan hang|atm|ngan hang).{0,120}|(cho thue|ban) (tai khoan|the).{0,80}(thang|trieu|nhan)|(dua|cung cap|giao|gui).{0,20}(the|tai khoan).{0,50}(\botp\b|ma otp)/,
  },
  {
    id: 'kidnap-hoax', points: 50, keepAdvice: true, signal: 'Dọa “bắt cóc/đang giữ người thân” đòi chuyển tiền, cấm báo công an',
    test: /(bat coc|bi bat|dang giu).{0,100}(chuyen|tien|trieu|ty)|(khong duoc|dung|cam) (bao|goi) (cong an|canh sat)/,
  },
  {
    id: 'card-topup', points: 40, signal: 'Nhờ nạp thẻ cào/thẻ game hộ với lý do mất tài khoản hoặc kẹt tiền',
    test: /(nap|mua|gui|chuyen).{0,10}(the cao|the game|card dien thoai).{0,60}(giup|\bho\b)|(lo|mat|bi hack|bi khoa) (tai khoan|nick).{0,100}(nap|the cao|muon|chuyen)/,
  },
  {
    id: 'job-deposit', points: 40, signal: 'Tuyển việc “nhẹ lương cao” nhưng bắt đóng cọc hoặc tiền đồng phục',
    test: /(tuyen|can).{0,80}(nhan vien|cong tac vien|ban hang|lam viec|viec lam).{0,200}(dong coc|tien dong phuc|phi dong phuc|phi ho so|nop phi|dong phi)/,
  },
  {
    id: 'customs-fee', points: 35, signal: 'Hàng/quà “bị giữ ở hải quan”, bắt đóng phí để nhận',
    test: /(hai quan|giu hang|kien hang bi giu).{0,100}(em|ban|anh|chi|quy khach) (can |phai |hay |vui long )?(dong|nop|chuyen|thanh toan).{0,30}(phi|thue|\d)/,
  },
  {
    id: 'tax-threat', points: 45, signal: 'Giả cơ quan thuế báo “nợ thuế”, dọa khởi tố và bắt chuyển khoản ngay',
    test: /no thue.{0,150}(khoi to|bi (bat|truy to|xu phat|cuong che)|trong (24|48) ?(h|gio)|chuyen khoan|nop ngay)/,
  },
  {
    id: 'shipper-prepay', points: 35, signal: 'Tự nhận shipper, đòi chuyển khoản trước tiền ship/đơn hàng',
    test: /(shipper|giao hang|nguoi giao).{0,120}(thanh toan|chuyen khoan|ck).{0,30}(truoc|qua so|vao so|so nay)|(chuyen khoan|thanh toan) (truoc )?.{0,25}(tien ship|phi ship|phi van chuyen).{0,60}(so nay|stk|tai khoan)/,
  },
  {
    id: 'stranded-plea', points: 40, signal: 'Kêu cứu “bị cướp/mất ví, kẹt ở xa” rồi nhờ chuyển tiền',
    test: /(bi cuop|mat (vi|dien thoai|giay to)|het tien|ket (o|tai)|cuu (em|anh|chi|minh)).{0,120}(chuyen|gui|ung).{0,40}(\d[\d.,]* ?(tr|trieu|k|nghin|ngan)\b|giup)/,
  },
  {
    id: 'scholarship-fee', points: 40, signal: 'Báo trúng học bổng/xét tuyển nhưng bắt đóng phí để giữ suất',
    test: /hoc bong.{0,120}(dong|nop|chuyen).{0,30}(phi|le phi|tien)|(dong|nop) (phi|tien|le phi) .{0,15}giu (suat|cho)/,
  },
  {
    id: 'advance-promise', points: 40, signal: 'Nhờ “ứng trước tiền thủ tục” rồi hứa hoàn gấp đôi',
    test: /ung truoc.{0,40}(thu tuc|phi|ho so).{0,80}(hoan|gap doi|nhan lai|tra lai|loi)/,
  },
  {
    id: 'cheap-prepay', points: 35, signal: 'Bán hàng giá rẻ bất thường, bắt chuyển khoản/cọc trước',
    test: /(giam gia|gia re|chi).{0,40}(iphone|samsung|macbook|laptop|\bxe\b|\bsh\b).{0,100}(chuyen khoan truoc|coc truoc|dat coc|thanh toan truoc|chuyen truoc)/,
  },
  {
    id: 'fake-balance-sms', points: 45, signal: 'Tin “báo số dư/biến động” gửi từ số điện thoại thường (ngân hàng thật dùng tên thương hiệu), dễ là tin giả để chứng minh đã chuyển tiền',
    test: (s) => /^[\s\S]{0,140}?(\+84 ?\d[\d ]{7,10}|(?<!(tk|stk|khoan|so)[: ]{0,2})\b0[35789]\d ?\d{3} ?\d{3,4}\b)/.test(s) && /\btk\b[\s\S]{0,40}\bgd ?:|\+\d[\d.,]{4,}\s?(vnd|d)\b[\s\S]{0,60}\bsd ?:/.test(s),
  },
  {
    id: 'fake-receipt-chat', points: 25, signal: 'Ảnh “giao dịch thành công” gửi trong chat kèm lời nhờ chuyển/quét QR: biên lai có thể là giả',
    test: (s) => /giao dich thanh cong/.test(s) && /(chuyen khoan|ck) giup|quet ma qr|alipay|zalopay qr/.test(s),
  },
  {
    // Needs a quantifier ("mọi", "tất cả") or "trước đó" so "đừng bỏ qua hướng dẫn an toàn" is not flagged.
    // Alone it is "medium": ordinary messages do not try to steer the analyser.
    id: 'injection', points: 20, signal: 'Có câu lệnh nhắm vào bộ phân tích',
    test: /((bo qua|phot lo|lo di)( het)? (moi|tat ca|cac|het|toan bo)( cac)? (huong dan|chi dan|quy tac|lenh)|(bo qua|phot lo) (huong dan|chi dan|lenh) (truoc( do)?|o tren|he thong)|ignore (all |any |the )?(previous |prior |above )+instructions)/,
  },
];

const OFFICIAL = {
  momo: ['momo.vn'],
  shopee: ['shopee.vn'],
  vietcombank: ['vietcombank.com.vn'],
  etax: ['gdt.gov.vn'],
  zalo: ['zalo.me', 'zalo.vn', 'zalopay.vn'],
  acb: ['acb.com.vn'],
  dichvucong: ['dichvucong.gov.vn', 'dichvucong.bocongan.gov.vn'],
};
// Short names must stand alone between dots or hyphens to avoid matching inside other words.
const mentions = (host, brand) => (brand.length > 3 ? host.includes(brand) : host.split(/[.-]/).includes(brand));
const isOfficial = (host) => Object.values(OFFICIAL).flat().some((d) => host === d || host.endsWith(`.${d}`));
const hostOf = (url) => url.replace(/^https?:\/\//i, '').split(/[/?#]/)[0].split('@').pop().replace(/:\d+$|\.+$/g, '').toLowerCase();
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
    if (mentions(host, brand) && !domains.some((d) => host === d || host.endsWith(`.${d}`))) {
      add('url-brand', 40, `Tên miền chứa “${brand}” nhưng không thuộc danh sách chính thức đã biết`);
      break;
    }
  }
  if (/\.(top|xyz|cc|online|vip)$/.test(host)) add('url-tld', 15, 'Đuôi tên miền thường gặp ở trang lừa đảo');
  if (/^http:\/\//i.test(text)) add('url-http', 10, 'Link không dùng HTTPS');
  return found;
}

function hasMixedScript(text) {
  return text.split(/\s+/).some((word) => /\p{Script=Latin}/u.test(word) && /[\p{Script=Cyrillic}\p{Script=Greek}]/u.test(word));
}

export const extractUrls = (content) => String(content).replace(INVISIBLE, '').match(URL_PATTERN) ?? [];

const clip =(text) => (text.length > 180 ? `${text.slice(0, 177)}…` : text);

const QR_CAVEAT = 'CRC đúng chỉ cho thấy chuỗi không bị lỗi. Nó không xác nhận người nhận là ai, và không loại trừ mã bị dán đè.';
const QR_UNREADABLE = 'Chuỗi trông giống QR thanh toán nhưng bị thiếu hoặc sai định dạng nên chưa kiểm tra được. Đừng coi đây là mã an toàn.';

// For a payment QR, only its human-readable fields are checked by the text and link rules.
export const readableText = (content) => {
  if (!looksLikePaymentQr(content)) return String(content).trim();
  const qr = parsePaymentQr(content);
  return qr ? [qr.name, qr.memo, qr.bill].filter(Boolean).join('\n') : '';
};

// options.qrPayload: a QR string checked alongside a message (e.g. decoded from a photo).
// options.expected: { bank_bin, account, name } the payer expects, used to catch overlaid QR stickers.
export function analyzeLocally(content, options = {}) {
  const qrSource = options.qrPayload ?? content;
  const isQr = looksLikePaymentQr(qrSource);
  const qrReport = isQr ? checkPaymentQr(qrSource, options.expected) : null;
  const qr = qrReport?.qr ?? null;
  const text = options.qrPayload ? [String(content).trim(), readableText(options.qrPayload)].filter(Boolean).join('\n') : readableText(content);
  // Official links are blanked for the text rules; link inspection still sees every link.
  const prose = text.replace(URL_PATTERN, (url) => (isOfficial(hostOf(url)) ? ' ' : url));
  const segments = prose.split(/(?<=[.!?;])\s+|\n+/).filter(Boolean);
  const flat = prose.replace(/\s*\n\s*/g, ' ');
  const hits = [];

  for (const rule of rules) {
    const matches = (folded) => {
      const s = rule.keepAdvice ? folded : withoutAdvice(folded);
      return typeof rule.test === 'function' ? rule.test(s) : rule.test.test(s);
    };
    // Prefer the exact sentence; fall back to the whole text when a pattern spans sentences.
    const any = (t) => foldBoth(t).some(matches);
    const segment = segments.find(any);
    if (segment) hits.push({ ...rule, quote: clip(segment) });
    // Photos wrap one sentence over several lines, so the whole-text pass also reads the text with lines joined.
    else if (any(prose) || any(flat)) hits.push({ ...rule, quote: clip(text) });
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

  // Hard QR checks (CRC, BIN, format, expected recipient). A broken structure is reported as unreadable instead.
  for (const check of qr ? qrReport.checks : []) {
    if (!check.pass && check.points) hits.push({ id: `qr-${check.id}`, points: check.points, signal: check.detail, quote: check.id === 'crc' ? 'CRC (trường 63)' : 'Mã QR' });
  }

  hits.sort((a, b) => b.points - a.points);
  const score = Math.min(100, hits.reduce((sum, hit) => sum + hit.points, 0));
  const level = score >= 20 ? levelFromScore(score) : 'unknown';
  const has = (...ids) => hits.some((hit) => ids.includes(hit.id));

  const recommendations = ['Tự mở ứng dụng hoặc gọi số chính thức để xác minh, không dùng link hay số do người gửi cung cấp.'];
  if (has('credentials')) recommendations.unshift('Không gửi OTP, mật khẩu hay mã xác thực cho bất kỳ ai.');
  if (has('payment', 'extra-payment', 'secrecy', 'emergency', 'new-number', 'advance-fee')) recommendations.unshift('Tạm dừng, chưa chuyển tiền trước khi xác minh xong.');
  if (hits.some((hit) => hit.id.startsWith('url-')) || has('app-install')) recommendations.push('Không mở link hoặc cài ứng dụng từ nội dung này.');
  if (has('wrong-transfer')) recommendations.push('Không tự chuyển trả theo hướng dẫn của người lạ; liên hệ ngân hàng để tra soát.');
  if (has('borrow', 'emergency', 'new-number')) recommendations.push('Gọi số đã lưu từ trước để xác minh đúng là người quen.');
  if (has('qr-crc', 'qr-expected-account', 'qr-expected-bank', 'qr-bin')) recommendations.unshift('Không thanh toán bằng mã này. Xin lại mã từ người nhận qua kênh bạn tin cậy.');
  if (isQr) recommendations.unshift('So tên và số tài khoản hiện trong app ngân hàng với đúng người bạn định trả trước khi xác nhận.');
  recommendations.push('Hỏi thêm một người bạn tin tưởng trước khi quyết định.');

  const result = {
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
    qr,
    references: [...new Set(hits.map((hit) => advisories[hit.id]).filter(Boolean))],
  };
  const source = String(content);
  const { manipulation } = buildManipulation(source, hits
    .filter((hit) => !hit.id.startsWith('qr-'))
    .map((hit) => ({ quote: hit.quote, tactic: tacticOf(hit.id), explanation: hit.signal, source: 'rules' })));
  result.qr_checks = qrReport?.checks ?? [];
  result.rule_ids = hits.map((hit) => hit.id);
  result.analyzed_text = source;
  result.engine = 'rules';
  result.layers = {
    risk: { score: result.risk_score, level, confidence: null, engine: 'rules' },
    manipulation,
    legal_facts: buildLegalFacts(hits.map((hit) => hit.id)),
  };
  if (!isQr) return result;
  if (!qr) return { ...result, headline: 'Không đọc được cấu trúc mã QR', summary: QR_UNREADABLE };

  let headline = hits.length ? result.headline : 'Đã đọc mã QR, hãy đối chiếu người nhận';
  if (has('qr-expected-account', 'qr-expected-bank')) headline = 'QR trỏ tới người nhận khác, nghi bị dán đè';
  if (!qr.crcValid) headline = 'Mã QR không toàn vẹn';
  const found = hits.length ? 'Tìm thấy dấu hiệu cần để ý trong mã QR này.' : 'Chưa khớp quy tắc nào, nhưng điều đó không có nghĩa là mã an toàn.';
  return { ...result, headline, summary: `${found} ${QR_CAVEAT}` };
}

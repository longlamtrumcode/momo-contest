import { useState } from 'react';
import { Bot, Send } from 'lucide-react';
import { apiEnabled, askCopilot } from '../lib/api.js';

const QUICK_PROMPTS = [
  'Tôi lỡ chuyển tiền cọc mất rồi, phải làm gì ngay trong giờ vàng?',
  'Tôi lỡ bấm vào đường link / cài file .apk rồi thì điện thoại có bị hack không?',
  'Làm sao kiểm tra người gọi Video Call có phải AI Deepfake không?',
  'Soạn giúp tôi tin nhắn đối chất để kiểm tra đối phương ngay',
];

function localFallbackReply(question) {
  const q = question.toLowerCase();
  if (q.includes('chuyển tiền') || q.includes('giờ vàng')) {
    return '1. Gọi ngay Tổng đài khẩn cấp mặt sau thẻ ngân hàng bạn vừa chuyển đi để yêu cầu ghi nhận tra soát gian lận.\n2. Tuyệt đối không chuyển thêm đồng nào theo lời dụ "sai nội dung / hoàn tiền qua kế toán" và tránh dịch vụ "thu hồi tiền bị lừa".\n3. Bấm "Soạn đơn trình báo" bên dưới và nộp tại Công an xã/phường gần nhất hoặc qua VNeID.';
  }
  if (q.includes('link') || q.includes('.apk') || q.includes('hack')) {
    return '1. Bật Chế độ Máy bay (ngắt Wi-Fi/4G) ngay nếu nghi đã cài tệp lạ.\n2. Nếu chỉ mở xem trang web mà chưa nhập mật khẩu/OTP và chưa tải tệp thì đóng tab và xóa cache trình duyệt.\n3. Nếu đã nhập OTP hoặc cài app lạ: dùng máy sạch gọi ngân hàng khóa thẻ/tài khoản và đổi toàn bộ mật khẩu.';
  }
  if (q.includes('deepfake') || q.includes('video')) {
    return '1. Yêu cầu người gọi quay nghiêng mặt 90 độ hoặc đưa tay vẫy qua mũi — Deepfake sẽ bị vỡ/nhòe hình ngay.\n2. Cúp máy và gọi lại trực tiếp bằng số SIM di động đã lưu trong danh bạ.\n3. Kiểm tra tên chủ tài khoản nhận tiền có khớp 100% tên người thân hay không.';
  }
  return 'Tạm dừng mọi chuyển khoản ngoài luồng. Gửi câu đối chất: "Mình chỉ thanh toán sau khi gọi Video Call xác minh chính chủ trực tiếp và giao dịch qua kênh chính thức, không chuyển cọc qua tài khoản cá nhân hay kế toán riêng."';
}

export default function EmergencyCopilot({ result }) {
  const [messages, setMessages] = useState([]);
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [suggestions, setSuggestions] = useState(QUICK_PROMPTS);

  const send = async (text) => {
    const q = text.trim();
    if (!q || loading) return;
    setQuestion('');
    setMessages((prev) => [...prev, { role: 'user', text: q }]);
    setLoading(true);
    try {
      if (apiEnabled) {
        const res = await askCopilot({ question: q, result });
        setMessages((prev) => [...prev, { role: 'ai', text: res.answer_vi, model: res.model_used }]);
        if (res.suggested_followups?.length) setSuggestions(res.suggested_followups);
      } else {
        setMessages((prev) => [...prev, { role: 'ai', text: localFallbackReply(q), model: 'offline-playbook' }]);
      }
    } catch {
      setMessages((prev) => [...prev, { role: 'ai', text: localFallbackReply(q), model: 'fallback-playbook' }]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="layer copilot-box" aria-label="Trợ lý AI Phản ứng Khẩn cấp">
      <h3><Bot size={17} /> Trợ lý AI Hỏi đáp Khẩn cấp (Đa lượt)</h3>
      <p className="fine">Hỏi tiếp ngay trên ca này để nhận hướng dẫn xử lý từng bước (cứu tiền giờ vàng, xử lý link/APK, thử Deepfake).</p>

      <div className="copilot-chips">
        {suggestions.map((s) => (
          <button key={s} type="button" className="copilot-chip" disabled={loading} onClick={() => send(s)}>
            {s}
          </button>
        ))}
      </div>

      {messages.length > 0 && (
        <div className="copilot-thread">
          {messages.map((m, idx) => (
            <div key={idx} className={`copilot-msg copilot-${m.role}`}>
              <p>{m.text}</p>
            </div>
          ))}
          {loading && <p className="fine" role="status">Trợ lý AI đang soạn hướng dẫn khẩn cấp…</p>}
        </div>
      )}

      <form className="copilot-form" onSubmit={(e) => { e.preventDefault(); send(question); }}>
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Nhập câu hỏi tiếp theo của bạn (VD: Lỡ chuyển tiền 10 phút trước thì báo ai trước?)…"
          maxLength={400}
        />
        <button type="submit" className="action" disabled={loading || !question.trim()}>
          <Send size={15} /> Hỏi AI
        </button>
      </form>
    </section>
  );
}

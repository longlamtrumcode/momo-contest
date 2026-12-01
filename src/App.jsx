import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Heart,
  Home,
  Image as ImageIcon,
  Link2,
  LockKeyhole,
  MessageSquareText,
  QrCode,
  Receipt,
  ScanLine,
  Shield,
  ShieldCheck,
  X,
} from 'lucide-react';
import ResultCard from './components/ResultCard.jsx';
import { demos } from './data/demos.js';
import { featured } from './data/featured.js';
import { analyzeContent, apiEnabled, buildRequest, normalizeAnalysis } from './lib/api.js';
import { prepareImage } from './lib/image.js';
import { analyzeLocally } from './lib/rules.js';

const inputModes = [
  { id: 'message', label: 'Tin nhắn', icon: MessageSquareText, placeholder: 'Dán tin nhắn hoặc đoạn hội thoại bạn vừa nhận…' },
  { id: 'url', label: 'Đường link', icon: Link2, placeholder: 'Dán đường link khiến bạn thấy không yên tâm…' },
  { id: 'qr', label: 'Nội dung QR', icon: QrCode, placeholder: 'Dán chuỗi đọc được từ mã QR (QR thanh toán bắt đầu bằng 000201)…' },
  { id: 'image', label: 'Ảnh', icon: ImageIcon, placeholder: 'Lời nhắn đi kèm ảnh (không bắt buộc)…' },
];
const noExpected = { account: '', name: '' };

const demoIcons = { alert: AlertTriangle, link: Link2, qr: QrCode, shield: Shield, money: Banknote, heart: Heart, home: Home, receipt: Receipt };

// Status reflects this deployment, so the page never claims more than it does.
const steps = [
  ['Nhập bằng chứng', 'Dán chữ, link, nội dung QR hoặc chọn ảnh.', apiEnabled ? 'Ghi âm: chưa có' : 'Ảnh chỉ đọc mã QR; ghi âm chưa có'],
  ['Nhận diện', 'Tìm câu chữ, link đáng ngờ và kiểm tra chuỗi QR thanh toán.', 'Hoạt động'],
  ['Kiểm chứng', 'Đối chiếu nguồn công khai (OSINT).', apiEnabled ? 'Chỉ tra đường link' : 'Chưa tích hợp'],
  ['Đánh giá rủi ro', 'Điểm /100, câu thao túng và sự thật pháp lý.', apiEnabled ? 'Quy tắc; thêm AI nếu máy chủ bật' : 'Theo quy tắc, không dùng AI'],
  ['Hỗ trợ hành động', 'Câu hỏi xác minh, lời cầu cứu, đơn trình báo, giọng đọc.', 'Hoạt động'],
];

function App() {
  const [mode, setMode] = useState('message');
  const [content, setContent] = useState('');
  const [analysis, setAnalysis] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [image, setImage] = useState(null);
  const [reading, setReading] = useState(false);
  const [expected, setExpected] = useState(noExpected);
  const request = useRef(null);
  const picked = useRef(0);
  const resultRef = useRef(null);
  const fileRef = useRef(null);

  const currentMode = inputModes.find((item) => item.id === mode);
  const showRecipient = mode === 'qr' || (mode === 'image' && Boolean(image?.qrPayload));

  // Any change of input drops the old result and cancels a pending request.
  const reset = () => {
    request.current?.abort();
    request.current = null;
    setBusy(false);
    setAnalysis(null);
    setError('');
  };

  const clearImage = () => {
    picked.current += 1;
    setImage(null);
    setReading(false);
    if (fileRef.current) fileRef.current.value = '';
  };

  useEffect(() => () => request.current?.abort(), []);

  // Also while waiting: on phones the demo buttons sit far below the result area.
  useEffect(() => {
    if (analysis || busy) resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [analysis, busy]);

  // `result` must already be normalised, so every origin has the same shape.
  const show = (result, origin, source, demoId) => setAnalysis({ result, origin, content: source, demoId, key: Date.now() });

  const pickImage = async (event) => {
    const file = event.target.files?.[0];
    reset();
    setImage(null);
    picked.current += 1;
    const ticket = picked.current;
    setReading(Boolean(file));
    if (!file) return;
    try {
      const prepared = await prepareImage(file);
      if (picked.current === ticket) setImage(prepared);
    } catch (failure) {
      if (picked.current === ticket) setError(failure.message);
    } finally {
      if (picked.current === ticket) setReading(false);
    }
  };

  // `prepare` builds the request body and may load a demo picture first.
  const callApi = async (prepare, source, demoId) => {
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    try {
      const body = await prepare();
      if (request.current !== controller) return;
      const result = await analyzeContent({ request: body, signal: controller.signal });
      if (request.current === controller) show(result, 'api', source, demoId);
    } catch (failure) {
      if (request.current === controller) setError(failure.message);
    } finally {
      if (request.current === controller) setBusy(false);
    }
  };

  const handleAnalyze = (event) => {
    event.preventDefault();
    const source = content.trim();
    reset();
    const photo = mode === 'image' ? image : null;
    if (mode === 'image' && !photo) return setError('Chọn một ảnh cần kiểm tra trước.');
    if (mode !== 'image' && !source) return setError('Nhập nội dung cần kiểm tra trước.');
    const qrPayload = photo ? photo.qrPayload : mode === 'qr' && source.startsWith('000201') ? source : '';
    const recipient = showRecipient ? expected : null;
    if (apiEnabled) return callApi(async () => buildRequest({ mode, content: source, qrPayload, expected: recipient, image: photo }), source);
    if (photo && !qrPayload) return setError('Phân tích ảnh cần máy chủ; bản này chỉ đọc được mã QR trong ảnh. Chưa có kết luận nào.');
    const local = analyzeLocally(source, { qrPayload: photo ? qrPayload : undefined, expected: recipient });
    return show(normalizeAnalysis(local), 'rules', source);
  };

  const runFeatured = (item) => {
    reset();
    clearImage();
    setMode(item.mode);
    setContent(item.content);
    setExpected({ ...noExpected, ...item.expected });
    callApi(async () => {
      if (!item.imageUrl) return buildRequest(item);
      const response = await fetch(item.imageUrl).catch(() => null);
      if (!response?.ok) throw new Error('Không tải được ảnh mẫu. Chưa có kết luận nào.');
      const photo = await prepareImage(await response.blob());
      setImage(photo);
      return buildRequest({ ...item, image: photo, qrPayload: photo.qrPayload });
    }, item.content, item.id);
  };

  const runDemo = (demo) => {
    reset();
    clearImage();
    setExpected(noExpected);
    setMode(demo.mode);
    setContent(demo.content);
    show(normalizeAnalysis(demo.result), 'demo', demo.content, demo.id);
  };

  return (
    <div className="site-frame">
      <header className="topbar">
        <a className="brand" href="#top" aria-label="ShieldMate, về đầu trang">
          <span className="brand-mark"><ShieldCheck size={22} /></span>
          <span>ShieldMate</span>
          <span className="brand-beta">DEMO</span>
        </a>
        <a className="top-link" href="#about">Cách hoạt động</a>
      </header>

      <main id="top">
        <section className="hero">
          <p className="eyebrow">Mình cùng xem trước khi chuyển tiền</p>
          <h1>Thấy gì đó hơi lạ? Mình cùng xem nhé.</h1>
          <p>Dán tin nhắn, đường link, nội dung QR hoặc chọn ảnh để xem dấu hiệu cần để ý, hoặc thử một tình huống mẫu.</p>
        </section>

        <div className="workspace">
          <div className="left-column">
            <section className="card" aria-labelledby="input-title">
              <h2 id="input-title">Bạn vừa nhận được gì?</h2>
              <div className="modes" role="group" aria-label="Loại nội dung">
                {inputModes.map(({ id, label, icon: Icon }) => (
                  <button type="button" key={id} aria-pressed={mode === id} onClick={() => { reset(); clearImage(); setExpected(noExpected); setMode(id); }}>
                    <Icon size={16} />{label}
                  </button>
                ))}
              </div>
              <form onSubmit={handleAnalyze}>
                {mode === 'image' && (
                  <div className="image-input">
                    <label htmlFor="image-input">Chọn hoặc chụp ảnh (biên lai, công văn, tin nhắn, mã QR)</label>
                    <input ref={fileRef} id="image-input" type="file" accept="image/*" onChange={pickImage} />
                    {reading && <p className="fine" role="status">Đang đọc ảnh…</p>}
                    {image && (
                      <>
                        <img src={image.preview} alt="Ảnh sẽ được kiểm tra" />
                        <p className="fine">{image.qrPayload ? 'Đã đọc được mã QR trong ảnh.' : 'Không đọc được mã QR nào trong ảnh.'}</p>
                      </>
                    )}
                  </div>
                )}
                <label className="sr-only" htmlFor="content-input">{currentMode.label} cần kiểm tra</label>
                <textarea
                  id="content-input"
                  value={content}
                  onChange={(event) => { reset(); setContent(event.target.value); }}
                  placeholder={currentMode.placeholder}
                  rows={mode === 'image' ? 3 : 6}
                  maxLength={5000}
                  spellCheck="false"
                />
                <div className="input-footnote">
                  <span><LockKeyhole size={14} /> Nhớ che OTP, mật khẩu và thông tin cá nhân.</span>
                  <span>{content.length}/5000</span>
                </div>
                {showRecipient && (
                  <fieldset className="recipient">
                    <legend>Người bạn định trả (để phát hiện QR dán đè)</legend>
                    <label>Số tài khoản trên bảng / hóa đơn
                      <input value={expected.account} maxLength={32} autoComplete="off" onChange={(event) => { reset(); setExpected({ name: expected.name, account: event.target.value }); }} />
                    </label>
                    <label>Tên người nhận
                      <input value={expected.name} maxLength={80} autoComplete="off" onChange={(event) => { reset(); setExpected({ account: expected.account, name: event.target.value }); }} />
                    </label>
                  </fieldset>
                )}
                <div className="form-actions">
                  <button className="quiet-button" type="button" onClick={() => { reset(); clearImage(); setContent(''); setExpected(noExpected); }} disabled={!content && !image && !analysis && !busy}>
                    <X size={16} /> Xóa
                  </button>
                  <button className="primary-button" type="submit" disabled={busy || reading}>
                    {busy ? <span className="spinner" /> : <ScanLine size={18} />}
                    {busy ? 'Đợi mình một chút…' : 'Kiểm tra giúp mình'}
                  </button>
                </div>
              </form>
              {error && <p className="notice" role="alert">{error}</p>}
              <p className="privacy-note">
                <Shield size={15} />
                <span>{apiEnabled
                  ? 'Khi bấm kiểm tra hoặc chạy Demo 1-Click, nội dung và ảnh được gửi đến máy chủ của nhóm, mã nguồn không lưu lại. Nếu máy chủ bật AI, chúng được gửi tới Anthropic để phân tích; đường link có thể được tra qua Google Safe Browsing và URLhaus. Tình huống mô phỏng không gửi gì đi.'
                  : 'Nội dung được kiểm tra bằng quy tắc ngay trên trình duyệt, không gửi đi đâu và không lưu lại.'}</span>
              </p>
            </section>

            <div className="demo-column">
            <section aria-labelledby="live-title">
              <h2 id="live-title">Demo 1-Click <span className="count">gọi API thật</span></h2>
              {!apiEnabled && <p className="fine">Bản build này chưa bật API nên 4 demo này tạm tắt.</p>}
              <div className="demo-grid">
                {featured.map((item) => {
                  const Icon = demoIcons[item.icon] ?? AlertTriangle;
                  return (
                    <button key={item.id} type="button" className="demo-card" disabled={!apiEnabled} aria-pressed={analysis?.demoId === item.id} onClick={() => runFeatured(item)}>
                      <span className="demo-icon"><Icon size={18} aria-hidden="true" /></span>
                      <span><strong>{item.title}</strong><small>{item.caption}</small></span>
                    </button>
                  );
                })}
              </div>
            </section>

            <section aria-labelledby="demo-title">
              <h2 id="demo-title">Tình huống mô phỏng <span className="count">{demos.length}</span></h2>
              <div className="demo-grid">
                {demos.map((demo) => {
                  const Icon = demoIcons[demo.icon] ?? AlertTriangle;
                  return (
                    <button key={demo.id} type="button" className="demo-card" aria-pressed={analysis?.demoId === demo.id} onClick={() => runDemo(demo)}>
                      <span className="demo-icon"><Icon size={18} aria-hidden="true" /></span>
                      <span><strong>{demo.title}</strong><small>{demo.caption}</small></span>
                    </button>
                  );
                })}
              </div>
            </section>
            </div>
          </div>

          <section ref={resultRef} className="card result-card" aria-label="Kết quả">
            {analysis ? (
              <ResultCard key={analysis.key} result={analysis.result} origin={analysis.origin} content={analysis.content} onClose={reset} />
            ) : busy ? (
              <div className="empty-state" role="status">
                <span className="spinner large" />
                <h2>Đang phân tích…</h2>
                <p>Chưa có kết luận. Bạn khoan chuyển tiền trong lúc chờ nhé.</p>
              </div>
            ) : (
              <div className="empty-state">
                <ShieldCheck size={40} aria-hidden="true" />
                <h2>Chưa có gì cần xem lại.</h2>
                <p>Dán nội dung hoặc chọn một tình huống mẫu. Mình sẽ chỉ ra chi tiết cần để ý và gợi ý cách kiểm tra.</p>
                <p className="fine">ShieldMate không tự chuyển tiền hay nhắn tin thay bạn.</p>
              </div>
            )}
          </section>
        </div>

        <section id="about" className="card about" aria-labelledby="about-title">
          <h2 id="about-title">Cách hoạt động</h2>
          <ol className="steps">
            {steps.map(([title, detail, status]) => (
              <li key={title}><strong>{title}</strong><p>{detail}</p><span className="tag">{status}</span></li>
            ))}
          </ol>
          <p className="fine">Giới hạn: chưa đo precision, recall hay tỷ lệ cảnh báo sai trên bộ dữ liệu có nhãn. Không thấy dấu hiệu không có nghĩa là an toàn.</p>
        </section>
      </main>

      <footer className="footer">
        <p>Nhóm dự thi độc lập. Không phải dịch vụ chính thức của MoMo và chưa tích hợp với hệ thống MoMo.</p>
        <a href="#top">Lên đầu trang</a>
      </footer>
    </div>
  );
}

export default App;

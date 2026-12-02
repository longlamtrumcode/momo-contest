import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  FileText,
  Heart,
  Home,
  ImagePlus,
  Link2,
  LockKeyhole,
  QrCode,
  Receipt,
  ScanLine,
  Shield,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import ResultCard from './components/ResultCard.jsx';
import { demos } from './data/demos.js';
import { featured } from './data/featured.js';
import { analyzeContent, apiEnabled, buildRequest, normalizeAnalysis } from './lib/api.js';
import { prepareImage } from './lib/image.js';
import { joinOcr, recognizeImage } from './lib/ocr.js';
import { analyzeLocally } from './lib/rules.js';

const MAX_IMAGES = 8;
const MAX_TEXT = 5000; // server limit for one request
const MAX_DOCS = 4;

const demoIcons = { alert: AlertTriangle, link: Link2, qr: QrCode, shield: Shield, money: Banknote, heart: Heart, home: Home, receipt: Receipt };

const steps = [
  ['Nhập thứ bạn nhận được', 'Dán tin nhắn, đường link, chuỗi QR, hoặc chụp màn hình / biên lai.', 'Trên máy bạn'],
  ['Đọc chữ trong ảnh', 'Ảnh được đọc ngay trong trình duyệt (OCR) và mã QR được giải mã. Ảnh không rời khỏi máy.', 'Miễn phí, offline'],
  ['Quy tắc và kiểm tra cứng', 'Bộ quy tắc lừa đảo tiếng Việt, kiểm tra CRC/ngân hàng/người nhận của VietQR, tra link nếu có khóa.', apiEnabled ? 'Máy chủ + trình duyệt' : 'Trên trình duyệt'],
  ['Kết quả 3 lớp', 'Điểm rủi ro, câu thao túng được bôi đúng nguyên văn, và sự thật pháp lý có nguồn.', 'Minh bạch'],
  ['Việc cần làm ngay', 'Gọi người thân, câu hỏi thử đối phương, soạn đơn trình báo. ShieldMate không tự chuyển tiền hay nhắn tin.', 'Do bạn quyết định'],
];

function detectLiveInput(text, images, docs) {
  const s = text.trim();
  if (images.length) {
    const qr = images.some((im) => im.qrPayload);
    return {
      active: true,
      badge: qr ? 'Ảnh có mã QR thanh toán' : `${images.length} ảnh chụp màn hình / biên lai`,
      pipeline: qr ? 'Giải mã VietQR + đọc chữ trong ảnh ngay trên máy' : 'Đọc chữ trong ảnh ngay trên máy rồi kiểm tra quy tắc',
    };
  }
  if (docs.length) return { active: true, badge: `${docs.length} tệp văn bản`, pipeline: 'Kiểm tra nội dung tệp bằng bộ quy tắc' };
  if (!s) return { active: false, badge: 'Tự nhận diện thứ bạn dán vào', pipeline: 'Tin nhắn · đường link · chuỗi QR · ảnh chụp màn hình' };
  if (s.startsWith('000201')) return { active: true, badge: 'Chuỗi mã QR thanh toán (VietQR)', pipeline: 'Kiểm tra CRC-16, mã ngân hàng và nội dung ẩn' };
  if (/https?:\/\/|www\./i.test(s) && s.length < 180) return { active: true, badge: 'Đường link nghi vấn', pipeline: 'Kiểm tra mạo danh thương hiệu và danh sách đen' };
  return { active: true, badge: 'Tin nhắn / tình huống giao dịch', pipeline: 'Tìm dấu hiệu thao túng, giả danh, ép chuyển tiền' };
}

function App() {
  const [content, setContent] = useState('');
  const [analysis, setAnalysis] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [images, setImages] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [reading, setReading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const request = useRef(null);
  const resultRef = useRef(null);
  const imgInputRef = useRef(null);
  const docInputRef = useRef(null);

  const liveDetected = detectLiveInput(content, images, documents);

  const reset = () => {
    request.current?.abort();
    request.current = null;
    setBusy(false);
    setAnalysis(null);
    setError('');
  };

  const clearAttachments = () => {
    setImages([]);
    setDocuments([]);
    setReading(false);
    if (imgInputRef.current) imgInputRef.current.value = '';
    if (docInputRef.current) docInputRef.current.value = '';
  };

  useEffect(() => () => request.current?.abort(), []);

  useEffect(() => {
    if (analysis || busy) resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [analysis, busy]);

  const show = (result, origin, source, demoId) => setAnalysis({ result, origin, content: source, demoId, key: Date.now() });

  // OCR runs in the browser; a failure only means "no text from this photo", never a verdict.
  const readText = async (source) => {
    try {
      return (await recognizeImage(source)).text;
    } catch {
      return '';
    }
  };

  const addImageFiles = async (fileList) => {
    const files = Array.from(fileList || []).filter((f) => f.type?.startsWith('image/'));
    if (!files.length) return;
    reset();
    setReading(true);
    try {
      const slots = Math.max(0, MAX_IMAGES - images.length);
      const prepared = [];
      for (const file of files.slice(0, slots)) {
        const item = await prepareImage(file);
        prepared.push({ ...item, filename: file.name || `anh-${Date.now()}.jpg`, ocrText: await readText(item.preview) });
      }
      if (prepared.length) setImages((prev) => [...prev, ...prepared].slice(0, MAX_IMAGES));
    } catch (failure) {
      setError(failure.message);
    } finally {
      setReading(false);
      if (imgInputRef.current) imgInputRef.current.value = '';
    }
  };

  const addDocFiles = async (fileList) => {
    const files = Array.from(fileList || []).slice(0, Math.max(0, MAX_DOCS - documents.length));
    if (!files.length) return;
    reset();
    try {
      const loaded = [];
      for (const file of files) {
        const text = await file.text();
        if (text.trim()) loaded.push({ filename: file.name, content: text.slice(0, 8000) });
      }
      if (loaded.length) setDocuments((prev) => [...prev, ...loaded].slice(0, MAX_DOCS));
    } catch {
      setError('Không đọc được tệp văn bản. Hãy chọn tệp .txt, .log, .csv hoặc .eml.');
    } finally {
      if (docInputRef.current) docInputRef.current.value = '';
    }
  };

  const handlePaste = (event) => {
    const items = event.clipboardData?.items;
    if (!items) return;
    const pastedImages = [];
    for (const item of items) {
      if (item.type?.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) pastedImages.push(f);
      }
    }
    if (pastedImages.length) {
      event.preventDefault();
      addImageFiles(pastedImages);
    }
  };

  const handleDrop = (event) => {
    event.preventDefault();
    setDragging(false);
    const files = Array.from(event.dataTransfer?.files || []);
    const imgs = files.filter((f) => f.type?.startsWith('image/'));
    const docs = files.filter((f) => !f.type?.startsWith('image/') && /\.(txt|log|csv|eml|json)$/i.test(f.name));
    if (imgs.length) addImageFiles(imgs);
    if (docs.length) addDocFiles(docs);
  };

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

  // The typed text plus the words read from photos, kept inside the server's size limit.
  const withPhotoText = (source, list) => {
    const photos = joinOcr(list.map((im) => im.ocrText));
    return [source, photos.slice(0, Math.max(0, MAX_TEXT - source.length - 2))].filter(Boolean).join('\n\n');
  };

  const handleAnalyze = (event) => {
    event.preventDefault();
    const source = content.trim();
    reset();
    if (!source && !images.length && !documents.length) {
      return setError('Hãy dán tin nhắn, nhập STK/SĐT, dán ảnh (Ctrl+V) hoặc chọn tệp cần kiểm tra trước.');
    }
    const qrPayload = images.find((im) => im.qrPayload)?.qrPayload || (source.startsWith('000201') ? source : '');
    const text = withPhotoText(source, images);
    if (!text && !qrPayload && !documents.length) {
      return setError('Chưa đọc được chữ trong ảnh. Hãy thử ảnh rõ hơn, hoặc dán nội dung vào ô. Chưa có kết luận nào.');
    }
    if (apiEnabled) {
      return callApi(async () => buildRequest({ mode: 'auto', content: text, qrPayload, documents: documents.length ? documents : undefined }), text);
    }
    const mergedText = [text, ...documents.map((d) => `[Tệp ${d.filename}]\n${d.content}`)].filter(Boolean).join('\n\n');
    const local = analyzeLocally(mergedText, { qrPayload: qrPayload || undefined });
    return show(normalizeAnalysis(local), 'rules', mergedText);
  };

  const runFeatured = (item) => {
    reset();
    clearAttachments();
    setContent(item.content);
    callApi(async () => {
      if (!item.imageUrl) return buildRequest(item);
      const response = await fetch(item.imageUrl).catch(() => null);
      if (!response?.ok) throw new Error('Không tải được ảnh mẫu. Chưa có kết luận nào.');
      const photo = await prepareImage(await response.blob());
      const shown = { ...photo, filename: 'mau-bien-lai.png', ocrText: await readText(photo.preview) };
      setImages([shown]);
      return buildRequest({ ...item, content: withPhotoText(item.content, [shown]), qrPayload: photo.qrPayload });
    }, item.content, item.id);
  };

  const runDemo = (demo) => {
    reset();
    clearAttachments();
    setContent(demo.content);
    show(normalizeAnalysis(demo.result), 'demo', demo.content, demo.id);
  };

  return (
    <div className="site-frame">
      <header className="topbar">
        <a className="brand" href="#top" aria-label="ShieldMate, về đầu trang">
          <span className="brand-mark"><ShieldCheck size={22} /></span>
          <span>MoMo ShieldMate</span>
          <span className="brand-beta">DEMO</span>
        </a>
        <a className="top-link" href="#about">Cách hoạt động</a>
      </header>

      <main id="top">
        <section className="hero">
          <p className="eyebrow">Lá chắn trước khi chuyển tiền</p>
          <h1>Thấy gì đó hơi lạ? Mình cùng kiểm tra nhé.</h1>
          <p>Dán tin nhắn, đường link, mã QR hoặc <strong>chụp màn hình / biên lai</strong> (kéo thả hay Ctrl+V). Mọi thứ được kiểm tra ngay trên máy bạn, ShieldMate chỉ báo dấu hiệu, không tự chuyển tiền.</p>
        </section>

        <div className="workspace">
          <div className="left-column">
            <section className="card" aria-labelledby="input-title">
              <h2 id="input-title">Bạn vừa nhận được gì?</h2>

              <div className={`detect-banner ${liveDetected.active ? 'active' : ''}`}>
                <div className="detect-title"><Sparkles size={15} /> <strong>{liveDetected.badge}</strong></div>
                <span className="detect-sub">{liveDetected.pipeline}</span>
              </div>

              <form onSubmit={handleAnalyze}>
                <div
                  className={`smart-dropzone ${dragging ? 'dragging' : ''}`}
                  onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={handleDrop}
                >
                  <label className="sr-only" htmlFor="content-input">Nội dung cần kiểm tra</label>
                  <textarea
                    id="content-input"
                    value={content}
                    onPaste={handlePaste}
                    onChange={(event) => { reset(); setContent(event.target.value); }}
                    placeholder="Dán tin nhắn nghi vấn, đường link, chuỗi QR, hoặc kéo thả / Ctrl+V ảnh chụp màn hình vào đây…"
                    rows={5}
                    maxLength={5000}
                    spellCheck="false"
                  />

                  {(images.length > 0 || documents.length > 0) && (
                    <div className="attach-strip">
                      {images.map((im, idx) => (
                        <div key={`${idx}-${im.filename}`} className="attach-thumb">
                          <img src={im.preview} alt={`Ảnh #${idx + 1}`} />
                          <span>Ảnh #{idx + 1}{im.qrPayload ? ' · QR' : ''}</span>
                          <button
                            type="button"
                            aria-label={`Xóa ảnh ${idx + 1}`}
                            onClick={() => { reset(); setImages((prev) => prev.filter((_, i) => i !== idx)); }}
                          >
                            <X size={13} />
                          </button>
                        </div>
                      ))}
                      {documents.map((doc, idx) => (
                        <div key={`${idx}-${doc.filename}`} className="attach-doc">
                          <FileText size={14} />
                          <span>{doc.filename}</span>
                          <button
                            type="button"
                            aria-label={`Xóa tệp ${doc.filename}`}
                            onClick={() => { reset(); setDocuments((prev) => prev.filter((_, i) => i !== idx)); }}
                          >
                            <X size={13} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="attach-toolbar">
                    <input
                      ref={imgInputRef}
                      type="file"
                      accept="image/*"
                      multiple
                      className="sr-only"
                      id="multi-image-input"
                      onChange={(e) => addImageFiles(e.target.files)}
                    />
                    <label htmlFor="multi-image-input" className="tool-chip">
                      <ImagePlus size={15} /> Thêm ảnh ({images.length}/{MAX_IMAGES})
                    </label>

                    <input
                      ref={docInputRef}
                      type="file"
                      accept=".txt,.log,.csv,.eml,.json"
                      multiple
                      className="sr-only"
                      id="doc-file-input"
                      onChange={(e) => addDocFiles(e.target.files)}
                    />
                    <label htmlFor="doc-file-input" className="tool-chip">
                      <FileText size={15} /> Đính kèm .txt/.log
                    </label>
                    {reading && <span className="fine" role="status">Đang đọc chữ trong ảnh (lần đầu mất vài giây)…</span>}
                  </div>
                </div>

                <div className="input-footnote">
                  <span><LockKeyhole size={14} /> Nhớ che OTP, mật khẩu. Mẹo: nhấn <strong>Ctrl+V</strong> để dán ảnh chụp màn hình.</span>
                  <span>{content.length}/5000</span>
                </div>

                <div className="form-actions">
                  <button className="quiet-button" type="button" onClick={() => { reset(); clearAttachments(); setContent(''); }} disabled={!content && !images.length && !documents.length && !analysis && !busy}>
                    <X size={16} /> Xóa
                  </button>
                  <button className="primary-button" type="submit" disabled={busy || reading}>
                    {busy ? <span className="spinner" /> : <ScanLine size={18} />}
                    {busy ? 'Đang kiểm tra…' : 'Kiểm tra giúp mình'}
                  </button>
                </div>
              </form>
              {error && <p className="notice" role="alert">{error}</p>}
              <p className="privacy-note">
                <Shield size={15} />
                <span>{apiEnabled
                  ? 'Chữ trong ảnh được đọc ngay trên máy bạn; ảnh không được gửi đi. Chỉ phần chữ bạn dán hoặc đọc ra từ ảnh được gửi tới máy chủ của nhóm để kiểm tra bằng quy tắc, không lưu lại.'
                  : 'Nội dung và ảnh được kiểm tra ngay trên trình duyệt, không gửi đi đâu và không lưu lại.'}</span>
              </p>
            </section>

            <div className="demo-column">
              <section aria-labelledby="live-title">
                <h2 id="live-title">Demo 1-Click</h2>
                {!apiEnabled && <p className="fine">Bản build này chưa bật API nên 4 demo gọi máy chủ tạm tắt.</p>}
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
                <h2>Đang kiểm tra…</h2>
                <p>Chưa có kết luận. Bạn khoan chuyển tiền trong lúc chờ nhé.</p>
              </div>
            ) : (
              <div className="empty-state">
                <ShieldCheck size={40} aria-hidden="true" />
                <h2>Chưa có gì cần xem lại.</h2>
                <p>Dán bất kỳ đoạn chat, STK/SĐT, đường link hay chùm ảnh nào — kể cả kịch bản lừa đảo mới tinh chưa từng gặp.</p>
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
          <p className="fine">Lưu ý: Kết quả mang tính hỗ trợ cảnh báo nhanh trước giao dịch. Không thấy dấu hiệu không đồng nghĩa an toàn 100% — luôn xác minh độc lập khi chuyển tiền lớn.</p>
        </section>
      </main>

      <footer className="footer">
        <p>Nhóm dự thi độc lập MoMo Tech Contest 2026. Không phải dịch vụ chính thức của MoMo và chưa tích hợp với hệ thống lõi MoMo.</p>
        <a href="#top">Lên đầu trang</a>
      </footer>
    </div>
  );
}

export default App;

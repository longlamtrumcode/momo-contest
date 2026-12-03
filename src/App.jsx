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
  ['Đưa nội dung vào', 'Dán tin nhắn, đường link, STK/SĐT, mã QR hoặc kéo thả / Ctrl+V ảnh chụp màn hình, biên lai.', 'Trên máy bạn'],
  ['Đọc ảnh & giải mã QR', 'Ảnh được đọc chữ (OCR) và giải mã VietQR trực tiếp trong trình duyệt. Ảnh gốc không rời khỏi máy.', '0đ · Offline'],
  ['Kiểm tra đa tầng', 'Quy tắc lừa đảo VN, nhận diện tên miền giả mạo, kiểm tra biên lai, đối sánh bộ nhớ thủ đoạn & mã độc.', apiEnabled ? 'Máy chủ + Trình duyệt' : 'Trên trình duyệt'],
  ['Giải thích 3 lớp', 'Mức rủi ro, bôi sáng nguyên văn câu thao túng và dẫn nguồn sự thật pháp lý đã kiểm chứng.', 'Minh bạch'],
  ['Hành động an toàn', 'Gợi ý việc làm ngay, gọi người thân, câu hỏi kiểm chứng và soạn sẵn đơn trình báo khi cần.', 'Do bạn quyết định'],
];

function detectLiveInput(text, images, docs) {
  const s = text.trim();
  if (images.length) {
    const qr = images.some((im) => im.qrPayload);
    const readCount = images.filter((im) => im.ocrText?.trim()).length;
    return {
      active: true,
      isQr: qr,
      badge: qr ? 'Ảnh có mã QR thanh toán' : `${images.length} ảnh chụp màn hình / biên lai`,
      pipeline: qr
        ? 'Giải mã VietQR + đọc chữ trong ảnh ngay trên máy'
        : `Đọc chữ trực tiếp trên máy (${readCount}/${images.length} ảnh có chữ) rồi phân tích rủi ro`,
    };
  }
  if (docs.length) {
    return { active: true, isQr: false, badge: `${docs.length} tệp văn bản đính kèm`, pipeline: 'Quét nội dung tệp, dấu hiệu lừa đảo và lệnh đáng ngờ' };
  }
  if (!s) {
    return { active: false, isQr: false, badge: 'Tự nhận diện thứ bạn dán vào', pipeline: 'Tin nhắn · Đường link · Mã QR · STK/SĐT · Ảnh chụp màn hình' };
  }
  if (s.startsWith('000201')) {
    return { active: true, isQr: true, badge: 'Chuỗi mã QR thanh toán (VietQR)', pipeline: 'Kiểm tra mã toàn vẹn CRC-16, ngân hàng, người nhận và nội dung ẩn' };
  }
  if (/^(?:https?:\/\/|www\.)\S+$/i.test(s) || (/https?:\/\/|www\./i.test(s) && s.length < 180)) {
    return { active: true, isQr: false, badge: 'Đường link nghi vấn', pipeline: 'Kiểm tra tên miền giả mạo thương hiệu, dịch vụ bị lợi dụng và danh sách đen' };
  }
  if (/^(?:\+?84|0)?[\d\s.\-]{8,19}$/.test(s) && s.replace(/\D/g, '').length >= 8) {
    return { active: true, isQr: false, badge: 'Số tài khoản / Số điện thoại', pipeline: 'Trích xuất định danh và tạo nút đối chiếu nhanh trên nguồn công khai' };
  }
  if (/(?:\b(?:powershell|cmd\.exe|curl|wget|bash\s+-c)\b|union\s+select|\.\.\/\.\.\/|eyJ[A-Za-z0-9_-]{8,}\.)/i.test(s)) {
    return { active: true, isQr: false, badge: 'Đoạn lệnh / Nhật ký kỹ thuật', pipeline: 'Quét mã độc ClickFix, SQLi, SSRF, LFI và chuỗi ẩn Base64' };
  }
  return { active: true, isQr: false, badge: 'Tin nhắn / Tình huống giao dịch', pipeline: 'Tìm câu thao túng, đối chiếu thủ đoạn lừa đảo và dự đoán bẫy tiếp theo' };
}

function App() {
  const [content, setContent] = useState('');
  const [expected, setExpected] = useState({ account: '', name: '' });
  const [analysis, setAnalysis] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [images, setImages] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [reading, setReading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [demoTab, setDemoTab] = useState(apiEnabled ? 'live' : 'sim');
  const request = useRef(null);
  const resultRef = useRef(null);
  const imgInputRef = useRef(null);
  const docInputRef = useRef(null);

  const liveDetected = detectLiveInput(content, images, documents);
  const extractedPhotoText = joinOcr(images.map((im) => im.ocrText));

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
    setExpected({ account: '', name: '' });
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
  const readText = async (blob) => {
    try {
      return { ocrText: (await recognizeImage(blob)).text, ocrFailed: false };
    } catch {
      return { ocrText: '', ocrFailed: true };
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
        prepared.push({ ...item, filename: file.name || `anh-${Date.now()}.jpg`, ...(await readText(file)) });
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
      return setError('Hãy dán tin nhắn, đường link, STK/SĐT, dán ảnh (Ctrl+V) hoặc chọn tệp cần kiểm tra trước.');
    }
    const qrPayload = images.find((im) => im.qrPayload)?.qrPayload || (source.startsWith('000201') ? source : '');
    const text = withPhotoText(source, images);
    if (!text && !qrPayload && !documents.length) {
      return setError('Chưa đọc được chữ trong ảnh. Hãy thử ảnh rõ hơn, hoặc gõ/dán nội dung vào ô. Chưa có kết luận nào.');
    }
    const hasExpected = expected.account.trim() || expected.name.trim();
    if (apiEnabled) {
      return callApi(
        async () => buildRequest({
          mode: 'auto',
          content: text,
          qrPayload,
          expected: qrPayload && hasExpected ? expected : undefined,
          documents: documents.length ? documents : undefined,
        }),
        text,
      );
    }
    const mergedText = [text, ...documents.map((d) => `[Tệp ${d.filename}]\n${d.content}`)].filter(Boolean).join('\n\n');
    const local = analyzeLocally(mergedText, { qrPayload: qrPayload || undefined, expected: qrPayload && hasExpected ? expected : undefined });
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
      const blob = await response.blob();
      const photo = await prepareImage(blob);
      const shown = { ...photo, filename: 'mau-bien-lai.png', ...(await readText(blob)) };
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
          <p className="eyebrow">Lá chắn cảnh báo sớm trước khi chuyển tiền</p>
          <h1>Thấy gì đó hơi lạ? Kiểm tra nhanh trong vài giây.</h1>
          <p>Dán tin nhắn, đường link, mã QR, STK/SĐT hoặc <strong>ảnh chụp màn hình / biên lai</strong> (kéo thả hoặc Ctrl+V). ShieldMate chỉ ra dấu hiệu bất thường, việc nên làm ngay và không bao giờ tự chuyển tiền.</p>
        </section>

        <div className="workspace">
          <div className="left-column">
            <section className="card" aria-labelledby="input-title">
              <h2 id="input-title">1. Nhập hoặc dán thứ bạn vừa nhận</h2>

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
                    placeholder="Dán đoạn chat nghi vấn, đường link, chuỗi VietQR, STK/SĐT hoặc kéo thả / Ctrl+V ảnh chụp màn hình vào đây…"
                    rows={5}
                    maxLength={5000}
                    spellCheck="false"
                  />

                  {(images.length > 0 || documents.length > 0) && (
                    <div className="attach-strip">
                      {images.map((im, idx) => (
                        <div key={`${idx}-${im.filename}`} className="attach-thumb">
                          <img src={im.preview} alt={`Ảnh #${idx + 1}`} />
                          <div className="attach-meta">
                            <span>Ảnh #{idx + 1}{im.qrPayload ? ' · QR' : ''}</span>
                            <small>{im.ocrFailed ? 'Không chạy được bộ đọc chữ, hãy thử lại' : im.ocrText?.trim() ? `Đã đọc ${im.ocrText.trim().length} ký tự` : 'Chưa thấy chữ'}</small>
                          </div>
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

                {extractedPhotoText && (
                  <details className="ocr-preview">
                    <summary>Xem phần chữ vừa đọc từ ảnh trên máy bạn</summary>
                    <pre>{extractedPhotoText}</pre>
                  </details>
                )}

                {liveDetected.isQr && (
                  <details className="qr-verify-toggle">
                    <summary>Đối chiếu người nhận bạn dự định chuyển (tùy chọn — phát hiện QR dán đè)</summary>
                    <fieldset className="recipient">
                      <legend className="sr-only">Thông tin người nhận dự kiến</legend>
                      <label>
                        Số tài khoản dự kiến
                        <input
                          type="text"
                          value={expected.account}
                          onChange={(e) => { reset(); setExpected((prev) => ({ ...prev, account: e.target.value })); }}
                          placeholder="Ví dụ: 0123456789"
                        />
                      </label>
                      <label>
                        Tên người nhận / quán
                        <input
                          type="text"
                          value={expected.name}
                          onChange={(e) => { reset(); setExpected((prev) => ({ ...prev, name: e.target.value })); }}
                          placeholder="Ví dụ: NGUYEN VAN A"
                        />
                      </label>
                    </fieldset>
                  </details>
                )}

                <div className="input-footnote">
                  <span><LockKeyhole size={14} /> Nhớ che OTP, mật khẩu. Mẹo: nhấn <strong>Ctrl+V</strong> để dán nhanh ảnh chụp màn hình.</span>
                  <span>{content.length}/5000</span>
                </div>

                <div className="form-actions">
                  <button className="quiet-button" type="button" onClick={() => { reset(); clearAttachments(); setContent(''); }} disabled={!content && !images.length && !documents.length && !analysis && !busy}>
                    <X size={16} /> Xóa hết
                  </button>
                  <button className="primary-button" type="submit" disabled={busy || reading}>
                    {busy ? <span className="spinner" /> : <ScanLine size={18} />}
                    {busy ? 'Đang kiểm tra…' : 'Kiểm tra ngay'}
                  </button>
                </div>
              </form>
              {error && <p className="notice" role="alert">{error}</p>}
              <p className="privacy-note">
                <Shield size={15} />
                <span>{apiEnabled
                  ? 'Ảnh được đọc chữ trực tiếp trên máy bạn và không gửi đi. Chỉ phần chữ cần kiểm tra được gửi tới máy chủ để phân tích, không lưu lại.'
                  : 'Nội dung và ảnh được kiểm tra hoàn toàn trên trình duyệt của bạn, không gửi đi đâu và không lưu lại.'}</span>
              </p>
            </section>

            <section className="card demo-card-wrap" aria-labelledby="demo-switcher-title">
              <div className="demo-header">
                <h2 id="demo-switcher-title">Hoặc bấm thử tình huống mẫu</h2>
                <div className="demo-tabs" role="tablist" aria-label="Loại tình huống mẫu">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={demoTab === 'live'}
                    onClick={() => setDemoTab('live')}
                  >
                    Thử trực tiếp ({featured.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={demoTab === 'sim'}
                    onClick={() => setDemoTab('sim')}
                  >
                    Tình huống minh họa ({demos.length})
                  </button>
                </div>
              </div>

              {demoTab === 'live' ? (
                <>
                  <p className="demo-desc">
                    {apiEnabled
                      ? 'Gửi dữ liệu mẫu thật qua toàn bộ pipeline kiểm tra của máy chủ (quy tắc, VietQR, OCR ảnh, chống bẫy AI).'
                      : 'Bản build hiện tại chạy offline không có API nên 4 tình huống gọi máy chủ tạm khóa — bạn chuyển sang tab Tình huống minh họa hoặc dán trực tiếp nội dung vào ô trên nhé.'}
                  </p>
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
                </>
              ) : (
                <>
                  <p className="demo-desc">8 kịch bản lừa đảo phổ biến tại Việt Nam được tổng hợp sẵn để bạn xem nhanh cách ShieldMate giải thích và hướng dẫn ứng phó.</p>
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
                </>
              )}
            </section>
          </div>

          <section ref={resultRef} className="card result-card" aria-label="Kết quả kiểm tra">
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
                <ShieldCheck size={42} aria-hidden="true" />
                <h2>Kết quả sẽ hiện rõ ràng tại đây</h2>
                <p>Mỗi lần kiểm tra sẽ trả lời ngay 3 câu hỏi quan trọng nhất:</p>
                <ol className="empty-guide">
                  <li><strong>Có nguy hiểm không &amp; cần làm gì ngay?</strong></li>
                  <li><strong>Vì sao cảnh báo?</strong> (bôi đúng câu thao túng, lỗi biên lai, tên miền giả, sự thật pháp lý)</li>
                  <li><strong>Bẫy tiếp theo là gì &amp; hỏi câu nào để vạch mặt?</strong></li>
                </ol>
                <p className="fine">ShieldMate không tự chuyển tiền hay nhắn tin thay bạn.</p>
              </div>
            )}
          </section>
        </div>

        <section id="about" className="card about" aria-labelledby="about-title">
          <h2 id="about-title">ShieldMate hoạt động như thế nào?</h2>
          <ol className="steps">
            {steps.map(([title, detail, status]) => (
              <li key={title}><strong>{title}</strong><p>{detail}</p><span className="tag">{status}</span></li>
            ))}
          </ol>
          <p className="fine">Lưu ý: Kết quả mang tính hỗ trợ cảnh báo nhanh trước giao dịch. Không thấy dấu hiệu không đồng nghĩa an toàn 100% — luôn xác minh độc lập qua kênh chính thức khi chuyển tiền lớn.</p>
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

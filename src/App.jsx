import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  Check,
  Clipboard,
  Eye,
  FileSearch,
  HeartHandshake,
  Link2,
  LockKeyhole,
  MessageSquareText,
  QrCode,
  Radio,
  ScanLine,
  Shield,
  ShieldCheck,
  Share2,
  X,
} from 'lucide-react';
import { demos } from './data/demos.js';
import { analyzeContent } from './lib/api.js';

const inputModes = [
  { id: 'message', label: 'Tin nhắn', icon: MessageSquareText },
  { id: 'url', label: 'Đường link', icon: Link2 },
  { id: 'qr', label: 'QR mẫu', icon: QrCode },
];

const levelCopy = {
  critical: { label: 'Rất cao', className: 'critical' },
  high: { label: 'Cao', className: 'high' },
  medium: { label: 'Cần chú ý', className: 'medium' },
  low: { label: 'Thấp', className: 'low' },
};

function DemoIcon({ name }) {
  const Icon = name === 'link' ? Link2 : name === 'qr' ? QrCode : name === 'shield' ? Shield : AlertTriangle;
  return <Icon size={17} strokeWidth={1.9} aria-hidden="true" />;
}

function App() {
  const [mode, setMode] = useState('message');
  const [content, setContent] = useState('');
  const [result, setResult] = useState(null);
  const [origin, setOrigin] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [shareState, setShareState] = useState('');

  const currentMode = useMemo(() => inputModes.find((item) => item.id === mode) ?? inputModes[0], [mode]);
  const risk = result ? (levelCopy[result.risk_level] ?? levelCopy.medium) : null;

  const handleAnalyze = async (event) => {
    event.preventDefault();
    if (!content.trim()) {
      setNotice('Nhập nội dung cần kiểm tra trước.');
      return;
    }
    if (!import.meta.env.VITE_API_BASE_URL) {
      setNotice('Tính năng kiểm tra nội dung thật chưa bật. Bạn thử một tình huống mẫu bên dưới nhé.');
      return;
    }
    setBusy(true);
    setNotice('');
    setShareState('');
    try {
      const analysis = await analyzeContent({ content: content.trim(), mode });
      setResult(analysis);
      setOrigin('api');
    } catch (error) {
      setResult(null);
      setNotice(error.message || 'Chưa kết nối được máy chủ phân tích.');
    } finally {
      setBusy(false);
    }
  };

  const runDemo = (demo) => {
    setMode(demo.mode);
    setContent(demo.content);
    setResult(demo.result);
    setOrigin('demo');
    setNotice('Kịch bản mô phỏng — không gửi nội dung lên máy chủ.');
    setShareState('');
    window.setTimeout(() => document.querySelector('#result-card')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 20);
  };

  const shareWithTrustedPerson = async () => {
    const message = result?.trusted_contact_message || 'Bạn xem giúp mình nội dung này với nhé. Mình muốn xác minh qua kênh chính thức trước khi làm theo.';
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Mình cùng kiểm tra nhé', text: message });
        setShareState('Đã mở chức năng chia sẻ của thiết bị.');
        return;
      }
      await navigator.clipboard.writeText(message);
      setShareState('Đã sao chép lời nhắn để bạn tự gửi.');
    } catch (error) {
      if (error?.name !== 'AbortError') setShareState('Chưa chia sẻ được. Bạn có thể tự sao chép lời nhắn nhé.');
    }
  };

  const clearResult = () => {
    setResult(null);
    setOrigin('');
    setNotice('');
    setShareState('');
  };

  return (
    <div className="site-frame">
      <header className="topbar">
        <a className="brand" href="#top" aria-label="ShieldMate, về đầu trang">
          <span className="brand-mark"><ShieldCheck size={22} strokeWidth={2.2} /></span>
          <span className="brand-word">Shield<span>Mate</span></span>
          <span className="brand-beta">DEMO</span>
        </a>
        <div className="topbar-right">
          <span className="privacy-pill"><LockKeyhole size={14} /> Bản thử nghiệm · không lưu lịch sử</span>
          <a className="contest-link" href="#about">Về ShieldMate <ArrowRight size={14} /></a>
        </div>
      </header>

      <main id="top">
        <section className="hero-row">
          <div className="hero-copy">
            <div className="eyebrow"><span className="eyebrow-dot" /> Mình cùng xem trước khi chuyển tiền</div>
            <h1>Thấy gì đó hơi lạ?<br className="desktop-break" /> Mình cùng xem nhé.</h1>
            <p>Nhận được tin nhắn, đường link hay mã QR khiến bạn băn khoăn? Chọn một tình huống mẫu để xem những dấu hiệu cần để ý. Bản thử nghiệm chưa kiểm tra được nội dung thật.</p>
          </div>
          <aside className="hero-side-note">
            <span className="side-note-icon"><ShieldCheck size={18} /></span>
            <span>
              <strong>Không cần vội đâu.</strong>
              <span>Dừng lại một chút, hỏi người bạn tin tưởng rồi hãy quyết định.</span>
            </span>
          </aside>
        </section>

        <div className="workspace-grid" aria-label="Công cụ kiểm tra nội dung">
          <div className="left-column">
            <section className="card input-card">
              <div className="section-heading">
                <div>
                  <div className="section-kicker">Mình cùng kiểm tra</div>
                  <h2>Bạn vừa nhận được gì?</h2>
                </div>
                <span className="local-chip"><Radio size={13} /> Bản thử nghiệm</span>
              </div>
              <div className="input-tabs" role="tablist" aria-label="Loại nội dung">
                {inputModes.map(({ id, label, icon: Icon }) => (
                  <button
                    className={`input-tab ${mode === id ? 'selected' : ''}`}
                    type="button"
                    role="tab"
                    aria-selected={mode === id}
                    key={id}
                    onClick={() => { setMode(id); setNotice(''); }}
                  ><Icon size={16} />{label}</button>
                ))}
              </div>
              <form onSubmit={handleAnalyze}>
                <label className="sr-only" htmlFor="content-input">{currentMode.label} cần kiểm tra</label>
                <textarea
                  id="content-input"
                  value={content}
                  onChange={(event) => { setContent(event.target.value); setNotice(''); }}
                  placeholder={mode === 'qr'
                    ? 'Dán nội dung QR hoặc thông tin tài khoản bạn muốn đối chiếu…'
                    : mode === 'url'
                      ? 'Dán đường link khiến bạn thấy không yên tâm…'
                      : 'Dán tin nhắn bạn vừa nhận ở đây…'}
                  rows={6}
                  maxLength={5000}
                  spellCheck="false"
                />
                <div className="input-footnote">
                  <span><LockKeyhole size={13} /> Nhớ che OTP, mật khẩu và thông tin cá nhân.</span>
                  <span>{content.length}/5.000</span>
                </div>
                <div className="form-actions">
                  <button className="quiet-button" type="button" onClick={() => { setContent(''); clearResult(); }} disabled={!content && !result}>
                    <X size={15} /> Xóa
                  </button>
                  <button className="primary-button" type="submit" disabled={busy}>
                    {busy ? <span className="spinner" /> : <ScanLine size={17} />}
                    {busy ? 'Đợi mình một chút…' : 'Kiểm tra giúp mình'}
                    {!busy && <ArrowRight size={16} />}
                  </button>
                </div>
              </form>
              {notice && <div className={`notice ${notice.startsWith('Kịch bản mô phỏng') ? 'notice-demo' : ''}`} role="status">{notice}</div>}
              <div className="privacy-note"><Shield size={15} /><span>Nội dung bạn nhập vẫn ở trên trình duyệt. Chức năng kiểm tra trực tiếp chưa bật; thử một trong 4 tình huống mẫu bên dưới nhé.</span></div>
            </section>

            <section className="demo-section" aria-labelledby="demo-title">
              <div className="demo-heading">
                <div><div className="section-kicker">Để bạn xem thử</div><h2 id="demo-title">Chọn một tình huống quen thuộc</h2></div>
                <span className="demo-count">4 tình huống</span>
              </div>
              <div className="demo-grid">
                {demos.map((demo, index) => (
                  <button key={demo.id} className={`demo-card ${origin === 'demo' && result === demo.result ? 'demo-active' : ''}`} type="button" onClick={() => runDemo(demo)}>
                    <span className={`demo-icon demo-icon-${demo.icon}`}><DemoIcon name={demo.icon} /></span>
                    <span className="demo-text"><strong>{demo.title}</strong><small>{demo.caption}</small></span>
                    <span className="demo-number">0{index + 1}</span>
                    <ArrowRight className="demo-arrow" size={15} />
                  </button>
                ))}
              </div>
            </section>
          </div>

          <section id="result-card" className={`card result-card ${result ? `result-${risk.className}` : 'result-empty'}`} aria-live="polite">
            {!result ? (
              <div className="empty-state">
                <div className="empty-art">
                  <span className="art-ring art-ring-one" /><span className="art-ring art-ring-two" />
                  <span className="art-shield"><HeartHandshake size={35} strokeWidth={1.7} /></span>
                  <span className="art-spark art-spark-one"><Check size={15} /></span>
                  <span className="art-spark art-spark-two"><Check size={13} /></span>
                </div>
                <span className="section-kicker">Mình sẽ ghi chú ở đây</span>
                <h2>Chưa có gì cần xem lại.</h2>
                <p>Dán nội dung bên trái hoặc chọn một mẫu. Mình sẽ chỉ rõ chi tiết cần để ý và gợi ý cách kiểm tra.</p>
                <button className="text-button" type="button" onClick={() => runDemo(demos[0])}>Xem thử một mẫu nhé <ArrowRight size={15} /></button>
                <div className="empty-foot"><span><Check size={13} /> Không tự chuyển tiền</span><span><Eye size={13} /> Bạn tự quyết định</span></div>
              </div>
            ) : (
              <div className="result-content">
                <div className="result-topline">
                  <div className="section-kicker">Cùng xem lại nội dung</div>
                  <button className="icon-button" type="button" onClick={clearResult} aria-label="Đóng kết quả"><X size={17} /></button>
                </div>
                <div className="risk-overview">
                  <div className={`risk-emblem ${risk.className}`}><AlertTriangle size={20} /></div>
                  <div className="risk-title"><span className={`risk-label ${risk.className}`}>{risk.label === 'Rất cao' ? 'Nên dừng lại' : risk.label === 'Cao' ? 'Có vài điểm đáng ngờ' : risk.label === 'Cần chú ý' ? 'Nên kiểm tra thêm' : 'Chưa thấy dấu hiệu rõ'}</span><h2>{result.headline}</h2></div>
                </div>
                <p className="result-summary">{result.summary}</p>

                {!!result.evidence?.length && <div className="evidence-block">
                  <div className="subsection-title"><FileSearch size={16} /><h3>Điều gì làm mình chú ý?</h3><span>{result.evidence.length}</span></div>
                  <div className="evidence-list">
                    {result.evidence.slice(0, 4).map((item, index) => (
                      <div className="evidence-item" key={`${item.quote}-${index}`}>
                        <div className="quote-mark">“</div>
                        <div><blockquote>{item.quote}</blockquote>{item.signal && <p>{item.signal}</p>}</div>
                      </div>
                    ))}
                  </div>
                </div>}

                {!!result.recommendations?.length && <div className="actions-block">
                  <div className="subsection-title"><ShieldCheck size={16} /><h3>Bạn có thể làm gì tiếp theo?</h3></div>
                  <ol className="recommendation-list">
                    {result.recommendations.slice(0, 3).map((item, index) => <li key={item}><span>{String(index + 1).padStart(2, '0')}</span><p>{item}</p></li>)}
                  </ol>
                </div>}

                <button className="share-card-button" type="button" onClick={shareWithTrustedPerson}>
                  <span className="share-icon"><Share2 size={17} /></span>
                  <span><strong>Nhờ người thân xem cùng</strong><small>Chia sẻ lời nhắn khi bạn muốn</small></span>
                  <ArrowRight size={16} />
                </button>
                {shareState && <div className="share-status" role="status"><Clipboard size={13} />{shareState}</div>}
                <div className="result-disclaimer"><AlertTriangle size={14} /><span>Đây chỉ là gợi ý từ bản thử nghiệm. Nếu còn phân vân, hãy kiểm tra với người bạn tin tưởng hoặc liên hệ đơn vị qua kênh chính thức.</span></div>
              </div>
            )}
          </section>
        </div>

        <section id="about" className="principles-row">
          <div className="principles-intro">
            <div className="section-kicker">Điều bọn mình tin</div>
            <h2>Một lời nhắc nhỏ có thể giúp mình bình tĩnh hơn.</h2>
          </div>
          <article className="principle">
            <span className="principle-icon green"><FileSearch size={16} /></span>
            <div><strong>Nói rõ vì sao</strong><p>Chỉ ra câu chữ khiến mình chú ý, để bạn tự xem lại ngữ cảnh.</p></div>
          </article>
          <article className="principle">
            <span className="principle-icon amber"><ShieldCheck size={16} /></span>
            <div><strong>Kiểm tra thêm một lần</strong><p>Đối chiếu qua ứng dụng, website hoặc số liên hệ chính thức.</p></div>
          </article>
          <article className="principle">
            <span className="principle-icon blue"><LockKeyhole size={16} /></span>
            <div><strong>Quyết định là của bạn</strong><p>ShieldMate không chuyển tiền hay nhắn tin thay bạn.</p></div>
          </article>
        </section>
      </main>

      <footer className="footer">
        <div className="footer-brand"><span className="footer-mark"><ShieldCheck size={17} /></span><span>ShieldMate</span></div>
        <p>Bọn mình là nhóm dự thi độc lập, không phải dịch vụ chính thức của MoMo.</p>
        <a href="#top">Lên đầu trang <ArrowDownRight size={14} /></a>
      </footer>
    </div>
  );
}

export default App;


import { useEffect, useRef, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  BookOpen,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  HelpCircle,
  Newspaper,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { levels, osintStatuses } from '../lib/risk.js';
import { buildReport } from '../lib/report.js';
import { reportChannels } from '../data/sources.js';
import { FactsLayer, ManipulationLayer } from './Layers.jsx';
import FamilyHelp from './FamilyHelp.jsx';
import { showExtras } from '../config.js';
import EmergencyCopilot from '../extras/EmergencyCopilot.jsx';
import TracePanel from './TracePanel.jsx';

// A plain-language verdict for every level. "Safe" is never one of them.
const CONCLUSIONS = {
  critical: 'Rất nhiều khả năng đây là lừa đảo. Dừng lại: đừng chuyển tiền, đừng bấm link, đừng đọc mã OTP.',
  high: 'Có nhiều dấu hiệu lừa đảo. Đừng chuyển tiền cho đến khi bạn xác minh qua kênh chính thức.',
  medium: 'Có dấu hiệu đáng ngờ. Chưa chắc là lừa đảo, nhưng hãy xác minh trước khi làm theo yêu cầu.',
  low: 'Chưa thấy dấu hiệu lừa đảo rõ ràng. Điều này không có nghĩa là an toàn. Hãy tự hỏi:',
  unknown: 'ShieldMate chưa thấy dấu hiệu lừa đảo nào trong nội dung này, nhưng không thể khẳng định là an toàn. Hãy tự hỏi:',
};

const MODE_LABELS = {
  multi_image: 'Phân tích gộp nhiều ảnh',
  image: 'Ảnh / biên lai (chữ đọc bằng OCR)',
  identifier_lookup: 'Tra cứu STK / SĐT',
  cyber_log: 'Nhật ký kỹ thuật',
  qr: 'Kiểm tra mã QR thanh toán',
  url: 'Kiểm tra đường link',
  message: 'Phân tích tin nhắn',
};

const KIND_LABELS = {
  STK_NGAN_HANG: 'Số tài khoản',
  SO_DIEN_THOAI: 'Số điện thoại',
  FACEBOOK_UID: 'Facebook UID',
  FACEBOOK_PAGE: 'Fanpage Facebook',
  EMAIL: 'Email',
  TEN_MIEN_URL: 'Tên miền',
  MA_BAM_SHA256: 'Mã băm SHA-256',
};

const originLabels = {
  demo: 'Kịch bản mô phỏng',
  rules: 'Kiểm tra trên trình duyệt · 0đ API',
  api: 'Máy chủ phân tích',
};

const fallbackShare = 'Bạn xem giúp mình nội dung này với nhé. Mình muốn xác minh qua kênh chính thức trước khi làm theo.';

async function copy(value) {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    return false;
  }
}

function QrDetails({ qr }) {
  const amount = qr.amount && Number.isFinite(Number(qr.amount)) ? Number(qr.amount).toLocaleString('vi-VN') : qr.amount;
  const rows = [
    ['Ngân hàng', qr.bin && `${qr.bank || 'Không có trong danh sách'} (BIN ${qr.bin})`],
    ['Số tài khoản / thẻ', qr.account],
    ['Tên ghi trong mã', qr.name || 'Không có. Xem tên trong app ngân hàng.'],
    ['Số tiền', amount ? `${amount} ${qr.currency}` : 'Không cố định'],
    ['Nội dung', qr.memo],
    ['Mã hóa đơn', qr.bill],
    ['Loại mã', [qr.service, qr.reusable ? 'mã dùng nhiều lần' : ''].filter(Boolean).join(', ')],
    ['Kiểm tra toàn vẹn (CRC)', qr.crcValid ? 'Khớp (không tự xác nhận danh tính người nhận)' : 'KHÔNG khớp — mã có dấu hiệu bị sửa'],
  ].filter(([, value]) => value);

  return (
    <div className="qr-details">
      <h4>Thông tin đọc được từ mã QR</h4>
      {!qr.vietqr && <p className="fine">Không tìm thấy thông tin tài khoản theo định dạng VietQR.</p>}
      <dl>{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    </div>
  );
}

const NEWS_STATUS_META = {
  official_confirmed: { label: 'Báo chí & .gov.vn xác nhận chủ trương có thật', tone: 'gov' },
  official_with_scam_warning: { label: 'Chủ trương có thật · Nhưng có cảnh báo giả mạo', tone: 'mixed' },
  scam_warning_confirmed: { label: 'Báo chí cảnh báo thủ đoạn lừa đảo', tone: 'scam' },
  unverified: { label: 'Chưa thấy tin tức khớp trên báo chí chính thống', tone: 'neutral' },
};

function NewsVerificationBox({ news }) {
  if (!news || news.status === 'not_run' || (!news.articles?.length && news.status === 'unverified')) return null;
  const meta = NEWS_STATUS_META[news.status] || NEWS_STATUS_META.unverified;
  return (
    <div className={`news-box news-${meta.tone}`}>
      <div className="news-head">
        <h4><Newspaper size={16} /> Đối chiếu báo chí &amp; Cổng thông tin chính thống</h4>
        <span className="news-badge">{meta.label}</span>
      </div>
      {news.summary && <p className="news-summary">{news.summary}</p>}
      {news.articles?.length > 0 && (
        <ul className="news-list">
          {news.articles.map((art, idx) => (
            <li key={`${idx}-${art.url}`}>
              <a href={art.url} target="_blank" rel="noopener noreferrer">
                {art.title} <ExternalLink size={12} />
              </a>
              <div className="news-meta">
                <span className={`tag ${art.trust === 'gov' ? 'gov-tag' : ''}`}>
                  {art.trust === 'gov' ? 'Cổng TTĐT .gov.vn' : 'Báo chí chính thống'}
                </span>
                <span className={`tag ${art.stance === 'scam_warning' ? 'scam-tag' : 'ok-tag'}`}>
                  {art.stance === 'scam_warning' ? 'Cảnh báo lừa đảo' : 'Xác nhận chủ trương'}
                </span>
                <span>{art.publisher}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
      {news.sources_checked?.length > 0 && (
        <p className="fine">Nguồn đã đối chiếu tự động: {news.sources_checked.join(' · ')}.</p>
      )}
    </div>
  );
}

function ThreatMemoryBox({ hit }) {
  if (!hit?.title) return null;
  return (
    <div className="memory-box">
      <div className="memory-head">
        <h4><BookOpen size={16} /> Trùng khớp mẫu thủ đoạn phổ biến</h4>
        {hit.similarity !== null && <span className="memory-badge">Tương đồng {hit.similarity}%</span>}
      </div>
      <p className="memory-title">{hit.title}</p>
      {hit.summary && <p className="memory-summary">{hit.summary}</p>}
      {hit.tactics?.length > 0 && (
        <div className="memory-tactics">
          {hit.tactics.map((tactic) => <span key={tactic} className="tag">{tactic}</span>)}
        </div>
      )}
    </div>
  );
}

function SecurityAlerts({ liveHits, cyberFindings, decoded }) {
  if (!liveHits.length && !cyberFindings.length) return null;
  return (
    <div className="osint-cyber-panel">
      {liveHits.length > 0 && (
        <div className="osint-hit-box" role="alert">
          <h4><AlertOctagon size={17} /> Phát hiện tiền sử tố cáo lừa đảo ({liveHits.length} nguồn)</h4>
          <ul>
            {liveHits.map((hit, idx) => (
              <li key={`${idx}-${hit.indicator}`}>
                <div className="osint-hit-head">
                  <strong>[{hit.source}] · {hit.indicator}</strong>
                  {hit.url && (
                    <a href={hit.url} target="_blank" rel="noopener noreferrer" className="osint-open-link">
                      Xem bài gốc <ExternalLink size={13} />
                    </a>
                  )}
                </div>
                <p>{hit.snippet}</p>
              </li>
            ))}
          </ul>
        </div>
      )}

      {cyberFindings.length > 0 && (
        <div className="cyber-box">
          <h4><Terminal size={17} /> Cảnh báo An ninh mạng &amp; Truy vết xâm nhập (OWASP / CSCV 2026)</h4>
          <ul>
            {cyberFindings.map((cf, idx) => (
              <li key={`${idx}-${cf.code}`}>
                <strong>[{cf.cwe}] {cf.title}</strong>
                {cf.evidence && <code>{cf.evidence}</code>}
                {cf.remediation && <p className="cyber-fix">Khắc phục: {cf.remediation}</p>}
              </li>
            ))}
          </ul>
          {decoded.length > 0 && (
            <div className="decoded-box">
              <strong>Chuỗi mã hóa Base64 ẩn đã tự giải mã:</strong>
              {decoded.map((d, i) => <code key={i}>{d.decoded}</code>)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Section({ title, count, open, children }) {
  return (
    <details className="block" open={open}>
      <summary><h3>{title}</h3>{count !== undefined && <span className="count">{count}</span>}</summary>
      {children}
    </details>
  );
}

export default function ResultCard({ result, origin, content, onClose }) {
  const [status, setStatus] = useState('');
  const [draft, setDraft] = useState(null);
  const [speaking, setSpeaking] = useState(false);
  const [tab, setTab] = useState('result');
  const reportRef = useRef(null);

  const urgent = ['medium', 'high', 'critical'].includes(result.risk_level);
  const level = levels[result.risk_level];
  const shareText = result.trusted_contact_message || fallbackShare;
  const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const iocs = result.iocs ?? [];
  const osintLinks = result.osint_links ?? [];
  const liveHits = result.live_osint_hits ?? [];
  const cyberFindings = result.cyber_findings ?? [];
  const decoded = result.decoded_payloads ?? [];
  const hasWatchlistHit = iocs.some((ioc) => ioc.status === 'WATCHLIST_HIT');

  useEffect(() => () => window.speechSynthesis?.cancel(), []);

  const speak = () => {
    const synth = window.speechSynthesis;
    synth.cancel();
    if (speaking) return setSpeaking(false);
    const utterance = new SpeechSynthesisUtterance([level.badge, result.headline, result.summary, ...result.recommendations].join('. '));
    utterance.lang = 'vi-VN';
    const voices = synth.getVoices();
    const voice = voices.find((item) => item.lang.toLowerCase().startsWith('vi'));
    if (voice) utterance.voice = voice;
    else if (voices.length) setStatus('Thiết bị chưa có giọng tiếng Việt nên phát âm có thể chưa chuẩn.');
    utterance.onend = utterance.onerror = () => setSpeaking(false);
    synth.speak(utterance);
    setSpeaking(true);
  };

  const share = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Mình cùng kiểm tra nhé', text: shareText });
        return setStatus('Đã mở chức năng chia sẻ của thiết bị.');
      } catch (error) {
        if (error?.name === 'AbortError') return undefined;
      }
    }
    return setStatus((await copy(shareText)) ? 'Đã sao chép lời nhắn để bạn tự gửi người thân.' : 'Chưa sao chép được. Bạn bôi đen lời nhắn bên dưới để chép nhé.');
  };

  const toggleReportDraft = () => {
    if (draft !== null) return setDraft(null);
    setDraft(buildReport({ result, content, simulated: origin === 'demo' }));
    window.setTimeout(() => reportRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
  };

  const copyText = async (value) => setStatus((await copy(value)) ? 'Đã sao chép.' : 'Chưa sao chép được. Bạn bôi đen để chép thủ công nhé.');

  const download = () => {
    const url = URL.createObjectURL(new Blob([`\ufeff${draft}`], { type: 'text/plain;charset=utf-8' }));
    const link = Object.assign(document.createElement('a'), { href: url, download: 'shieldmate-trinh-bao.txt' });
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const showEvidenceByDefault = result.layers.manipulation.length === 0 && (result.red_flags?.length ?? 0) === 0;

  return (
    <div className={`result-content level-${result.risk_level}`}>
      <div className="result-top">
        <span className="origin-badge">{originLabels[origin]}</span>
        <button className="icon-button" type="button" onClick={onClose} aria-label="Đóng kết quả"><X size={18} /></button>
      </div>

      <div className="tabs" role="tablist" aria-label="Cách xem kết quả">
        {[['result', 'Kết quả dễ hiểu'], ['trace', 'Chi tiết kỹ thuật']].map(([id, label]) => (
          <button key={id} type="button" role="tab" id={`tab-${id}`} aria-selected={tab === id} aria-controls={`panel-${id}`} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>

      <div role="tabpanel" id="panel-trace" aria-labelledby="tab-trace" hidden={tab !== 'trace'}>
        {tab === 'trace' && <TracePanel result={result} origin={origin} />}
      </div>

      <div role="tabpanel" id="panel-result" aria-labelledby="tab-result" hidden={tab !== 'result'}>
        {/* NHÓM 1: KẾT LUẬN & VIỆC CẦN LÀM NGAY */}
        <div className="verdict-box" role="status">
          <div className="risk-overview">
            <span className="risk-emblem">
              {result.risk_level === 'low' ? <ShieldCheck size={24} /> : result.risk_level === 'unknown' ? <HelpCircle size={24} /> : <AlertTriangle size={24} />}
            </span>
            <div className="risk-head-body">
              <div className="risk-badges-row">
                <span className="risk-label">{level.badge}</span>
                {result.risk_score !== null && <span className="score-pill">{result.risk_score}/100</span>}
                {result.detected_mode && MODE_LABELS[result.detected_mode] && (
                  <span className="mode-pill">{MODE_LABELS[result.detected_mode]}</span>
                )}
              </div>
              <h2>{result.headline}</h2>
              {result.category && <p className="category">{result.category}</p>}
            </div>
          </div>

          <p className="summary-text">{result.summary}</p>
          <div className={`conclusion conclusion-${result.risk_level}`}>
            <strong>Kết luận:</strong> {CONCLUSIONS[result.risk_level] ?? CONCLUSIONS.unknown}
            {['unknown', 'low'].includes(result.risk_level) && (
              <ol>
                <li>Có đúng là người bạn quen không? Gọi lại bằng số đã lưu từ trước.</li>
                <li>Có bị thúc gấp, đòi chuyển tiền, xin OTP hay bấm link lạ không?</li>
                <li>Số tài khoản nhận có đúng tên người bạn định trả không?</li>
              </ol>
            )}
          </div>

          {result.risk_score !== null && (
            <div className="score">
              <div className="score-row">
                <span><span className="layer-no">Lớp 1</span> {origin === 'demo' ? 'Mức rủi ro minh họa' : 'Điểm rủi ro tổng hợp'}</span>
                <strong>{result.risk_score}/100</strong>
              </div>
              <div className="meter" aria-hidden="true"><span style={{ width: `${result.risk_score}%` }} /></div>
              {result.breakdown && (
                <dl className="breakdown">
                  {[['Quy tắc & định dạng', result.breakdown.rules], ['Nguồn công khai', result.breakdown.osint], ['AI / hành vi', result.breakdown.behavior]]
                    .map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value ?? '—'}</dd></div>)}
                </dl>
              )}
              <p className="fine">
                {result.confidence !== null && `Độ tin cậy tự báo cáo: ${result.confidence <= 1 ? Math.round(result.confidence * 100) : result.confidence}% · `}
                Điểm chỉ để tham khảo; điểm thấp không đồng nghĩa an toàn.
              </p>
            </div>
          )}

          <div className="quick-actions" aria-label="Thao tác nhanh">
            {canSpeak && (
              <button className="action" type="button" onClick={speak} aria-pressed={speaking}>
                {speaking ? <VolumeX size={15} /> : <Volume2 size={15} />}
                {speaking ? 'Dừng đọc' : 'Nghe cảnh báo'}
              </button>
            )}
            <button className="action" type="button" onClick={share}><Share2 size={15} /> Hỏi người thân</button>
            <button className="action" type="button" onClick={toggleReportDraft} aria-expanded={draft !== null}>
              <FileText size={15} /> {draft !== null ? 'Ẩn đơn trình báo' : 'Soạn đơn trình báo'}
            </button>
          </div>
          {status && <p className="status" role="status">{status}</p>}
        </div>

        {result.warnings?.map((warning) => <p className="notice" key={warning}>{warning}</p>)}

        {!!result.recommendations.length && (
          <section className="action-card" aria-labelledby="rec-heading">
            <h3 id="rec-heading">1. Việc bạn nên làm ngay</h3>
            <ol className="numbered">
              {result.recommendations.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}
            </ol>
          </section>
        )}

        {urgent && <FamilyHelp message={shareText} />}

        {/* NHÓM 2: VÌ SAO CẢNH BÁO? */}
        <p className="section-group-label">2. Vì sao ShieldMate cảnh báo?</p>

        <NewsVerificationBox news={result.news_verification} />

        <SecurityAlerts liveHits={liveHits} cyberFindings={cyberFindings} decoded={decoded} />

        {result.red_flags?.length > 0 && (
          <div className="red-flags-box">
            <h4>Điểm bất thường nổi bật</h4>
            <ul>{result.red_flags.map((rf, i) => <li key={i}>{rf}</li>)}</ul>
          </div>
        )}

        <ThreatMemoryBox hit={result.threat_memory_hit} />

        {result.image_findings.length > 0 && (
          <ul className="findings" aria-label="Điểm đáng chú ý trong ảnh">
            {result.image_findings.map((item, index) => <li key={`${index}-${item.finding}`} className={item.severity}>{item.finding}</li>)}
          </ul>
        )}

        {result.qr && <QrDetails qr={result.qr} />}

        <ManipulationLayer text={result.analyzed_text} items={result.layers.manipulation} />
        <FactsLayer facts={result.layers.legal_facts} />

        {/* NHÓM 3: HIỂU THỦ ĐOẠN & XÁC MINH THÊM */}
        <p className="section-group-label">3. Hiểu thủ đoạn &amp; xác minh thêm</p>

        {!!result.timeline.length && (
          <Section title="Kịch bản này thường diễn ra thế nào?" count={result.timeline.length} open={urgent}>
            <ol className="timeline">
              {result.timeline.map((item, index) => (
                <li className={item.state} key={`${index}-${item.stage}`}>
                  <div className="timeline-head">
                    <strong>{item.stage}</strong>
                    {item.state === 'next' ? <span className="tag">Bẫy tiếp theo</span> : <span className="tag seen-tag">Đã xuất hiện</span>}
                  </div>
                  <p>{item.detail}</p>
                </li>
              ))}
            </ol>
          </Section>
        )}

        {!!result.questions.length && (
          <Section title="Câu hỏi kiểm chứng đối phương" count={result.questions.length} open={urgent}>
            <ul className="questions">{result.questions.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul>
            <button className="text-button" type="button" onClick={() => copyText(result.questions.join('\n'))}><Copy size={15} /> Sao chép bộ câu hỏi</button>
          </Section>
        )}

        {iocs.length > 0 && (
          <Section title="Định danh trích xuất & Tự tra cứu thêm" count={iocs.length} open={showExtras || hasWatchlistHit}>
            <div className="ioc-box">
              <ul className="ioc-list">
                {iocs.map((ioc, idx) => (
                  <li key={`${idx}-${ioc.kind}-${ioc.value}`} className={ioc.status === 'WATCHLIST_HIT' ? 'ioc-danger' : ''}>
                    <span className="ioc-kind">{KIND_LABELS[ioc.kind] || ioc.kind}:</span>
                    <strong className="ioc-val">{ioc.value}</strong>
                    {ioc.status === 'WATCHLIST_HIT' && <span className="ioc-flag"><ShieldAlert size={13} /> Có tố cáo</span>}
                    {ioc.note && <span className="ioc-note">{ioc.note}</span>}
                  </li>
                ))}
              </ul>
              {osintLinks.length > 0 && (
                <div className="osint-pills">
                  {osintLinks.slice(0, 10).map((link, idx) => (
                    <a key={`${idx}-${link.url}`} href={link.url} target="_blank" rel="noopener noreferrer" className="osint-pill">
                      <ExternalLink size={12} /> {link.label}
                    </a>
                  ))}
                </div>
              )}
              <p className="fine"><Globe size={13} /> Các nút trên mở trang tra cứu bên thứ 3 ở tab mới để bạn tự đối chiếu thêm.</p>
            </div>
          </Section>
        )}

        {!!result.evidence.length && (
          <Section title="Chi tiết các tín hiệu đã chấm điểm" count={result.evidence.length} open={showEvidenceByDefault}>
            <ul className="evidence">
              {result.evidence.map((item, index) => (
                <li key={`${index}-${item.quote}`}>
                  {item.quote && <blockquote>“{item.quote}”</blockquote>}
                  {item.signal && <p>{item.signal}{item.points != null && <span className="points"> +{item.points}</span>}</p>}
                </li>
              ))}
            </ul>
          </Section>
        )}

        {showExtras && <EmergencyCopilot result={result} />}

        <Section
          title="Nguồn đối chiếu & Cảnh báo chính thức"
          count={result.references?.length || undefined}
          open={Boolean(result.references?.length)}
        >
          <p className="osint"><strong>Tra cứu đường link &amp; nguồn công khai: {osintStatuses[result.osint.status]}.</strong> {result.osint.detail}</p>
          {!!result.references?.length && (
            <ul>
              {result.references.map((item) => (
                <li key={item.url}>
                  <a href={item.url} target="_blank" rel="noopener noreferrer">{item.title}</a>
                  <p>{item.publisher}</p>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="Kênh trình báo chính thức & Khẩn cấp">
          <ul>
            {reportChannels.map((channel) => (
              <li key={channel.title}>
                <strong>{channel.title}</strong>
                <p>
                  {channel.detail}{' '}
                  {channel.url && <a href={channel.url} {...(channel.url.startsWith('https') ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>{channel.linkText}</a>}
                </p>
              </li>
            ))}
          </ul>
          <p className="fine">Khẩn cấp: gọi <a href="tel:113">113</a>. Đã chuyển tiền: liên hệ ngay tổng đài chính thức của ngân hàng/ví và trình báo công an gần nhất.</p>
        </Section>

        <div className="help" ref={reportRef}>
          <h3>Lời nhắn gợi ý gửi người thân</h3>
          <p className="share-preview">{shareText}</p>
          <div className="help-actions">
            <button className="action" type="button" onClick={share}><Share2 size={15} /> Gửi hoặc sao chép lời nhắn</button>
            <button className="action" type="button" onClick={toggleReportDraft} aria-expanded={draft !== null}>
              <FileText size={15} /> {draft !== null ? 'Đóng bản nháp đơn' : 'Soạn đơn trình báo'}
            </button>
          </div>
          {draft !== null && (
            <div className="report">
              <label htmlFor="report-draft">Bản nháp đơn trình báo (chỉnh sửa được; ShieldMate không tự gửi)</label>
              <textarea id="report-draft" rows={11} value={draft} onChange={(event) => setDraft(event.target.value)} />
              <div className="help-actions">
                <button className="action" type="button" onClick={() => copyText(draft)}><Copy size={15} /> Sao chép đơn</button>
                <button className="action" type="button" onClick={download}><FileText size={15} /> Tải file .txt</button>
              </div>
            </div>
          )}
          <p className="disclaimer">Đây chỉ là công cụ hỗ trợ cảnh báo sớm trước khi chuyển tiền. Nếu còn phân vân, hãy gọi xác minh trực tiếp qua kênh chính thức hoặc hỏi người thân.</p>
        </div>
      </div>
    </div>
  );
}

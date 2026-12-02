import { useEffect, useState } from 'react';
import { AlertTriangle, Copy, FileText, HelpCircle, Share2, ShieldCheck, Volume2, VolumeX, X } from 'lucide-react';
import { levels, osintStatuses } from '../lib/risk.js';
import { buildReport } from '../lib/report.js';
import { reportChannels } from '../data/sources.js';
import { FactsLayer, ManipulationLayer } from './Layers.jsx';
import FamilyHelp from './FamilyHelp.jsx';
import OsintCyberPanel from '../extras/OsintCyberPanel.jsx';
import { showExtras } from '../config.js';
import EmergencyCopilot from '../extras/EmergencyCopilot.jsx';
import TracePanel from './TracePanel.jsx';

const MODE_LABELS = {
  multi_image: 'Phân tích gộp đa ảnh',
  image: 'Ảnh / biên lai (chữ đọc bằng OCR)',
  identifier_lookup: 'Tra cứu định danh (STK / SĐT)',
  cyber_log: 'Nhật ký kỹ thuật',
  qr: 'Kiểm tra mã QR thanh toán',
  url: 'Quét đường link nghi vấn',
  message: 'Phân tích tin nhắn',
};

const originLabels = {
  demo: 'Kịch bản mô phỏng',
  rules: 'Quy tắc trên trình duyệt · không phải AI',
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
    ['Loại', [qr.service, qr.reusable ? 'mã dùng nhiều lần' : ''].filter(Boolean).join(', ')],
    ['Kiểm tra CRC', qr.crcValid ? 'Khớp (không xác nhận người nhận)' : 'KHÔNG khớp'],
  ].filter(([, value]) => value);

  return (
    <div className="qr-details">
      <h3>Thông tin trong mã QR</h3>
      {!qr.vietqr && <p className="fine">Không tìm thấy thông tin tài khoản theo định dạng VietQR.</p>}
      <dl>{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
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
  const urgent = ['medium', 'high', 'critical'].includes(result.risk_level);
  const level = levels[result.risk_level];
  const shareText = result.trusted_contact_message || fallbackShare;
  const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;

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
    else if (voices.length) setStatus('Thiết bị chưa có giọng tiếng Việt nên phát âm có thể không chuẩn.');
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
    return setStatus((await copy(shareText)) ? 'Đã sao chép lời nhắn để bạn tự gửi.' : 'Chưa sao chép được. Bạn bôi đen lời nhắn bên trên để chép nhé.');
  };

  const copyText = async (value) => setStatus((await copy(value)) ? 'Đã sao chép.' : 'Chưa sao chép được. Bạn bôi đen để chép thủ công nhé.');

  const download = () => {
    const url = URL.createObjectURL(new Blob([`﻿${draft}`], { type: 'text/plain;charset=utf-8' }));
    const link = Object.assign(document.createElement('a'), { href: url, download: 'shieldmate-trinh-bao.txt' });
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className={`result-content level-${result.risk_level}`}>
      <div className="result-top">
        <span className="origin-badge">{originLabels[origin]}</span>
        <button className="icon-button" type="button" onClick={onClose} aria-label="Đóng kết quả"><X size={18} /></button>
      </div>

      <div className="tabs" role="tablist" aria-label="Cách xem">
        {[['result', 'Kết quả'], ['trace', 'AI Trace']].map(([id, label]) => (
          <button key={id} type="button" role="tab" id={`tab-${id}`} aria-selected={tab === id} aria-controls={`panel-${id}`} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>

      <div role="tabpanel" id="panel-trace" aria-labelledby="tab-trace" hidden={tab !== 'trace'}>
        {tab === 'trace' && <TracePanel result={result} origin={origin} />}
      </div>

      <div role="tabpanel" id="panel-result" aria-labelledby="tab-result" hidden={tab !== 'result'}>
      <div className="risk-overview" role="status">
        <span className="risk-emblem">{result.risk_level === 'low' ? <ShieldCheck size={22} /> : result.risk_level === 'unknown' ? <HelpCircle size={22} /> : <AlertTriangle size={22} />}</span>
        <div>
          <div className="risk-badges-row">
            <span className="risk-label">{level.badge}</span>
            {result.detected_mode && MODE_LABELS[result.detected_mode] && (
              <span className="mode-pill">{MODE_LABELS[result.detected_mode]}</span>
            )}
          </div>
          <h2>{result.headline}</h2>
          {result.category && <p className="category">{result.category}</p>}
        </div>
      </div>

      {urgent && <FamilyHelp message={shareText} />}

      {result.risk_score !== null && (
        <div className="score">
          <div className="score-row"><span><span className="layer-no">Lớp 1</span> {origin === 'demo' ? 'Điểm rủi ro minh họa' : 'Điểm rủi ro'}</span><strong>{result.risk_score}/100</strong></div>
          <div className="meter" aria-hidden="true"><span style={{ width: `${result.risk_score}%` }} /></div>
          {result.breakdown && (
            <dl className="breakdown">
              {[['Quy tắc', result.breakdown.rules], ['OSINT', result.breakdown.osint], ['AI / hành vi', result.breakdown.behavior]]
                .map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value ?? '—'}</dd></div>)}
            </dl>
          )}
          {result.confidence !== null && <p className="fine">Độ tin cậy do hệ thống tự báo cáo: {result.confidence <= 1 ? Math.round(result.confidence * 100) : result.confidence}%</p>}
          <p className="fine">Điểm chỉ để tham khảo; điểm thấp không có nghĩa là an toàn.</p>
        </div>
      )}

      {result.warnings?.map((warning) => <p className="notice" key={warning}>{warning}</p>)}
      <p className="summary-text">{result.summary}</p>
      {result.red_flags?.length > 0 && (
        <div className="red-flags-box">
          <h4>Điểm bất thường cụ thể phát hiện trong bằng chứng</h4>
          <ul>{result.red_flags.map((rf, i) => <li key={i}>{rf}</li>)}</ul>
        </div>
      )}
      {result.image_findings.length > 0 && (
        <ul className="findings" aria-label="Điểm đáng chú ý trong ảnh">
          {result.image_findings.map((item, index) => <li key={`${index}-${item.finding}`} className={item.severity}>{item.finding}</li>)}
        </ul>
      )}
      {showExtras && <OsintCyberPanel result={result} />}
      <ManipulationLayer text={result.analyzed_text} items={result.layers.manipulation} />
      <FactsLayer facts={result.layers.legal_facts} />
      {result.qr && <QrDetails qr={result.qr} />}
      <p className="osint"><strong>Tra cứu nguồn công khai: {osintStatuses[result.osint.status]}.</strong> {result.osint.detail}</p>

      {!!result.timeline.length && (
        <Section title="Giải phẫu kịch bản theo dòng thời gian (Thấy trước bẫy tiếp theo)" count={result.timeline.length} open>
          <ol className="timeline">
            {result.timeline.map((item, index) => (
              <li className={item.state} key={`${index}-${item.stage}`}>
                <strong>{item.stage}</strong>{item.state === 'next' && <span className="tag">Bẫy tiếp theo</span>}
                <p>{item.detail}</p>
              </li>
            ))}
          </ol>
        </Section>
      )}

      {!!result.recommendations.length && (
        <Section title="Bạn nên làm gì tiếp theo?" open>
          <ol className="numbered">{result.recommendations.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ol>
        </Section>
      )}

      {!!result.evidence.length && (
        <Section title="Điều gì đáng chú ý?" count={result.evidence.length} open>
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

      {!!result.questions.length && (
        <Section title="Câu hỏi “thử lửa” để vạch mặt đối phương" count={result.questions.length} open={urgent}>
          <ul className="questions">{result.questions.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul>
          <button className="text-button" type="button" onClick={() => copyText(result.questions.join('\n'))}><Copy size={15} /> Sao chép câu hỏi</button>
        </Section>
      )}

      {showExtras && <EmergencyCopilot result={result} />}

      {!!result.references?.length && (
        <Section title="Cảnh báo chính thức liên quan" count={result.references.length} open>
          <ul>
            {result.references.map((item) => (
              <li key={item.url}>
                <a href={item.url} target="_blank" rel="noopener noreferrer">{item.title}</a>
                <p>{item.publisher}</p>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="Báo cáo ở đâu?">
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
        <p className="fine">Đã mất tiền: liên hệ ngân hàng ngay và trình báo công an nơi gần nhất. ShieldMate không tự gửi báo cáo.</p>
      </Section>

      <div className="help">
        <h3>Cần hỗ trợ?</h3>
        <p className="share-preview">{shareText}</p>
        <div className="help-actions">
          <button className="action" type="button" onClick={share}><Share2 size={16} /> Gửi lời cầu cứu</button>
          {canSpeak && <button className="action" type="button" onClick={speak} aria-pressed={speaking}>{speaking ? <VolumeX size={16} /> : <Volume2 size={16} />} {speaking ? 'Dừng đọc' : 'Nghe cảnh báo'}</button>}
          <button className="action" type="button" onClick={() => setDraft(draft === null ? buildReport({ result, content, simulated: origin === 'demo' }) : null)} aria-expanded={draft !== null}><FileText size={16} /> Soạn đơn trình báo</button>
        </div>
        {draft !== null && (
          <div className="report">
            <label htmlFor="report-draft">Bản nháp (sửa được; ShieldMate không tự gửi)</label>
            <textarea id="report-draft" rows={12} value={draft} onChange={(event) => setDraft(event.target.value)} />
            <div className="help-actions">
              <button className="action" type="button" onClick={() => copyText(draft)}><Copy size={16} /> Sao chép</button>
              <button className="action" type="button" onClick={download}><FileText size={16} /> Tải file .txt</button>
            </div>
          </div>
        )}
        {status && <p className="status" role="status">{status}</p>}
        <p className="fine">Khẩn cấp: gọi <a href="tel:113">113</a>. Đã chuyển tiền: gọi ngay tổng đài chính thức của ngân hàng hoặc ví.</p>
      </div>

      <p className="disclaimer">Đây chỉ là gợi ý từ bản thử nghiệm. Nếu còn phân vân, hãy hỏi người bạn tin tưởng hoặc liên hệ đơn vị qua kênh chính thức.</p>
      </div>
    </div>
  );
}

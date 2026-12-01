import { AlertOctagon, ExternalLink, Globe, ShieldAlert, Terminal } from 'lucide-react';

const KIND_LABELS = {
  STK_NGAN_HANG: 'Số tài khoản',
  SO_DIEN_THOAI: 'Số điện thoại',
  FACEBOOK_UID: 'Facebook UID',
  FACEBOOK_PAGE: 'Fanpage Facebook',
  EMAIL: 'Email',
  TEN_MIEN_URL: 'Tên miền',
  MA_BAM_SHA256: 'Mã băm SHA-256',
};

export default function OsintCyberPanel({ result }) {
  const iocs = result.iocs ?? [];
  const osintLinks = result.osint_links ?? [];
  const liveHits = result.live_osint_hits ?? [];
  const cyberFindings = result.cyber_findings ?? [];
  const decoded = result.decoded_payloads ?? [];

  if (!iocs.length && !liveHits.length && !cyberFindings.length) return null;

  return (
    <section className="layer osint-cyber-panel">
      {liveHits.length > 0 && (
        <div className="osint-hit-box" role="alert">
          <h4><AlertOctagon size={17} /> Phát hiện tiền sử tố cáo lừa đảo trực tuyến ({liveHits.length} khớp lệnh)</h4>
          <ul>
            {liveHits.map((hit, idx) => (
              <li key={`${idx}-${hit.indicator}`}>
                <div className="osint-hit-head">
                  <strong>[{hit.source}] · {hit.indicator}</strong>
                  {hit.url && (
                    <a href={hit.url} target="_blank" rel="noopener noreferrer" className="osint-open-link">
                      Mở bài gốc <ExternalLink size={13} />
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
          <h4><Terminal size={17} /> Cảnh báo An ninh mạng (CSCV 2026 &amp; OWASP)</h4>
          <ul>
            {cyberFindings.map((cf, idx) => (
              <li key={`${idx}-${cf.code}`}>
                <strong>[{cf.cwe}] {cf.title}</strong>
                {cf.evidence && <code>{cf.evidence}</code>}
              </li>
            ))}
          </ul>
          {decoded.length > 0 && (
            <div className="decoded-box">
              <strong>Chuỗi Base64 ẩn đã tự động giải mã:</strong>
              {decoded.map((d, i) => <code key={i}>{d.decoded}</code>)}
            </div>
          )}
        </div>
      )}

      {iocs.length > 0 && (
        <div className="ioc-box">
          <h4><Globe size={16} /> Định danh trích xuất &amp; Đối chiếu đa nguồn 1 chạm</h4>
          <ul className="ioc-list">
            {iocs.map((ioc, idx) => (
              <li key={`${idx}-${ioc.kind}-${ioc.value}`} className={ioc.status === 'WATCHLIST_HIT' ? 'ioc-danger' : ''}>
                <span className="ioc-kind">{KIND_LABELS[ioc.kind] || ioc.kind}:</span>
                <strong className="ioc-val">{ioc.value}</strong>
                {ioc.status === 'WATCHLIST_HIT' && <span className="ioc-flag"><ShieldAlert size={13} /> Rủi ro cao</span>}
                {ioc.note && <span className="ioc-note">{ioc.note}</span>}
              </li>
            ))}
          </ul>
          {osintLinks.length > 0 && (
            <div className="osint-pills">
              {osintLinks.slice(0, 12).map((link, idx) => (
                <a key={`${idx}-${link.url}`} href={link.url} target="_blank" rel="noopener noreferrer" className="osint-pill">
                  <ExternalLink size={12} /> {link.label}
                </a>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

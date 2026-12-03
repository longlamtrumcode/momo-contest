const show = (value, unit = '') => (value === null || value === undefined || value === '' ? '—' : `${value}${unit}`);

const ENGINE_LABELS = {
  rules: 'Quy tắc & Bộ lọc cục bộ (0đ)',
  'rules+ai': 'Quy tắc + Mô hình AI',
};

export default function TracePanel({ result, origin }) {
  const { guardrail, qr_checks: checks, trace, threat_memory_hit: memHit } = result;
  return (
    <div className="trace-panel">
      <dl className="breakdown">
        <div><dt>Bộ xử lý</dt><dd>{ENGINE_LABELS[result.engine] || show(result.engine)}</dd></div>
        <div><dt>Mô hình AI</dt><dd>{show(result.model)}</dd></div>
        <div><dt>Thời gian</dt><dd>{show(result.latency_ms, ' ms')}</dd></div>
      </dl>
      {result.ai_error && <p className="notice">AI gặp lỗi nên hệ thống tự hạ về kết quả kiểm tra cứng: {result.ai_error}</p>}
      {origin === 'demo' && <p className="notice">Đây là kịch bản minh họa tổng hợp sẵn, không gọi máy chủ hay mô hình AI.</p>}

      <h3>Các bước xử lý trên hệ thống</h3>
      {trace.length ? (
        <ol>
          {trace.map((item, index) => (
            <li key={`${index}-${item.stage}`}>
              <strong>{item.stage}</strong> · {item.status}{item.ms !== null && <span className="ms">{item.ms} ms</span>}
              <p>{item.detail}</p>
            </li>
          ))}
        </ol>
      ) : <p className="fine">Không có dữ liệu các bước.</p>}
      {trace.some((item) => item.ms !== null) && <p className="fine">Bước tra link và AI chạy song song nên tổng thời gian từng bước có thể lớn hơn tổng thời gian phản hồi.</p>}

      {memHit && (
        <>
          <h3>Bộ nhớ thủ đoạn ngữ nghĩa (Offline)</h3>
          <ul>
            <li>Mẫu khớp: <strong>{memHit.title}</strong>{memHit.similarity !== null ? ` (tương đồng ${memHit.similarity}%)` : ''}</li>
            {memHit.category && <li>Nhóm kịch bản: <code>{memHit.category}</code></li>}
          </ul>
        </>
      )}

      <h3>Lá chắn an toàn (Guardrail)</h3>
      {guardrail ? (
        <ul>
          <li>Phát hiện câu lệnh cài bẫy (Prompt Injection): <strong>{guardrail.injection_detected ? 'Có phát hiện' : 'Không phát hiện'}</strong>{guardrail.patterns.length > 0 && ` (${guardrail.patterns.join(', ')})`}</li>
          <li>Trích dẫn không khớp nguyên văn đã tự loại bỏ: {show(guardrail.dropped_quotes)}</li>
          <li>Ký tự ẩn (zero-width / nén né bộ lọc) đã làm sạch: {show(guardrail.invisible_chars_removed)}</li>
        </ul>
      ) : <p className="fine">Không có dữ liệu guardrail (kết quả chạy cục bộ hoặc mô phỏng).</p>}

      {checks.length > 0 && (
        <>
          <h3>Kiểm tra cấu trúc mã VietQR</h3>
          <div className="table-scroll">
            <table>
              <thead><tr><th>Hạng mục</th><th>Kết quả</th><th>Chi tiết</th></tr></thead>
              <tbody>
                {checks.map((check, index) => (
                  <tr key={`${index}-${check.id}`} className={check.pass ? 'pass' : 'failed'}>
                    <td>{check.id}</td>
                    <td>{check.pass ? '✓ Đạt' : '✗ Không đạt'}</td>
                    <td>{check.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <details className="block">
        <summary><h3>{origin === 'api' ? 'Xem dữ liệu JSON từ máy chủ' : 'Xem dữ liệu JSON kết quả'}</h3></summary>
        <pre className="json">{JSON.stringify(result.raw, null, 2)}</pre>
      </details>
    </div>
  );
}

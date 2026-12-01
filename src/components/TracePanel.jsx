const show = (value, unit = '') => (value === null || value === undefined || value === '' ? '—' : `${value}${unit}`);

export default function TracePanel({ result, origin }) {
  const { guardrail, qr_checks: checks, trace } = result;
  return (
    <div className="trace-panel">
      <dl className="breakdown">
        <div><dt>engine</dt><dd>{show(result.engine)}</dd></div>
        <div><dt>model</dt><dd>{show(result.model)}</dd></div>
        <div><dt>latency_ms</dt><dd>{show(result.latency_ms, ' ms')}</dd></div>
      </dl>
      {result.ai_error && <p className="notice">AI lỗi, kết quả lấy từ quy tắc: {result.ai_error}</p>}
      {origin === 'demo' && <p className="notice">Kịch bản soạn sẵn: không gọi API hay mô hình.</p>}

      <h3>Các bước xử lý</h3>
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
      {trace.some((item) => item.ms !== null) && <p className="fine">Tra link và AI chạy song song nên tổng ms các bước có thể lớn hơn latency_ms.</p>}

      <h3>Guardrail</h3>
      {guardrail ? (
        <ul>
          <li>Prompt injection: <strong>{guardrail.injection_detected ? 'Có phát hiện' : 'Không phát hiện'}</strong>{guardrail.patterns.length > 0 && ` (${guardrail.patterns.join(', ')})`}</li>
          <li>Trích dẫn không khớp nguyên văn đã loại: {show(guardrail.dropped_quotes)}</li>
          <li>Ký tự ẩn đã loại: {show(guardrail.invisible_chars_removed)}</li>
        </ul>
      ) : <p className="fine">Không có dữ liệu (kết quả không đến từ API).</p>}

      {checks.length > 0 && (
        <>
          <h3>Kiểm tra mã QR</h3>
          <div className="table-scroll">
            <table>
              <thead><tr><th>Kiểm tra</th><th>Kết quả</th><th>Chi tiết</th></tr></thead>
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
        <summary><h3>{origin === 'api' ? 'Xem JSON trả về' : 'Xem JSON kết quả'}</h3></summary>
        <pre className="json">{JSON.stringify(result.raw, null, 2)}</pre>
      </details>
    </div>
  );
}

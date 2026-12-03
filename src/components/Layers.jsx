import { segments } from '../lib/highlight.js';

export function ManipulationLayer({ text, items }) {
  if (!text.trim() && !items.length) return null;
  if (!items.length) {
    return (
      <section className="layer layer-compact">
        <h3><span className="layer-no">Lớp 2</span> Câu chữ mang tính thao túng <span className="count">0</span></h3>
        <p className="fine">Chưa trích được câu thao túng nguyên văn nào. Điều này không có nghĩa là nội dung an toàn.</p>
      </section>
    );
  }
  return (
    <section className="layer">
      <h3><span className="layer-no">Lớp 2</span> Câu chữ mang tính thao túng <span className="count">{items.length}</span></h3>
      {text.trim() && (
        <p className="analyzed">
          {segments(text, items).map((piece) => (piece.spans.length
            ? <mark key={piece.start} className={`tactic-${piece.spans[0].tactic}`} title={piece.spans.map((span) => span.tactic_label).join(' · ')}>{piece.text}</mark>
            : <span key={piece.start}>{piece.text}</span>))}
        </p>
      )}
      <ul className="quotes">
        {items.map((item, index) => (
          <li key={`${index}-${item.start}`} className={`tactic-${item.tactic}`}>
            <blockquote>“{item.quote}”</blockquote>
            <p>
              <strong>{item.tactic_label}</strong>
              {item.source === 'ai' && <span className="tag">AI</span>}
              {item.source === 'guardrail' && <span className="tag">Guardrail</span>}
            </p>
            {item.explanation && <p>{item.explanation}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function FactsLayer({ facts }) {
  if (!facts.length) return null;
  return (
    <section className="layer">
      <h3><span className="layer-no">Lớp 3</span> Sự thật pháp lý <span className="count">{facts.length}</span></h3>
      <ul className="facts">
        {facts.map((fact, index) => (
          <li key={fact.id || index}>
            {!fact.verified && <span className="pending">Đang chờ đối chiếu</span>}
            <p className="statement">{fact.statement}</p>
            {fact.why_relevant && <p>Liên quan vì: {fact.why_relevant}</p>}
            {(fact.source_title || fact.source_url) && (
              <p className="fine">
                Nguồn: {fact.source_url
                  ? <a href={fact.source_url} target="_blank" rel="noopener noreferrer">{fact.source_title || fact.source_url}</a>
                  : fact.source_title}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

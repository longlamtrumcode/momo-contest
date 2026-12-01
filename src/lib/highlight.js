// Cuts the analysed text into plain and marked pieces. Spans may overlap; where they do,
// the shortest (most specific) one gives the colour. The pieces always join back to the text.
export function segments(text, spans) {
  const cuts = [...new Set([0, text.length, ...spans.flatMap((span) => [span.start, span.end])])]
    .filter((cut) => cut >= 0 && cut <= text.length)
    .sort((a, b) => a - b);
  return cuts.slice(0, -1).map((start, index) => {
    const end = cuts[index + 1];
    const covering = spans.filter((span) => span.start <= start && span.end >= end)
      .sort((a, b) => (a.end - a.start) - (b.end - b.start));
    return { text: text.slice(start, end), start, spans: covering };
  });
}

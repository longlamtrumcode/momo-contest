// Offline Semantic Adaptive Threat Memory (Char 3-gram + Token Cosine Similarity).
// 100% PII-free generalized Vietnamese fraud mechanics, zero API cost, < 2ms latency.
import memoryDoc from '../data/threat_memory.json' with { type: 'json' };
import { fold } from '../src/lib/rules.js';

function charNgrams(text, n = 3) {
  const norm = fold(text).replace(/\s+/g, ' ').trim();
  const counts = new Map();
  if (!norm) return counts;
  if (norm.length < n) {
    counts.set(norm, 1);
    return counts;
  }
  for (let i = 0; i <= norm.length - n; i += 1) {
    const g = norm.slice(i, i + n);
    counts.set(g, (counts.get(g) ?? 0) + 1);
  }
  for (const w of norm.split(' ')) {
    if (w.length >= 3) counts.set(`w:${w}`, (counts.get(`w:${w}`) ?? 0) + 2);
  }
  return counts;
}

function cosineSim(a, b) {
  if (!a.size || !b.size) return 0;
  let dot = 0;
  let n1 = 0;
  let n2 = 0;
  for (const [k, v] of a) {
    n1 += v * v;
    const bv = b.get(k);
    if (bv) dot += v * bv;
  }
  for (const v of b.values()) n2 += v * v;
  return n1 && n2 ? dot / (Math.sqrt(n1) * Math.sqrt(n2)) : 0;
}

const PRECOMPUTED = (memoryDoc.signatures ?? []).map((sig) => ({
  ...sig,
  normPhrases: (sig.pattern_phrases ?? []).map((p) => fold(p)).filter((p) => p.length >= 6),
  vec: charNgrams(sig.sample_pattern ?? ''),
}));

export function matchThreatMemory(text) {
  const norm = fold(text);
  if (!norm || norm.length < 18) return { score: 0, hit: null, similarity: 0 };

  const qVec = charNgrams(norm);
  let bestScore = 0;
  let bestHit = null;
  let bestSim = 0;

  for (const sig of PRECOMPUTED) {
    const phraseHits = sig.normPhrases.filter((p) => norm.includes(p)).length;
    const sim = cosineSim(qVec, sig.vec);

    let score = 0;
    if (phraseHits >= 2) score = Math.max(score, Math.min(65, 28 + phraseHits * 14));
    if (sim >= 0.64) score = Math.max(score, Math.min(72, Math.round(sim * 95)));
    else if (sim >= 0.50 && phraseHits >= 1) score = Math.max(score, 50);

    if (score > bestScore) {
      bestScore = score;
      bestHit = { id: sig.id, title: sig.title, category: sig.category, source: sig.source };
      bestSim = Number(sim.toFixed(3));
    }
  }

  return { score: bestScore, hit: bestScore >= 40 ? bestHit : null, similarity: bestSim };
}

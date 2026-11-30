// Precision / Recall / F1 / Latency benchmark for the slide deck.
//
//   npm run benchmark                                  # on-device rules, eval/test.json
//   npm run benchmark -- --engine api                  # live API (npm run api first), AI on if the server has a key
//   npm run benchmark -- --engine api --url https://<your-app>/api/analyze --data data/testset.json --threshold high
//
// Dataset: JSON array or JSONL of { id?, label: "scam" | "legit", text, input_type?, qr_payload?, expected_recipient?, image_path?, category? }.
// "Flagged" = level >= threshold (default medium). Results go to eval/results/<engine>-<dataset>.{json,md}.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, extname } from 'node:path';
import { performance } from 'node:perf_hooks';
import { analyzeLocally } from '../src/lib/rules.js';
import { levels } from '../src/lib/risk.js';

const args = Object.fromEntries(process.argv.slice(2).join(' ').split('--').filter(Boolean).map((part) => {
  const [key, ...rest] = part.trim().split(/\s+/);
  return [key, rest.join(' ') || 'true'];
}));
const engine = args.engine ?? 'rules';
const url = args.url ?? 'http://localhost:8787/api/analyze';
const files = (args.data ?? 'eval/test.json').split(',');
const threshold = args.threshold ?? 'medium';
const concurrency = Number(args.concurrency ?? (engine === 'api' ? 3 : 1));
const noAi = args['no-ai'] === 'true';

function load(file) {
  const raw = readFileSync(file, 'utf8');
  const rows = extname(file) === '.jsonl' ? raw.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l)) : JSON.parse(raw);
  return rows.map((row, i) => ({ id: row.id ?? `${basename(file)}#${i + 1}`, ...row }));
}

async function classify(row) {
  const started = performance.now();
  if (engine === 'rules') {
    const result = analyzeLocally(row.text ?? '', { qrPayload: row.qr_payload, expected: row.expected_recipient });
    return { level: result.risk_level, score: result.risk_score, ms: performance.now() - started };
  }
  const body = {
    input_type: row.input_type ?? (row.qr_payload ? 'qr' : row.image_path ? 'image' : 'message'),
    content: row.text ?? '', source: 'benchmark',
    ...(row.qr_payload ? { qr_payload: row.qr_payload } : {}),
    ...(row.expected_recipient ? { expected_recipient: row.expected_recipient } : {}),
    ...(row.image_path ? { image: { media_type: row.image_path.endsWith('.png') ? 'image/png' : 'image/jpeg', data: readFileSync(row.image_path).toString('base64') } } : {}),
    ...(noAi ? { options: { use_ai: false } } : {}),
  };
  const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const ms = performance.now() - started;
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const result = await response.json();
  return { level: result.risk_level, score: result.risk_score, ms, engine: result.engine, aiError: result.ai_error };
}

async function pool(items, size, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: size }, async () => {
    while (next < items.length) {
      const i = next++;
      try {
        out[i] = { ...items[i], ...(await fn(items[i])) };
      } catch (error) {
        out[i] = { ...items[i], error: error.message };
      }
      process.stdout.write(out[i].error ? 'x' : '.');
    }
  }));
  process.stdout.write('\n');
  return out;
}

const pct = (x) => (Number.isFinite(x) ? `${(x * 100).toFixed(1)}%` : 'n/a');
const quantile = (sorted, q) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] : NaN);

export function metrics(rows, minLevel = 'medium') {
  const flagged = (row) => levels[row.level]?.rank >= levels[minLevel].rank;
  const ok = rows.filter((r) => !r.error);
  const tp = ok.filter((r) => r.label === 'scam' && flagged(r)).length;
  const fn = ok.filter((r) => r.label === 'scam' && !flagged(r)).length;
  const fp = ok.filter((r) => r.label === 'legit' && flagged(r)).length;
  const tn = ok.filter((r) => r.label === 'legit' && !flagged(r)).length;
  const precision = tp / (tp + fp);
  const recall = tp / (tp + fn);
  const lat = ok.map((r) => r.ms).sort((a, b) => a - b);
  return {
    n: rows.length, errors: rows.length - ok.length, tp, fp, fn, tn,
    precision, recall, f1: (2 * precision * recall) / (precision + recall), accuracy: (tp + tn) / ok.length, fpr: fp / (fp + tn),
    latency_ms: { mean: lat.reduce((s, x) => s + x, 0) / lat.length, p50: quantile(lat, 0.5), p95: quantile(lat, 0.95), max: lat.at(-1) },
  };
}

if (process.argv[1]?.endsWith('benchmark.js')) {
  mkdirSync('eval/results', { recursive: true });
  for (const file of files) {
    const rows = load(file);
    console.log(`\n${file}: ${rows.length} mẫu · engine=${engine}${engine === 'api' ? ` (${url})` : ''} · ngưỡng=${threshold}`);
    const results = await pool(rows, concurrency, classify);
    const m = metrics(results, threshold);
    const byCategory = Object.entries(Object.groupBy(results.filter((r) => r.category), (r) => r.category))
      .map(([category, items]) => ({ category, ...metrics(items, threshold) }));
    const engines = [...new Set(results.map((r) => r.engine).filter(Boolean))];
    const aiErrors = results.filter((r) => r.aiError).length;

    const md = [
      `# Benchmark ShieldMate · ${basename(file)} · ${engine}${engines.length ? ` (${engines.join(', ')})` : ''}`,
      '',
      `Ngày chạy: ${new Date().toISOString()} · ngưỡng cảnh báo: ${threshold} trở lên · ${m.n} mẫu, ${m.errors} lỗi${aiErrors ? `, ${aiErrors} lần AI lỗi (đã dùng quy tắc)` : ''}`,
      '',
      '| Precision | Recall | F1 | Accuracy | False positive rate | Latency p50 | Latency p95 |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      `| ${pct(m.precision)} | ${pct(m.recall)} | ${pct(m.f1)} | ${pct(m.accuracy)} | ${pct(m.fpr)} | ${Math.round(m.latency_ms.p50)} ms | ${Math.round(m.latency_ms.p95)} ms |`,
      '',
      `Ma trận nhầm lẫn: TP ${m.tp} · FN ${m.fn} · FP ${m.fp} · TN ${m.tn}`,
      ...(byCategory.length ? ['', '| Nhóm | n | Recall | Precision |', '| --- | --- | --- | --- |', ...byCategory.map((c) => `| ${c.category} | ${c.n} | ${pct(c.recall)} | ${pct(c.precision)} |`)] : []),
      '',
      '## Mẫu bị sai',
      ...results.filter((r) => r.error || (r.label === 'scam') !== (levels[r.level]?.rank >= levels[threshold].rank))
        .map((r) => `- [${r.label} → ${r.error ? `lỗi ${r.error}` : r.level}] ${r.id}: ${(r.text ?? '').slice(0, 120)}`),
    ].join('\n');

    const name = `${engine}${noAi ? '-noai' : ''}-${basename(file, extname(file))}`;
    writeFileSync(`eval/results/${name}.json`, JSON.stringify({ file, engine, threshold, metrics: m, byCategory, results }, null, 2));
    writeFileSync(`eval/results/${name}.md`, `${md}\n`);
    console.log(md.split('\n').slice(0, 8).join('\n'));
    console.log(`→ eval/results/${name}.md`);
  }
}

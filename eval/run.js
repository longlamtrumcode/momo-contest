// Measures the on-device rules on labelled sentences. Usage: npm run eval -- [--show-dev-errors]
import { readFileSync } from 'node:fs';
import { analyzeLocally } from '../src/lib/rules.js';

export function evaluate(split) {
  const rows = JSON.parse(readFileSync(new URL(`./${split}.json`, import.meta.url), 'utf8'))
    .map((row) => ({ ...row, level: analyzeLocally(row.text).risk_level }));
  const count = (label, levels) => rows.filter((row) => row.label === label && levels.includes(row.level)).length;
  const flagged = ['medium', 'high', 'critical'];
  const strong = ['high', 'critical'];
  return {
    rows,
    scams: rows.filter((row) => row.label === 'scam').length,
    legit: rows.filter((row) => row.label === 'legit').length,
    caught: count('scam', flagged),
    caughtStrong: count('scam', strong),
    falseAlarms: count('legit', flagged),
    falseStrong: count('legit', strong),
  };
}

if (process.argv[1]?.endsWith('run.js')) {
  const ratio = (part, whole) => `${part}/${whole} (${Math.round((part / whole) * 100)}%)`;
  for (const split of ['dev', 'test']) {
    const r = evaluate(split);
    console.log(`\n[${split}]`);
    console.log(`  Recall (scam flagged)        ${ratio(r.caught, r.scams)}`);
    console.log(`  Recall at high or critical   ${ratio(r.caughtStrong, r.scams)}`);
    console.log(`  False alarms (legit flagged) ${ratio(r.falseAlarms, r.legit)}`);
    console.log(`  False high or critical       ${ratio(r.falseStrong, r.legit)}`);
    console.log(`  Precision                    ${ratio(r.caught, r.caught + r.falseAlarms || 1)}`);
    if (split === 'dev' && process.argv.includes('--show-dev-errors')) {
      for (const row of r.rows) {
        if ((row.label === 'scam') !== (row.level !== 'unknown' && row.level !== 'low') || (row.label === 'scam' && row.level === 'medium')) console.log(`  - ${row.label} ${row.level}: ${row.text}`);
      }
    }
  }
}

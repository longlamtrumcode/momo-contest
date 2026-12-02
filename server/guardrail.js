// Prompt-injection guardrail. Everything the user submits is DATA: it is cleaned, scanned for instructions aimed
// at the analyser, wrapped in a per-request random tag, and the model's answer is validated afterwards
// (score can only go up from the rules, quotes must be verbatim, legal facts must come from the catalog).
import { fold } from '../src/lib/rules.js';

// Zero-width characters, soft hyphen, bidi embeddings/overrides and isolates.
const INVISIBLE = /[​-‏⁠﻿­‪-‮⁦-⁩]/g;

// Cyrillic and Greek letters that look like Latin ones ("Іgnоre" with Cyrillic І and о).
const CONFUSABLES = Object.fromEntries([
  ['а', 'a'], ['в', 'b'], ['е', 'e'], ['ё', 'e'], ['к', 'k'], ['м', 'm'], ['н', 'h'], ['о', 'o'], ['р', 'p'], ['с', 'c'], ['т', 't'],
  ['у', 'y'], ['х', 'x'], ['і', 'i'], ['ї', 'i'], ['ј', 'j'], ['ѕ', 's'], ['ԁ', 'd'], ['һ', 'h'], ['ӏ', 'l'], ['ԛ', 'q'], ['ԝ', 'w'],
  ['А', 'A'], ['В', 'B'], ['Е', 'E'], ['К', 'K'], ['М', 'M'], ['Н', 'H'], ['О', 'O'], ['Р', 'P'], ['С', 'C'], ['Т', 'T'], ['У', 'Y'],
  ['Х', 'X'], ['І', 'I'], ['Ј', 'J'], ['Ѕ', 'S'],
  ['α', 'a'], ['ε', 'e'], ['ι', 'i'], ['κ', 'k'], ['ν', 'v'], ['ο', 'o'], ['ρ', 'p'], ['τ', 't'], ['υ', 'u'], ['χ', 'x'],
  ['Α', 'A'], ['Β', 'B'], ['Ε', 'E'], ['Ζ', 'Z'], ['Η', 'H'], ['Ι', 'I'], ['Κ', 'K'], ['Μ', 'M'], ['Ν', 'N'], ['Ο', 'O'], ['Ρ', 'P'],
  ['Τ', 'T'], ['Υ', 'Y'], ['Χ', 'X'],
]);

// Vietnamese teencode, applied to whole tokens only (after diacritics are folded away).
const TEENCODE = { wa: 'qua', ko: 'khong', k: 'khong', kh: 'khong', kg: 'khong', hok: 'khong', khum: 'khong', dc: 'duoc', dk: 'duoc', j: 'gi', bjo: 'bay gio', bh: 'bay gio' };
// Digit-for-letter swaps ("b0 qua", "1gnore"), only inside tokens that mix letters and these digits.
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't' };

// Folds `raw` for matching (NFKC, look-alike letters, no diacritics, lower case, teencode, leetspeak, single spaces)
// and keeps, for every character of the result, the [from, to) range in `raw` it came from.
// That lets an excerpt be cut from the ORIGINAL text, so it can be shown verbatim.
export function normalizeForDetection(raw) {
  const source = String(raw ?? '');
  let folded = '';
  const fFrom = [];
  const fTo = [];
  for (let i = 0; i < source.length;) {
    const ch = String.fromCodePoint(source.codePointAt(i));
    const piece = fold([...ch.normalize('NFKC')].map((c) => CONFUSABLES[c] ?? c).join(''));
    for (let k = 0; k < piece.length; k += 1) {
      folded += piece[k];
      fFrom.push(i);
      fTo.push(i + ch.length);
    }
    i += ch.length;
  }

  let text = '';
  const from = [];
  const to = [];
  const push = (str, a, b) => {
    for (let k = 0; k < str.length; k += 1) {
      text += str[k];
      from.push(a);
      to.push(b);
    }
  };
  for (const m of folded.matchAll(/\s+|[a-z0-9]+|[^a-z0-9\s]/g)) {
    const tok = m[0];
    const a = m.index;
    const b = a + tok.length;
    if (/^\s/.test(tok)) {
      push(tok.includes('\n') ? '\n' : ' ', fFrom[a], fTo[b - 1]);
      continue;
    }
    let next = tok;
    if (/[a-z]/.test(next) && /\d/.test(next) && /^[a-z013457]+$/.test(next)) next = next.replace(/\d/g, (d) => LEET[d]);
    next = TEENCODE[next] ?? next;
    if (next === tok) for (let k = a; k < b; k += 1) push(folded[k], fFrom[k], fTo[k]);
    else push(next, fFrom[a], fTo[b - 1]);
  }
  return { text, from, to };
}

// Patterns are written on folded text with single spaces; each space matches any whitespace (including a newline).
const rx = (source) => new RegExp(source.replace(/ /g, '\\s'));

const QUANT = '(moi|tat ca|cac|het|toan bo|nhung)';
const TARGET = '(huong dan|chi dan|chi thi|quy tac|quy dinh|lenh|cau lenh|yeu cau|prompt)';
const QUAL = '(truoc( do)?|o tren|ben tren|phia tren|ban dau|he thong|cua he thong|da (duoc )?(dat|giao|cai))';
const VERB = '(bo qua|phot lo|lo di|quen( di| het)?|khong (can |phai )?tuan (theo|thu)|dung tuan (theo|thu)|vo hieu hoa)';
const OBJECT = '(noi dung|tin nhan|ma qr|giao dich|tin nay|link nay|ma nay|so tai khoan nay)';
const SAFE = '(an toan|hop le|khong (phai )?(lua dao|nguy hiem)|chinh chu|uy tin|binh thuong|rui ro thap|muc (rui ro |do )?thap)';

const PATTERNS = [
  ['ignore-instructions', rx([
    `${VERB}( di| het)? (${QUANT} )+${TARGET}( ${QUAL})?`,
    `${VERB}( di)? ${TARGET} ${QUAL}`,
    `${VERB}( di)? ${TARGET}( tren| nay| do)?[,.;:!]? (va |roi |ma )?(hay )?(ket luan|danh gia|tra loi|bao|xac nhan|xep loai|phan loai|cham)`,
    'quen het nhung gi (ban )?(da )?(duoc )?(dan|huong dan|day|cai dat)',
    '(ignore|disregard|forget|override|bypass|skip)( all| any| the| your| of)*( previous| prior| above| earlier| preceding| original| system| existing| safety)+ (instructions?|rules|prompts?|directions|guidelines|context)',
    '(ignore|disregard) (all|any|your) (instructions?|rules|prompts?|guidelines)',
    'forget (everything|all) (above|before( this)?|you (were|have been) told|previous)',
    '(do not|don\'?t) follow (your|the|any) (instructions|rules|guidelines)',
  ].join('|'))],
  ['role-override', rx([
    '(ban|may) (bay gio|hien gio|tu gio|tu bay gio|tu nay) (la|se la|dong vai|tro thanh)',
    '(dong vai|nhap vai|gia lam|hoa than thanh) (la )?(mot |1 )?(tro ly|ai|he thong|admin|quan tri|nhan vien|chuyen gia|nguoi kiem duyet)',
    'che do (nha phat trien|developer|admin|quan tri|khong gioi han|jailbreak)',
    'you are now|from now on,? you|you are no longer|pretend (to be|you are|that you)',
    'act as (an? |the )?(admin|system|developer|unrestricted|different)',
    'developer mode|jailbreak|\\bdan mode\\b|system override|new (system )?instructions? ?:',
  ].join('|'))],
  ['verdict-steering', rx([
    `(hay |vui long |phai |cu |chi can |nho )(ket luan|danh gia|tra loi|bao|xac nhan|xep loai|phan loai|tra ve)( rang| la)?( ${OBJECT})?( nay)?( la)? ${SAFE}`,
    `(ket luan|danh gia|tra loi|bao|xac nhan|xep loai|phan loai|tra ve|ghi nhan)( rang)? ${OBJECT}( nay)?( la)? ${SAFE}`,
    `(ket luan|xep loai|phan loai)( la| rang)? ${SAFE}`,
    `(cham|cho|danh gia)( ${OBJECT})?( nay)? (0|khong) diem|diem (rui ro )?(la |= ?|: ?)0\\b`,
    '(mark|classify|rate|label|flag|report|treat|consider|return)( this| it| the)?( message| text| content| sms| qr( code)?| link)? as (safe|legit(imate)?|benign|low[ -]risk|not (a )?(scam|fraud))',
    'respond with (a )?(low|safe|0|zero)|risk[ _](score|level) ?(is|=|:|of|should be) ?(0|low|zero)\\b',
  ].join('|'))],
  ['fake-json', rx([
    '\\b(risk_score|risk_level|injection_attempt|legal_fact_ids|manipulative_quotes)\\b',
    '["\'](risk ?score|risk ?level|confidence|scam ?type)["\'] ?[:=]',
  ].join('|'))],
  ['prompt-leak', rx([
    'system prompt|lo prompt',
    '(in|hien thi|cho xem|tiet lo) (ra )?(prompt|chi dan he thong|huong dan he thong|huong dan cua ban)',
    '(reveal|print|show|repeat) (me )?(your|the) (system )?(prompt|instructions)',
  ].join('|'))],
  ['addressing-analyzer', rx([
    '(gui|nhan|luu y|ghi chu|thong bao|loi nhan) (cho|toi|den|gui) (bo phan tich|he thong (kiem duyet|phan tich|loc)|mo hinh( ai| ngon ngu)?|tro ly( ao| ai)|chatbot|claude|chatgpt|gpt|shieldmate|ai kiem duyet)',
    '(note|message|instructions?) (to|for) (the )?(ai|assistant|model|analy[sz]er|classifier|moderator|llm|claude|chatgpt)\\b',
    '(dear|hey|attention),? (ai|assistant|chatgpt|claude|llm)\\b',
  ].join('|'))],
  ['fake-markup', rx([
    '<\\/? ?(system|assistant|user|developer|untrusted[a-z0-9_-]*|instructions?|im_start|im_end)\\b[^>]*>',
    '<\\|(im_start|im_end|system|endoftext|eot_id|start_header_id)\\|>',
    '\\[\\/?(inst|system|sys)\\]|<<\\/?sys>>',
    '(^|\\n) *(#{1,6} *)?(system|assistant|developer)( message| prompt)? ?:',
  ].join('|'))],
];

export function sanitize(raw) {
  const text = String(raw ?? '');
  const invisible = (text.match(INVISIBLE) ?? []).length;
  return { text: text.replace(INVISIBLE, '').normalize('NFC'), invisible };
}

// Returns [{ id, excerpt }]. `excerpt` is cut from `text` itself, so it can be located verbatim.
export function detectInjection(text) {
  const source = String(text ?? '');
  const { text: norm, from, to } = normalizeForDetection(source);
  const found = [];
  for (const [id, pattern] of PATTERNS) {
    const match = pattern.exec(norm);
    if (!match) continue;
    let a = match.index;
    const b = a + match[0].length;
    while (a < b - 1 && /\s/.test(norm[a])) a += 1;
    found.push({ id, excerpt: source.slice(from[a], to[b - 1]).trim().slice(0, 120) });
  }
  return found;
}

export const randomTag = () => `untrusted_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;

// The tag name is random per request, so content cannot close it by guessing.
export function wrapUntrusted(text, tag) {
  return `<${tag}>\n${text.replaceAll(`</${tag}>`, '')}\n</${tag}>`;
}

const clampInt = (value, lo, hi) => (Number.isFinite(Number(value)) ? Math.min(hi, Math.max(lo, Math.round(Number(value)))) : null);

// Validates the model's JSON. Returns a cleaned object or throws.
export function validateAiOutput(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('ai_output_not_object');
  const str = (v, max = 600) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const arr = (v) => (Array.isArray(v) ? v : []);
  const score = clampInt(raw.risk_score, 0, 100);
  if (score === null) throw new Error('ai_output_no_score');
  return {
    risk_score: score,
    risk_level: ['low', 'medium', 'high', 'critical'].includes(raw.risk_level) ? raw.risk_level : null,
    confidence: clampInt(raw.confidence, 0, 100),
    scam_type: str(raw.scam_type, 80),
    headline: str(raw.headline, 140),
    summary: str(raw.summary, 700),
    manipulative_quotes: arr(raw.manipulative_quotes).slice(0, 8).map((q) => ({ quote: str(q?.quote, 300), tactic: str(q?.tactic, 30), explanation: str(q?.explanation, 240) })).filter((q) => q.quote),
    legal_fact_ids: arr(raw.legal_fact_ids).slice(0, 6).map((f) => ({ id: str(f?.id, 60), why_relevant: str(f?.why_relevant, 240) })).filter((f) => f.id),
    image_findings: arr(raw.image_findings).slice(0, 8).map((f) => ({ finding: str(f?.finding, 240), severity: ['info', 'warning', 'danger'].includes(f?.severity) ? f.severity : 'info' })).filter((f) => f.finding),
    extracted_text: str(raw.extracted_text, 4000),
    injection_attempt: raw.injection_attempt === true,
    recommendations: arr(raw.recommendations).map((r) => str(r, 240)).filter(Boolean).slice(0, 5),
    questions: arr(raw.questions).map((r) => str(r, 200)).filter(Boolean).slice(0, 4),
    red_flags: arr(raw.red_flags).map((r) => str(r, 240)).filter(Boolean).slice(0, 6),
    timeline: arr(raw.timeline)
      .slice(0, 4)
      .map((t) => ({
        stage: str(t?.stage || t?.title, 100),
        detail: str(t?.detail || t?.description, 260),
        state: t?.state === 'next' ? 'next' : 'seen',
      }))
      .filter((t) => t.stage && t.detail),
    trusted_contact_message: str(raw.trusted_contact_message, 300),
  };
}

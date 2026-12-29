// What the student has to find out alone, and where a text gives it away. Used in homework and exams only.
// Two mistakes are equally bad here: an answer that slips through, and a harmless sentence that is cut.
import { evaluate } from '../public/expr.js';
import { plainMath } from '../public/parse.js';
import { wordsOf } from '../public/plan.js';

/* ---------- numbers, in figures and in English words ---------- */
export const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const BIG = { thousand: 1e3, million: 1e6, billion: 1e9 };
const ANY = [...ONES, ...TENS, 'hundred', ...Object.keys(BIG)].sort((a, b) => b.length - a.length).join('|');
const FIGURES = /(?<![\w.])[-−]?\d{1,3}(?:,\d{3})+(?!\d)(?:\.\d+)?|(?<![\w.])[-−]?\d+(?:\.\d+)?/g, IN_WORDS = new RegExp(`\\b(?:${ANY}|point)\\b`, 'gi');
// {2} in a sentence is a mark for the drawing. In \mathbf{2}, x^{2} and \frac{1}{2} it is a number.
const isMark = (text, at, end) => text[at - 1] === '{' && text[end] === '}' && !/(?:\\[a-zA-Z]+\s*(?:\{[^{}]*\})?|[\^_])$/.test(text.slice(0, at - 1));
// Arabic, Persian, Hindi, Gujarati and wide figures, one for one, so that every place in the text stays the same.
const latin = s => s.replace(/[٠-٩۰-۹०-९૦-૯０-９]/g, c => c.codePointAt(0) - [0x660, 0x6f0, 0x966, 0xae6, 0xff10].find(z => c.codePointAt(0) >= z && c.codePointAt(0) < z + 10)).replace(/٫/g, '.').replace(/٬/g, ',');
export function numbersIn(raw) {
  const out = [], text = latin(raw);
  for (const m of text.matchAll(FIGURES)) {
    const end = m.index + m[0].length;
    if (!isMark(text, m.index, end)) out.push({ value: Number(m[0].replace(/,/g, '').replace('−', '-')), at: m.index, end, places: (/\.(\d+)/.exec(m[0])?.[1] ?? '').length });
  }
  let run = null;
  const close = () => { if (run?.any) out.push({ value: run.places ? Number(`${run.sum + run.now}.${run.places}`) : run.sum + run.now, at: run.at, end: run.end, places: run.places.length, spoken: true }); run = null; };
  for (const m of text.matchAll(IN_WORDS)) {
    const w = m[0].toLowerCase(), one = ONES.indexOf(w), ten = TENS.indexOf(w), gap = run && text.slice(run.end, m.index);
    // "twenty five", "two hundred and five" and "eight point six" are one number. "three fifteen" and "two, three" are two.
    const joins = run && (/^[\s-]+$/.test(gap) || (/^\s+and\s+$/.test(gap) && run.last === 'big')) && (run.point ? one >= 0 && one < 10 : w === 'point' ? true : w === 'hundred' ? run.now > 0 && run.now < 20 : BIG[w] ? run.now > 0 : run.last === 'big' || (run.last === 'ten' && one > 0 && one < 10));
    if (!joins) { close(); if (w === 'point') continue; run = { at: m.index, sum: 0, now: 0, places: '', point: false, any: false }; }
    run.end = m.index + m[0].length;
    if (w === 'point') { run.point = true; continue; }
    run.any = true;
    if (run.point) run.places += one;
    else if (w === 'hundred') { run.now = (run.now || 1) * 100; run.last = 'big'; }
    else if (BIG[w]) { run.sum += (run.now || 1) * BIG[w]; run.now = 0; run.last = 'big'; }
    else { run.now += one >= 0 ? one : (ten + 2) * 10; run.last = one >= 0 ? 'one' : 'ten'; }
  }
  close();
  return out.sort((p, q) => p.at - q.at);
}
// 53 and 53.1 are both a rounded 53.13.
export const same = (said, real) => { const v = Math.abs(said.value), r = Math.abs(real); return Math.abs(v - r) <= Math.max(1e-9, r * 0.006) || (v !== 0 && (r > 20 || said.places > 0) && Number(r.toFixed(said.places)) === v); };

const HOUR = `(?:${ONES.slice(1, 13).join('|')}|1[0-2]|[1-9])`, num = w => (/\d/.test(w) ? Number(w) : ONES.indexOf(w.toLowerCase()));
// The times of day in a sentence, as [hour, minute, from, to].
export function timesIn(say) {
  const out = [], take = (re, fn) => { for (const m of say.matchAll(re)) { const t = fn(m); if (t) out.push([...t, m.index, m.index + m[0].length]); } };
  const past = { half: 30, quarter: 15, ten: 10, twenty: 20, five: 5 };
  take(new RegExp(`\\b(half|quarter|ten|twenty|five) past (${HOUR})\\b`, 'gi'), m => [num(m[2]), past[m[1].toLowerCase()]]);
  take(new RegExp(`\\b(quarter|ten|twenty|five) to (${HOUR})\\b`, 'gi'), m => [(num(m[2]) + 11) % 12 || 12, 60 - past[m[1].toLowerCase()]]);
  take(new RegExp(`\\b(${HOUR}) o.?clock\\b`, 'gi'), m => [num(m[1]), 0]);
  take(/\b([01]?\d|2[0-3]):([0-5]\d)\b/g, m => [Number(m[1]), Number(m[2])]);
  return out;
}
// "eleven oh five" and "11.05" are only times when a time is what is looked for.
function looseTimes(say) {
  const out = timesIn(say);
  for (const m of say.matchAll(/\b([01]?\d|2[0-3])(?:\.| ?h ?| Uhr )([0-5]\d)\b/g)) out.push([Number(m[1]), Number(m[2]), m.index, m.index + m[0].length]);
  const n = numbersIn(say.replace(/\boh\b/gi, 'zero'));
  n.forEach((a, i) => {
    const b = n[i + 1], zero = b?.value === 0 && n[i + 2], last = zero || b;
    if (b && a.value >= 1 && a.value <= 12 && /^\s+$/.test(say.slice(a.end, a.end + 1)) && b.at - a.end < 3 && (zero ? last.value < 10 : last.value >= 10 && last.value < 60)) out.push([a.value, last.value, a.at, Math.min(say.length, zero ? last.end - 2 : last.end)]);
  });
  return out;
}

/* ---------- units ---------- */
// sign: [kind, size, words]. 4 m is also 400 cm, and never 4 minutes.
const UNITS = {
  m: ['length', 1, 'met(?:re|er)s?'], cm: ['length', 0.01, 'centimet(?:re|er)s?'], km: ['length', 1e3, 'kilomet(?:re|er)s?'], mm: ['length', 1e-3, 'millimet(?:re|er)s?'],
  s: ['time', 1, 'seconds?|secs?'], min: ['time', 60, 'minutes?|mins?'], h: ['time', 3600, 'hours?|hrs?'], d: ['time', 86400, 'days?'], yr: ['time', 31557600, 'years?'],
  kg: ['mass', 1, 'kilograms?|kilos?'], g: ['mass', 1e-3, 'grams?'], mg: ['mass', 1e-6, 'milligrams?'],
  '°C': ['heat', 1, 'degrees? celsius'], K: ['kelvin', 1, 'kelvins?'], '°': ['angle', 1, 'degrees?'], rad: ['radian', 1, 'radians?'],
  N: ['force', 1, 'newtons?'], kN: ['force', 1e3, 'kilonewtons?'], J: ['energy', 1, 'joules?'], kJ: ['energy', 1e3, 'kilojoules?'], W: ['power', 1, 'watts?'], kW: ['power', 1e3, 'kilowatts?'],
  V: ['voltage', 1, 'volts?'], A: ['current', 1, 'amp(?:ere)?s?'], mA: ['current', 1e-3, 'milliamp(?:ere)?s?'], 'Ω': ['resistance', 1, 'ohms?'], 'kΩ': ['resistance', 1e3, 'kiloohms?'], Hz: ['pitch', 1, 'hertz'], Pa: ['pressure', 1, 'pascals?'], kPa: ['pressure', 1e3, 'kilopascals?'],
  'm/s²': ['acceleration', 1, 'met(?:re|er)s? per second (?:squared|per second)'], 'm/s': ['speed', 1, 'met(?:re|er)s? per second'], 'km/s': ['speed', 1e3, 'kilomet(?:re|er)s? per second'], 'km/h': ['speed', 1 / 3.6, 'kilomet(?:re|er)s? (?:per|an) hour'],
  'cm²': ['area', 1e-4, 'square centimet(?:re|er)s?'], 'm²': ['area', 1, 'square met(?:re|er)s?'], 'cm³': ['volume', 1e-6, 'cubic centimet(?:re|er)s?'], 'm³': ['volume', 1, 'cubic met(?:re|er)s?'], L: ['volume', 1e-3, 'lit(?:re|er)s?'], mL: ['volume', 1e-6, 'ml|millilit(?:re|er)s?'],
  mol: ['amount', 1, 'moles?'], '%': ['share', 0.01, 'per ?cent'], $: ['dollar', 1, 'dollars?|bucks'], '¢': ['dollar', 0.01, 'cents?'], '€': ['euro', 1, 'euros?'], '£': ['pound', 1, 'pounds?'], '₹': ['rupee', 1, 'rupees?'],
};
// The commonest ones in the other languages of the app.
const FOREIGN = { m: 'metros?|mètres?|metr[eio]|метр\\p{L}*|मीटर|મીટર|متر|أمتار|米|メートル|미터', cm: 'centímetros?|centimètres?|centimetri|сантиметр\\p{L}*|सेमी|सेंटीमीटर|سم|سنتيمتر\\p{L}*|厘米|センチ(?:メートル)?|센티미터', km: 'kilómetros?|kilomètres?|quilômetros?|chilometri|километр\\p{L}*|किलोमीटर|كيلومتر\\p{L}*|公里|キロメートル|킬로미터', s: 'segundos?|secondes?|sekunden?|secondi|saniye|секунд\\p{L}*|सेकंड|ثانية|ثوان|秒|초', min: 'minutos?|minuten?|minuti|dakika|минут\\p{L}*|मिनट|دقيقة|دقائق|分钟?|분', h: 'horas?|heures?|stunden?|ore|saat|jam|час\\p{L}*|घंटे|ساعة|ساعات|小时|時間|시간', '°': 'grados?|degrés?|grad|gradi|graus|derajat|darjah|derece|градус\\p{L}*|डिग्री|درجة|درجات|度|도', '%': 'por ciento|pour cent|prozent|per cento|por cento|persen|peratus|процент\\p{L}*|प्रतिशत|بالمئة|パーセント|퍼센트', '€': 'евро|यूरो|يورو' };
for (const [k, w] of Object.entries(FOREIGN)) UNITS[k][2] += `|${w}`;
const SIGNS = Object.keys(UNITS).sort((a, b) => b.length - a.length).map(k => [k, new RegExp(`^(?:${k.replace(/[$]/g, '\\$&')}|(?:${UNITS[k][2]}))(?![\\p{L}\\p{N}/²³])`, 'u'), new RegExp(`^(?:${UNITS[k][2]})(?![\\p{L}\\p{N}/²³])`, 'iu')]);
const readable = s => s.replace(/\\(?:text|mathrm|mathbf|textbf|operatorname)\s*\{|\\[,;:! ]|[{}~]/g, ' ').replace(/\s*\^\s*(?:\\circ|\\degree)|\\(?:circ|degree)(?![a-z])/g, '°').replace(/\\Omega/g, 'Ω').replace(/\\%/g, '%').replace(/\s*\^\s*2(?!\d)/g, '²').replace(/\s*\^\s*3(?!\d)/g, '³').replace(/°\s+C\b/g, '°C');
export const unitOf = tail => { const t = readable(tail.slice(0, 60)).replace(/^[\s-]+/, ''), sign = s => SIGNS.find(([, a, b]) => a.test(s) || b.test(s))?.[0]; return sign(t.replace(/^\$\s*/, '')) ?? sign(t) ?? ''; };

/* ---------- every way to read a number ---------- */
const PARTS = { half: 2, halve: 2, third: 3, quarter: 4, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, twelfth: 12 };
const SIGNED = { '½': [1, 2], '⅓': [1, 3], '⅔': [2, 3], '¼': [1, 4], '¾': [3, 4], '⅕': [1, 5], '⅖': [2, 5], '⅗': [3, 5], '⅘': [4, 5], '⅙': [1, 6], '⅚': [5, 6], '⅛': [1, 8], '⅜': [3, 8], '⅝': [5, 8], '⅞': [7, 8] };
const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const PART_WORDS = new RegExp(`\\b(?:(an?|${ONES.slice(1).join('|')})[\\s-]+)?(${Object.keys(PARTS).join('|')})s?\\b(?!\\s+(?:past|to)\\s+(?:${ONES.slice(1, 13).join('|')}|\\d))`, 'gi');
export function readings(raw) {
  const text = latin(raw), parts = [], more = [], put = (list, m, o) => list.push({ at: m.index, end: m.index + m[0].length, places: 0, ...o });
  for (const m of text.matchAll(/\\[dt]?frac\s*(?:\{\s*(\d+)\s*\}\s*\{\s*(\d+)\s*\}|(\d)(\d))|(?<![\w./])(\d+)\s*\/\s*(\d+)(?![\w/]|\.\d)/g)) { const n = Number(m[1] ?? m[3] ?? m[5]), d = Number(m[2] ?? m[4] ?? m[6]); put(parts, m, { n, d, value: n / d }); }
  for (const m of text.matchAll(/[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]/g)) { const [n, d] = SIGNED[m[0]]; put(parts, m, { n, d, value: n / d }); }
  for (const m of text.matchAll(PART_WORDS)) { const n = /^an?$|^$/i.test(m[1] ?? '') ? 1 : num(m[1]), d = PARTS[m[2].toLowerCase()]; if (m[1] || d === 2) put(parts, m, { n, d, value: n / d, spoken: true }); }
  for (const m of text.matchAll(/(\d+(?:\.\d+)?)\s*(?:\\times|\\cdot|×|·|x|\*|times)\s*(?:10|ten)\s*(?:\^\s*\{?\s*([-−]?\d+)\s*\}?|([⁻]?[⁰¹²³⁴-⁹]+)|to the (?:power (?:of )?)?(\w+))|(?<![\w.])(\d+(?:\.\d+)?)[eE]([-+]?\d+)\b/g)) {
    const power = m[2] ?? (m[3] ? m[3].replace('⁻', '-').replace(/[⁰¹²³⁴-⁹]/g, c => SUP.indexOf(c)) : m[4] ? num(m[4].replace(/th$/, '')) : m[6]);
    put(parts, m, { value: Number(`${m[1] ?? m[5]}e${String(power).replace('−', '-')}`) });
  }
  // The same figures as other countries write them: 29,4 and 2 400 and 2.400.
  for (const m of text.matchAll(/(?<![\w.,])\d+,(?:\d{1,2}|\d{4,})(?![\w,])/g)) put(more, m, { value: Number(m[0].replace(',', '.')), places: m[0].split(',')[1].length });
  for (const m of text.matchAll(/(?<![\w.,])\d{1,3}(?:(?:[ \u00a0\u202f]|\\,|\{,\})\d{3})+(?!\d)|(?<![\w.,])[1-9]\d{0,2}(?:\.\d{3})+(?![\d,])/g)) put(more, m, { value: Number(m[0].replace(/\D/g, '')) });
  const nums = numbersIn(text), out = [...nums.filter(n => !parts.some(p => n.at < p.end && n.end > p.at)), ...parts, ...more];
  // Two and a half, 1 1/2, and years as they are spoken: nineteen forty-five.
  nums.forEach((n, i) => {
    const p = parts.find(q => q.d && q.at > n.end - 1 && /^(?:\s*|\s+and\s+)$/.test(text.slice(n.end, q.at)) && q.n < q.d);
    if (p) out.push({ value: n.value + p.value, at: n.at, end: p.end, places: 0, mixed: true });
    const next = nums[i + 1];
    if (n.spoken && next?.spoken && n.value > 9 && n.value < 21 && next.value > 9 && next.value < 100 && /^\s+$/.test(text.slice(n.end, next.at))) out.push({ value: n.value * 100 + next.value, at: n.at, end: next.end, places: 0 });
  });
  const money = (text.match(/\$/g) ?? []).length % 2 === 1; // two of them are the ends of a formula
  for (const r of out) r.unit = unitOf(text.slice(r.end)).replace('$', money ? '$' : '') || (/([$€£₹])\s*$/.exec(text.slice(0, r.at))?.[1] ?? '').replace('$', money ? '$' : '');
  return out;
}

/* ---------- words and formulas, as small pieces that can be compared ---------- */
const PIECE = /\\(?:text|mathrm|mathbf|ce|left|right|cdot|times|[,;:! ])(?![a-z])|\\(?:long)?rightarrow|\\to(?![a-z])|->|=>|[→⟶⇒]|\\[a-zA-Z]+|\}\s*\{|\{\d{1,2}\}|[²³]|[₀-₉]+|[\p{L}\p{M}]+|\d+(?:\.\d+)?|[^\s\p{L}\p{M}\d]/gu;
const SAID = { '\\pi': ['π'], pi: ['π'], '\\sqrt': ['√'], squared: ['^', '2'], cubed: ['^', '3'], plus: ['+'], minus: ['-'], equals: ['='], times: [], '²': ['^', '2'], '³': ['^', '3'], '−': ['-'] };
function pieces(raw) {
  const text = latin(raw), out = [];
  for (const m of text.matchAll(PIECE)) {
    const w = m[0].toLowerCase(), end = m.index + m[0].length, mark = /^\{\d+\}$/.test(w), add = t => out.push({ t, at: m.index, end });
    if (mark && isMark(text, m.index + 1, end - 1)) continue;
    if (mark) add(w.slice(1, -1));
    else if (Object.hasOwn(SAID, w)) SAID[w].forEach(add);
    else if (/^(?:\\(?:long)?rightarrow|\\to|->|=>|[→⟶⇒])$/.test(w)) add('>');
    else if (/^\}\s*\{$/.test(w)) add('/');
    else if (/^[₀-₉]+$/.test(w)) add([...w].map(c => '₀₁₂₃₄₅₆₇₈₉'.indexOf(c)).join(''));
    else if (/^\\(?:text|mathrm|mathbf|ce|left|right|cdot|times|[dt]?frac|[^a-z])/.test(w) || /^[{}$_*·×`"'“”‘’\\]$/.test(w)) continue;
    else if (w === '-' && /\p{L}/u.test(text[m.index - 1] ?? '') && /\p{L}/u.test(text[end] ?? '')) continue; // carbon-dioxide
    else add(ONES.includes(w) ? String(ONES.indexOf(w)) : /^\p{L}{4,}$/u.test(w) ? w.replace(/(?<!s)s$/, '') : w);
  }
  return out;
}
function find(text, want) {
  const have = pieces(text), out = [];
  if (!want.length) return out;
  for (let i = 0; i + want.length <= have.length; i++) {
    if (!want.every((w, k) => have[i + k].t === w)) continue;
    let a = have[i].at, z = have[i + want.length - 1].end;
    for (const part of [text.slice(a, z)]) for (let open = part.split('{').length - part.split('}').length; open !== 0;) { // never cut a formula in half
      if (open > 0) { const at = text.indexOf('}', z); if (at < 0) break; z = at + 1; open--; } else { const at = text.lastIndexOf('{', a - 1); if (at < 0) break; a = at; open++; const cmd = /\\[a-zA-Z]+$/.exec(text.slice(0, a)); if (cmd) a -= cmd[0].length; }
    }
    out.push([a, z]);
  }
  return out;
}

/* ---------- the answers of a problem ---------- */
const COMMON = /^(yes|no|true|false|none|both)$/i;
const MONTHS = 'january february march april may june july august september october november december'.split(' ');
// Reads one answer, such as "x = 5", "53.1°", "3/4", "11:05", "8 May 1945" or "carbon dioxide (CO2)".
function read(raw) {
  // In brackets are other ways to say it: carbon dioxide (CO2), 4 m (cuatro metros).
  const other = [], bare = latin(plainMath(raw)).replace(/^\s*(?:yes|no)\s*[,:]\s*/i, '').replace(/[*_`]/g, '').replace(/(?<=\S\s*)\s\(([^()]+)\)\s*[.]?\s*$/, (_, t) => { other.push(...t.split(/[;,](?!\d)/)); return ''; });
  const named = /^\s*([\p{L}\p{M}\w ]{1,30}?)\s*(?:=|≈|:(?!\d))\s*(?=\S)/u.exec(bare), name = named && /^\p{L}$/u.test(named[1]) ? named[1] : '';
  const text = bare.slice(named?.[0].length ?? 0).replace(/[\s.]+$/, '').trim();
  if (!text || COMMON.test(text)) return [];
  const spoken = other.map(s => s.replace(/^\s*(?:the|an?|el|la|los|las|le|les|der|die|das|il|lo)\s+/i, '').trim()).filter(s => s.length > 1 && s.split(/\s+/).length < 9), base = { name, spoken };
  const again = other.filter(t => /\d/.test(t) && !/^\s*\p{L}/u.test(t)).flatMap(read); // 9π cm² (28.27 cm²)
  if (again.length) return [...read(bare), ...again];
  const list = text.split(/\s*(?:,(?!\d)|;|\b(?:and|or|y|e|o|et|ou|und|oder)\b)\s*/i);
  if (list.length > 1 && list.every(t => /^(?:[\p{L}]\s*=\s*)?[-−]?\d+(?:\.\d+)?\s*[^\s\d]{0,3}$/u.test(t))) return list.flatMap(t => read(name && !/=/.test(t) ? `${name} = ${t}` : t));
  const time = /^([01]?\d|2[0-3]):([0-5]\d)\s*(?:[ap]\.?m\.?|h|Uhr)?$/i.exec(text);
  if (time) return [{ ...base, time: [Number(time[1]), Number(time[2])] }];
  const n = /^[≈~]?\s*([$€£₹])?\s*([-−]?(?:\d{1,3}(?:[, \u00a0\u202f]\d{3})+(?!\d)|\d+)(?:[.,]\d+)?)\s*(.*)$/u.exec(text), tail = n?.[3] ?? '', unit = n && (n[1] ?? unitOf(tail));
  if (n && (!tail || /^(?:\p{L}{3,14}|(?!\p{ASCII}|[²³×·π√])[\p{L}\p{M}\p{S}]{1,14})(?:\s*\/\s*\w+[²³]?)?$/u.test(tail) || (unit && !/\d/.test(tail)))) { // 3x² is no 3
    const figure = n[2].replace(/[ \u00a0\u202f]|,(?=\d{3}(?!\d))/g, '').replace(',', '.').replace('−', '-');
    return [{ ...base, value: Number(figure), unit: unit || tail }];
  }
  const part = readings(text).find(r => r.at === 0 && r.end === text.length && (r.d || r.mixed || /\d\s*(?:[eE]|[×x·*]\s*10)/.test(text)));
  if (part) return [{ ...base, value: part.value, unit: '', ...(part.d && { n: part.n, d: part.d }) }];
  const power = readings(text).find(r => r.at === 0 && r.unit && /[eE×]/.test(text.slice(0, r.end)));
  if (power) return [{ ...base, value: power.value, unit: power.unit }];
  const sized = /^(.*[\dπ)])\s*([^\d\s()].{0,5})$/u.exec(text);
  if (sized && /[π√]/.test(sized[1]) && unitOf(sized[2])) return read(sized[1]).map(a => (a.value === undefined ? a : { ...a, unit: unitOf(sized[2]) }));
  const share = /^((?:\d+\s+)?\d+\s*\/\s*\d+)\s*([^\d\s].{0,14})$/u.exec(text); // 480/7 km/h
  if (share && !/[+*^=()]/.test(share[2])) return read(share[1]).map(a => ({ ...a, unit: unitOf(share[2]) }));
  if (/^\p{Lu}$/u.test(text)) return [{ ...base, letter: text }];
  if (text.length < 3 && !/^\d\p{L}|^\p{L}\d|^[^\p{ASCII}]/u.test(text)) return [];
  if (wordsOf(text).length > 5) return [];
  const out = [{ ...base, text, want: pieces(text).map(p => p.t) }];
  let worth = NaN;
  if (!/(?!pi|sqrt)\b[a-z]{1,3}\b/i.test(text)) try { worth = evaluate(text); } catch { /* words */ }
  if (Number.isFinite(worth) && !Number.isInteger(worth)) out.push({ ...base, spoken: [], value: worth, unit: '' });
  // A date is given away by its year, and by its day and month in either order.
  const month = MONTHS.findIndex(m => new RegExp(`\\b${m}\\b`, 'i').test(text)), year = /\b(1\d{3}|20\d\d)\b/.exec(text)?.[1], day = /\b([12]?\d|3[01])(?:st|nd|rd|th)?\b(?!\d)/.exec(text)?.[1];
  if (month >= 0 && day) out.push({ ...base, spoken: [], date: new RegExp(`\\b${day}(?:st|nd|rd|th)?(?: of)? ${MONTHS[month]}\\b|\\b${MONTHS[month]} (?:the )?${day}(?:st|nd|rd|th)?\\b`, 'gi') });
  if (month >= 0 && year) out.push({ ...base, spoken: [], value: Number(year), unit: '' });
  return out;
}
// The notes end with a line such as "ANSWERS: 4 m | 53.1°". It never leaves this computer's server except as part of the notes.
export function answersIn(notes) {
  const m = [...String(notes ?? '').matchAll(/^[\s*_#\d.]*ANSWERS?[\s*_]*:[\s*_]*(.+)$/gim)].at(-1);
  return m ? m[1].split('|').flatMap(read).slice(0, 12) : [];
}

/* ---------- where a text speaks of an answer ---------- */
const W = '(?<![\\p{L}\\p{M}\\p{N}])';
// What stands before a result, in the languages of the app.
const TELLS = new RegExp(`(?:[=≈:→]|\\\\(?:approx|to|rightarrow)|${W}(?:(?<!there )(?:is|are)|equals?|gives?|makes?|get|gets|leaves?|be|answer|exactly|about|only|just|es|son|vale|mide|da|quedan?|igual a|respuesta|est|sont|vaut|fait|donne|mesure|égale? à|ist|sind|gleich|ergibt|beträgt|è|sono|uguale a|misura|é|são|mede|dá|adalah|ialah|sama dengan|это|равн[аоы]?|равен|получаем|eşittir|هو|هي|يساوي|تساوي|बराबर|उत्तर)|[是为為得]|等于|等於|は|답은|값은)\\s*$`, 'iu');
const AFTER = /^\s*(?:(?:है|हैं|होगा|होगी|છે|です|だ|になり|になる|입니다|이다|예요|이에요|dir|dır|eder)(?![\p{L}])|=\s*\p{L}(?![\p{L}])|(?:is|are|remains?|left)\s+(?:left|over|the (?:answer|result|solution))|left\b|(?:in )?(?:for|in place of) [a-z]\b)/iu;
const NEGATIVE = /(?:(?:minus|negative|menos|moins)\s+|[-−]\s*)$/i;
// "x is 4 because" speaks of the number 4, "that makes 4 groups" does not.
const FREE = /^\s*(?:$|[^\s\p{L}]|(?:and|or|here|because|so|when|if|as|which|that|for|not|by|too|then|in|on|at|to|up|now|since|with|y|o|et|ou|und|oder|e|porque|car|weil)\b)/iu;
const clean = s => s.replace(/\{\d+\}\s*/g, '').replace(/\\(?:mathbf|text|boxed|mathrm|bf)\s*\{\s*$/, '');

// All places where this answer is named, as { at, end, said }. said: it is clear that it is the result that is meant.
function mentions(text, a, nums = readings(text)) {
  const out = [];
  const before = at => clean(text.slice(0, at)).replace(NEGATIVE, ''), tells = at => TELLS.test(before(at).replace(/[$({]\s*$/, ''));
  const alone = (at, end) => !/[\p{L}\p{N}]/u.test(before(at) + clean(text.slice(end)));
  for (const s of (a.spoken ?? []).flatMap(t => (a.value !== undefined && /\s/.test(t) ? [t, t.replace(/\s+\S+$/, '')] : [t]))) {
    const word = a.value !== undefined && !(a.spoken.includes(s) && /\s/.test(s)); // "cuatro" alone may count something else
    for (const [at, end] of find(text, pieces(s).map(p => p.t))) out.push({ at, end, said: !word || (tells(at) && FREE.test(text.slice(end))) || AFTER.test(text.slice(end)) || alone(at, end) });
  }
  if (a.letter) for (const m of text.matchAll(new RegExp(`${W}${a.letter}(?![\\p{L}\\p{M}\\p{N}])`, 'gu'))) out.push({ at: m.index, end: m.index + 1, said: /(?:answer|option|choice|letter|respuesta|réponse|antwort|risposta|resposta)[^.!?]{0,20}$/iu.test(before(m.index)) && /^\s*(?:$|[^\s\p{L}])/u.test(text.slice(m.index + 1)) });
  if (a.want) for (const [at, end] of find(text, a.want)) out.push({ at, end, said: true });
  if (a.date) for (const m of text.matchAll(a.date)) out.push({ at: m.index, end: m.index + m[0].length, said: true });
  if (a.time) for (const [h, m, at, end] of looseTimes(text)) if (h % 12 === a.time[0] % 12 && m === a.time[1]) out.push({ at, end, said: true });
  if (a.value === undefined) return out;
  const mine = UNITS[a.unit], small = Number.isInteger(a.value) && Math.abs(a.value) <= 20, whole = Number.isInteger(a.value);
  for (const r of nums) {
    const its = UNITS[r.unit], tail = text.slice(r.end);
    if (mine && its && mine[0] !== its[0]) continue; // 60 minutes are not 60 dollars
    const sized = mine && its ? { ...r, value: r.value * its[1] / mine[1] } : r;
    if (!a.unit && whole && its?.[0] === 'time' && !tells(r.at)) continue;
    const simple = a.d && a.d <= 4 && r.d; // "half" and "a quarter" are ordinary words
    let hit;
    if (a.d && r.d) hit = r.n === a.n && r.d === a.d;
    else if (r.d) hit = Math.abs(r.value - a.value * (a.unit === '%' ? 0.01 : 1)) < 1e-9 && r.n < r.d && r.d <= 10; // 150/60 is the sum, not its result
    else if (a.unit === '%' && !its) hit = same(r, a.value) || (r.places > 0 && Math.abs(r.value * 100 - a.value) < 1e-6);
    else if (a.unit === '' && r.unit === '%' && Math.abs(a.value) < 1) hit = same(r, a.value * 100);
    else hit = whole && Number.isInteger(sized.value) ? Math.abs(sized.value) === Math.abs(a.value) : same(sized, a.value); // 1939 is not 1945
    if (!hit) continue;
    const word = a.unit && !mine && tail.replace(/^[\s\\,{}$]*(?:text\{)?/, '').toLowerCase().startsWith(a.unit.toLowerCase().replace(/s$/, '')); // eight protons
    const unit = (mine && its) || word, named = a.name && new RegExp(`(?<!(?:to|of|times|from|with|and|by|[-+*/×·])\\s*)${W}${a.name}\\s*(?:=|≈|→|:|is|equals|\\\\to)\\s*$`, 'u').test(before(r.at).replace(/\b(?:just|exactly|only|about)\s*$/, ''));
    const factor = new RegExp(`\\(\\s*${a.name || '[a-z]'}\\s*[-+−]\\s*$`).test(text.slice(0, r.at)) && /^\s*\)/.test(tail); // (x - 2)
    const twice = !r.d && /\d\(\s*$/.test(text.slice(0, r.at)) && /^\s*\)/.test(tail); // 2(5) + 3
    const ends = /\b(?:has|have)\s*$/i.test(before(r.at)) && /^\s*(?:[.!]|$)/.test(tail);
    const said = (!small && !simple) || unit || named || factor || twice || ends || AFTER.test(tail) || alone(r.at, r.end) || (tells(r.at) && (FREE.test(readable(tail)) || (!mine && !!its)));
    out.push({ at: r.at, end: r.end, raw: r.value, exact: !r.d === !a.d && (!r.unit || !a.unit || r.unit === a.unit) && (a.unit !== '%' || r.unit === '%'), said: Boolean(said), named, small: small || simple });
  }
  return out;
}

const LABEL = /\b(?:question|exercise|problem|task|step|part|number|no\.?|chapter|page|grade|class|year|aufgabe|ejercicio|exercice|esercizio|exercício|वर्ग|कक्षा)\s*#?\s*$/i;
// "Exercise 4" and "4." at the start of a line only count the questions.
const unlabelled = (text, m) => !LABEL.test(text.slice(0, m.at)) && !(/(?:^|\n)\s*\(?$/.test(text.slice(0, m.at)) && /^[.)]\s/.test(text.slice(m.end)));
// "Is it 3, 4 or 5?" is no find.
const guessing = t => { const n = numbersIn(t); return n.length > 1 && (/^[\s\d.,;?/-]+$/.test(t) || /\d\s*(?:\p{L}{0,3})?\s*,?\s*(?:or|o|ou|oder|या|أو|أم|или|atau)\s*\d/iu.test(latin(t)) || (/\bor\b/i.test(t) && n.every((x, i) => !i || /^[\s,]*(?:\w+\s+)?or\s+(?:is it\s+)?$/i.test(t.slice(n[i - 1].end, x.at))))); };
const near = (text, a) => { // "mitochondrion" is as good as "mitochondria"
  const words = wordsOf(text), want = a.text ? wordsOf(a.text) : [];
  return want.length > 0 && want.every(w => w.length > 4 && words.some(o => o.startsWith(w.slice(0, Math.max(4, w.length - 3)))));
};

// What the student may not be told: the answers, without those already found by the student.
// An answer that is also a number or word of the question is only given away by saying that it is the answer.
export function secretsOf(lesson, more = []) {
  const asked = `${lesson.topic}\n${lesson.source ?? ''}`, said = (lesson.history ?? []).filter(h => h.role === 'student').map(h => h.text);
  const counted = /\bhow many (\p{L}{3,})/iu.exec(lesson.topic)?.[1] ?? '', open = new Set(wordsOf(asked));
  const list = [...answersIn(lesson.notes), ...[more].flat().filter(Boolean).flatMap(t => String(t).split('|').flatMap(read))];
  for (const a of list) {
    if (a.unit === '' && counted) a.unit = counted;
    // Words about the answer, "(the angle)", are no answer.
    a.spoken = a.spoken.filter(s => { const w = wordsOf(s); return (w.length === 0 || !w.every(x => open.has(x))) && (a.value === undefined || !(lesson.language ?? 'English').startsWith('English')) && !/^(?:rounded|approx\w*|exact\w*|about|each|total)\b/i.test(s); });
  }
  const left = list.filter(a => !said.some(t => !guessing(t) && (mentions(t, a).some(m => unlabelled(t, m)) || near(t, a))));
  const topic = readings(asked);
  for (const a of left) a.given = !a.letter && (mentions(asked, a, topic).some(m => m.exact !== false && unlabelled(asked, m)) || near(asked, a));
  const wanted = /\b(?:what|which|find|calculate|compute|determine|mean of|work out)\b[^.?!]*/giu;
  return Object.assign(left, { asked, wanted: (lesson.topic.match(wanted) ?? []).concat(lesson.topic.length < 60 ? lesson.topic : []).join(' ').toLowerCase(), known: numbersIn([asked, ...said].join('\n')) });
}
// Results on the way, such as "Total = 150 + 90 = 240 km" in the notes. They may be told,
// but not on the board under the very question that asks for them.
export function halfway(lesson, before = []) {
  const heard = numbersIn([lesson.topic, lesson.source ?? '', ...(lesson.history ?? []).flatMap(h => (h.role === 'student' ? h.text : (h.steps ?? []).map(s => s.say))), ...before.map(s => s.say)].join('\n')), notes = String(lesson.notes ?? '');
  return numbersIn(notes).filter(n => /[=≈]\s*(?:[$€£]|\\sqrt\s*\{)?$/.test(notes.slice(0, n.at)) && !heard.some(k => k.value === n.value)).map(n => ({ value: n.value, unit: unitOf(notes.slice(n.end)), name: '', spoken: [], half: true }));
}
const STATED = /\b(?:answer|solution|result)\b[^.!?]{0,20}(?:\b(?:is|are|was|be)|[=:])\s*(?:the |an? |exactly |just )?[$]?$/i;

// Where a text gives an answer away, as [from, to] pairs, none inside another.
export function leaksIn(text, secrets) {
  if (!secrets.length || !text) return [];
  const nums = readings(text), figures = nums.filter(n => !n.d).sort((p, q) => p.at - q.at), given = n => secrets.known?.some(k => k.value === n?.value), found = [];
  const next = (p, q) => p && q && /^[\s,–-]+$/.test(text.slice(p.end, q.at));
  const all = secrets.map(a => ({ a, hits: mentions(text, a, nums) }));
  for (const { a, hits } of all) for (const h of hits) {
    // A result on the way is only covered as a result: "= 25", not "25 - 9".
    if (a.half && !(/[=≈]\s*[$({]?\s*$/.test(text.slice(0, h.at)) && !/^\s*(?:\\cdot|\\times|[-+*/^×·−])/.test(text.slice(h.end))) && /\d.*\d|[=+]/.test(text.replace(text.slice(h.at, h.end), 'x'))) continue;
    const lead = clean(text.slice(0, h.at)), sum = /(\S+)\s*=\s*$/.exec(lead)?.[1] ?? '', noun = /(\p{L}{4,}) (?:is|equals|=)\s*$/iu.exec(lead)?.[1].toLowerCase();
    // "18/3 = 6" and "the mean is 6", when that is what was asked.
    const stated = h.named || STATED.test(lead) || (/[\d)]$/.test(sum) && !secrets.asked?.includes(sum)) || (noun && secrets.wanted?.includes(noun) && a.value !== undefined);
    if (a.given ? !stated : !h.said && !stated) {
      if (a.given || !h.small) continue;
      const i = figures.findIndex(n => n.at === h.at), triangle = [i - 2, i - 1, i].some(k => k >= 0 && next(figures[k], figures[k + 1]) && next(figures[k + 1], figures[k + 2]) && [k, k + 1, k + 2].every(j => j === i || given(figures[j]))); // "a 3-4-5 triangle"
      const pair = all.some(o => o.a !== a && !o.a.given && o.hits.some(k => /^\s*(?:and|or|,)\s*$/.test(text.slice(Math.min(h.end, k.end), Math.max(h.at, k.at))))); // "two and three", both of them answers
      if (!triangle && !pair) continue;
    }
    if (!stated && h.raw !== undefined && h.raw !== a.value && !a.d && given({ value: h.raw })) continue; // 0.5 in the question, 50% as its answer
    found.push([h.at, h.end]);
  }
  if (/sin|cos|tan/i.test(text)) for (const f of nums) if (f.d) for (const a of secrets) if (!a.given && Number.isInteger(a.value) && (a.value === f.n || a.value === f.d) && given({ value: a.value === f.n ? f.d : f.n })) found.push([f.at, f.end]); // sin(4/5)
  return found.sort((p, q) => p[0] - q[0] || q[1] - p[1]).filter(([a, z], i, all) => !all.some(([b, y], k) => k !== i && b <= a && y >= z && (b < a || y > z || k < i)));
}

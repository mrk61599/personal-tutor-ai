// A small calculator for formulas such as "2x^2 - sin(x)". Never uses eval.
// Computers miss 0 by a hair at sin(180°), and give a giant number where tan has no value.
const near = (v, x) => Math.abs(v) < 4e-16 * Math.max(1, Math.abs(x));
const sin = x => { const v = Math.sin(x); return near(v, x) ? 0 : v; }, cos = x => { const v = Math.cos(x); return near(v, x) ? 0 : v; }, tan = x => (cos(x) ? sin(x) / cos(x) : NaN);
const over = f => x => (f(x) ? 1 / f(x) : NaN);
const FN = {
  sin, cos, tan, sec: over(cos), csc: over(sin), cosec: over(sin), cot: x => (sin(x) ? cos(x) / sin(x) : NaN), asin: Math.asin, acos: Math.acos, atan: Math.atan, sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  ln: Math.log, log: Math.log10, log10: Math.log10, log2: Math.log2, sqrt: Math.sqrt, cbrt: Math.cbrt, exp: Math.exp, abs: Math.abs, floor: Math.floor, ceil: Math.ceil, round: Math.round,
  sgn: Math.sign, sign: Math.sign, step: x => (x >= 0 ? 1 : 0), rect: x => (Math.abs(x) <= 0.5 ? 1 : 0), tri: x => Math.max(0, 1 - Math.abs(x)), sinc: x => (x ? sin(Math.PI * x) / (Math.PI * x) : 1),
};
const MANY = { max: Math.max, min: Math.min };
const INVERSE = { sin: Math.asin, cos: Math.acos, tan: Math.atan };
const CONST = { pi: Math.PI, e: Math.E }, VARS = new Set(['x', 'y', 't', 'theta']);
const NAMES = [...Object.keys(FN), ...Object.keys(MANY), ...Object.keys(CONST), ...VARS].sort((a, b) => b.length - a.length);
const PARTS = { '½': '1/2', '⅓': '1/3', '⅔': '2/3', '¼': '1/4', '¾': '3/4', '⅕': '1/5', '⅖': '2/5', '⅗': '3/5', '⅘': '4/5', '⅙': '1/6', '⅚': '5/6', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8' };
const UP = '⁰¹²³⁴⁵⁶⁷⁸⁹';

const SIZE = { hundred: 1e2, thousand: 1e3, lakh: 1e5, lakhs: 1e5, million: 1e6, crore: 1e7, crores: 1e7, billion: 1e9, trillion: 1e12 };
const nCr = (n, k) => { let c = 1; for (let i = 1; i <= k; i++) c = c * (n - k + i) / i; return Math.round(c); };

// The many ways a sum is written, in one plain form.
function plain(src) {
  let s = String(src).replace(/\\left|\\right|\\[,;! ]/g, '').replace(/\\(?:times|cdot)(?![a-zA-Z])/g, '*').replace(/\\div(?![a-zA-Z])/g, '/').replace(/\\(?:circ|degree)(?![a-zA-Z])/g, '°').replace(/\\[%$]/g, m => m[1]).replace(/\\operatorname\{(\w+)\}/g, '$1');
  s = s.replace(/(\d)\s*\\[dt]?frac\s*\{(\d+)\}\s*\{(\d+)\}/g, '($1+$2/$3)'); // 3½, written as LaTeX
  for (let i = 0, was = ''; i < 12 && s !== was; i++) { // from the inside out
    was = s;
    s = s.replace(/\\sqrt\s*\[(\d+)\]\s*\{([^{}]*)\}/g, '(($2)^(1/$1))').replace(/\\sqrt\s*\{([^{}]*)\}/g, 'sqrt($1)').replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '(($1)/($2))').replace(/([\^_])\{([^{}]*)\}/g, (_, c, t) => (c === '_' && /^\d+$/.test(t) ? `_${t}` : `${c}(${t})`));
  }
  s = s.replace(/\^\s*°/g, '°').replace(/\{/g, '(').replace(/\}/g, ')').replace(/\\/g, '').toLowerCase().replace(/^\s*(?:y|[a-z]\([a-z]\))\s*=(?!=)/, '');
  s = s.replace(/[$€£¥₹]/g, '').replace(/\*\*/g, '^').replace(/[×·∙⋅]/g, '*').replace(/÷/g, '/').replace(/[−–]/g, '-').replace(/π/g, 'pi').replace(/θ/g, 'theta').replace(/√/g, 'sqrt').replace(/\[/g, '(').replace(/\]/g, ')').replace(/arc(?=sin|cos|tan)/g, 'a').replace(/\bu(?=\()/g, 'step').replace(/(?<=\))u(?=\()/g, '*step');
  s = s.replace(/(\d*)\s*([½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])/g, (_, n, f) => (n ? `(${n}+${PARTS[f]})` : `(${PARTS[f]})`)).replace(/(⁻?)([⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g, (_, m, d) => `^(${m ? '-' : ''}${[...d].map(c => UP.indexOf(c)).join('')})`);
  s = /max|min/.test(s) ? s.replace(/(\d),(?=\d{3}(?!\d)\s*(?:,\s|\)))(?=.*,\s|.*\))/g, (m, d, at, all) => (/,\s/.test(all) ? d : m)) : s.replace(/(?<![\d.])\d{1,3}(?:,\d{2,3})*,\d{3}(?!\d)/g, m => m.replace(/,/g, '')); // 1,000 and 1,00,000
  s = s.replace(/(?<![\d.])\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?![\d.]*\d)/g, m => m.replace(/\D/g, '')); // 10 000
  s = s.replace(/\b0b([01]+)\b/g, (_, b) => String(parseInt(b, 2))).replace(/\b(\d+)\s*c\s*(\d+)\b/g, (_, n, k) => (Number(n) <= 200 ? String(nCr(Number(n), Number(k))) : _));
  s = s.replace(/(\d+\.?\d*|\.\d+)\s*(hundred|thousand|lakhs?|million|crores?|billion|trillion)\b/g, (_, n, w) => `(${n}*${SIZE[w]})`).replace(/(\d+\.?\d*)k\b/g, '($1*1000)');
  s = s.replace(/(?<![\d.^/])(\d+)\s+(\d+)\s*\/\s*(\d+)(?![\d.])/g, '($1+$2/$3)'); // 3 1/2 is three and a half
  s = s.replace(/(\d)\s*x\s*(?=\d)/g, '$1*').replace(/(\d)\s+x\s+(?=\()/g, '$1*').replace(/\be\^(-?[\d.]*)([a-z])(?![a-z^])/g, 'e^($1$2)').replace(/log_\(?(2|10)\)?/g, 'log$1').replace(/log_\(?(\d+)\)?\s*\(/g, '(1/ln($1))*ln(');
  s = s.replace(/\bof\b/g, '*').replace(/([\d)])\s*\/\/\s*(?=[\d(])/g, '$1#');
  const off = /^(.*[\d)])\s*([-+])\s*(\d+\.?\d*)\s*%\s*$/.exec(s); // "$50 - 20%" takes 20% of the 50
  if (off && !off[1].includes('%')) { let deep = 0; for (const c of off[1]) deep += c === '(' ? 1 : c === ')' ? -1 : 0; if (!deep) s = `(${off[1]})*(1${off[2]}${off[3]}/100)`; }
  return s.replace(/(\d+\.?\d*|\.\d+)\s*%(?!\s*[\d(])/g, '($1/100)');
}

function tokenize(src) {
  const s = plain(src), out = [];
  for (let i = 0; i < s.length;) {
    if (/\s/.test(s[i])) { i++; continue; }
    const n = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/.exec(s.slice(i));
    if (n) { out.push({ n: Number(n[0]) }); i += n[0].length; continue; }
    if ('+-*/^()|!°,%#'.includes(s[i])) { out.push({ op: s[i++] }); continue; }
    if (/^rad\b/.test(s.slice(i))) { i += 3; continue; }
    const name = NAMES.find(k => s.startsWith(k, i)) ?? (/^[a-z](?![a-z])/.test(s.slice(i)) ? s[i] : null); // one other letter is the variable: v, n, r
    if (!name) throw new Error(`Unexpected "${s[i]}" in formula`);
    out.push({ name, letter: !(name in FN) && !(name in MANY) && !(name in CONST) }); i += name.length;
  }
  return out;
}

const factorial = n => { if (!Number.isInteger(n) || n < 0 || n > 170) return NaN; let f = 1; for (let i = 2; i <= n; i++) f *= i; return f; };
// The cube root of -8 is -2: an odd root of a negative number exists.
function raise(a, b) {
  if (a >= 0 || Number.isInteger(b)) return a ** b;
  for (const q of [3, 5, 7, 9]) { const p = Math.round(b * q); if (Math.abs(b * q - p) < 1e-9) return (p % 2 ? -1 : 1) * Math.abs(a) ** b; }
  return NaN;
}

export function compile(src, { degrees = false } = {}) {
  const turn = degrees ? 180 / Math.PI : 1, back = f => (/^a(sin|cos|tan)$/.test(f) ? x => FN[f](x) * turn : FN[f]);
  const t = tokenize(src), env = { x: 0, y: 0 }, letters = new Set(t.filter(k => k.letter && k.name !== 'y').map(k => k.name));
  if (letters.size > 1) throw new Error('The formula has more than one variable');
  let i = 0, bars = 0;
  const op = o => t[i]?.op === o && ++i;
  const starts = () => t[i] && (t[i].op === undefined || t[i].op === '(' || (t[i].op === '|' && !bars));
  function sum() {
    let a = product();
    for (;;) {
      if (op('+')) { const l = a, r = product(); a = () => l() + r(); }
      else if (op('-')) { const l = a, r = product(); a = () => l() - r(); }
      else return a;
    }
  }
  function product() {
    let a = unary();
    for (;;) {
      if (op('*')) { const l = a, r = unary(); a = () => l() * r(); }
      else if (op('/')) { const l = a, r = unary(); a = () => l() / r(); }
      else if (op('%')) { const l = a, r = unary(); a = () => l() % r(); }
      else if (op('#')) { const l = a, r = unary(); a = () => Math.floor(l() / r()); }
      else if (starts()) { const l = a, r = power(); a = () => l() * r(); } // 2x, 3(x+1)
      else return a;
    }
  }
  function unary() {
    if (op('-')) { const a = unary(); return () => -a(); }
    if (op('+')) return unary();
    return power();
  }
  function power() {
    let a = atom();
    for (;;) {
      const v = a;
      if (op('!')) a = () => factorial(v()); else if (op('°')) a = () => v() * Math.PI / 180; else break;
    }
    if (!op('^')) return a;
    const b = unary();
    return () => raise(a(), b());
  }
  // sin 2x means sin(2x), and sin x cos x is a product of two.
  function bare() {
    let a = op('-') ? (b => () => -b())(power()) : power();
    while (t[i] && t[i].op === undefined && (t[i].n !== undefined || t[i].letter || t[i].name in CONST)) { const l = a, r = power(); a = () => l() * r(); }
    return a;
  }
  function atom() {
    const k = t[i++];
    if (!k) throw new Error('The formula ends too early');
    if (k.n !== undefined) return () => k.n;
    if (k.letter) return k.name === 'y' ? () => env.y : () => env.x;
    if (k.name in CONST) return () => CONST[k.name];
    if (k.name in MANY) {
      if (!op('(')) throw new Error('A bracket is missing');
      const list = [sum()];
      while (op(',')) list.push(sum());
      if (!op(')')) throw new Error('A bracket is not closed');
      return () => MANY[k.name](...list.map(f => f()));
    }
    if (k.name) {
      let f = back(k.name), up = null;
      if (op('^')) { // sin^2(x), and sin^-1(x) is the inverse
        const at = i, open = op('('), minus = op('-');
        if (minus && t[i]?.n === 1 && INVERSE[k.name] && (!open || t[i + 1]?.op === ')')) { i += open ? 2 : 1; const g = INVERSE[k.name]; f = x => g(x) * turn; } else { i = at; up = atom(); }
      }
      const a = t[i]?.op === '(' ? atom() : bare(), deg = op('°');
      const arg = deg ? () => a() * Math.PI / 180 : a;
      return up ? () => f(arg()) ** up() : () => f(arg());
    }
    if (k.op === '(' || k.op === '|') {
      const bar = k.op === '|', kept = bars;
      bars = bar ? bars + 1 : 0;
      const a = sum();
      bars = kept;
      if (!op(bar ? '|' : ')')) throw new Error('A bracket is not closed');
      return bar ? () => Math.abs(a()) : a;
    }
    throw new Error(`Unexpected "${k.op}"`);
  }
  const f = sum();
  if (i < t.length) throw new Error('The formula has extra parts');
  return (x, y = 0) => { env.x = x; env.y = y; return f(); };
}

export function evaluate(src, how) {
  if (tokenize(src).some(k => k.letter)) throw new Error('There is no number for x');
  return compile(src, how)(0);
}

// A curve for the graph: a formula in x, a line such as 2x + 3y = 6, or an upright line x = 3.
export function curve(src) {
  const s = String(src), at = s.indexOf('=');
  const named = /^\s*([a-wzA-Z])\s*=([^=]*)$/.exec(s); // v = 3t
  if (named && !/^[xy]$/i.test(named[1])) return { fn: compile(named[2]) };
  if (at < 0 || /^\s*(y|[a-z]\([a-z]\))\s*=[^=]*$/i.test(s)) { const fn = compile(s); if (tokenize(s).some(k => k.name === 'y')) throw new Error('The formula has a y in it'); return { fn }; }
  const l = compile(s.slice(0, at)), r = compile(s.slice(at + 1)), f = (x, y) => l(x, y) - r(x, y), k = [-1.3, 0.4, 2.7].map(x => f(x, 1) - f(x, 0));
  if ([-1.3, 0.4, 2.7].some((x, i) => Math.abs(f(x, 5) - f(x, 0) - 5 * k[i]) > 1e-6)) throw new Error('Only straight lines can be given this way');
  if (k.some(Boolean)) return { fn: x => { const d = f(x, 1) - f(x, 0); return d ? -f(x, 0) / d : NaN; } };
  const m = f(1, 0) - f(0, 0);
  if (!m || Math.abs(f(3, 0) - f(0, 0) - 3 * m) > 1e-6) throw new Error('This is not a line');
  return { at: -f(0, 0) / m };
}

// True when a curve really jumps between two points, and does not only climb fast.
export function jumps(fn, x0, x1) {
  let a = x0, b = x1, p = fn(a), q = fn(b);
  const whole = Math.abs(q - p);
  for (let i = 0; i < 24; i++) { const m = (a + b) / 2, v = fn(m); if (!Number.isFinite(v)) return true; if (Math.abs(v - p) > Math.abs(q - v)) { b = m; q = v; } else { a = m; p = v; } }
  return Math.abs(q - p) > whole / 2;
}

// Whole numbers are shown whole. Others keep three decimals at least, and lose the noise of computer sums.
export const pretty = n => {
  if (!Number.isFinite(n)) return 'undefined';
  if (Number.isInteger(n) && Math.abs(n) < 1e15) return String(n);
  const whole = Math.max(0, Math.floor(Math.log10(Math.abs(n))) + 1);
  return String(Number(n.toPrecision(Math.min(12, Math.max(6, whole + 3)))));
};
// Round steps for an axis, never more than fit on it.
export function ticks(from, to, step) {
  const out = [], first = Math.ceil(from / step - 1e-6);
  if (!(step > 0) || !Number.isFinite(first)) return out;
  for (let i = 0; i < 40; i++) { const v = (first + i) * step; if (v > to + step * 1e-6 || (out.length && v <= out.at(-1))) break; out.push(Number(v.toPrecision(12))); }
  return out;
}

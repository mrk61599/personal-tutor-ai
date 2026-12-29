// Turns a model's messy text stream into clean lesson steps.
import { fromSet, guess } from './art.js';
import { curve, evaluate, pretty } from './expr.js';
import { cleanPlan, MOST_POINTS } from './plan.js';
import { cleanMoves } from './motion.js';

// LaTeX commands that begin with a letter JSON also uses as an escape (\n, \t).
const N_CMDS = /^(abla|eq|e|u|ot|otin|eg|parallel|rightarrow|leftarrow)(?![a-z])/;
const T_CMDS = /^(imes|heta|an|anh|ext|extbf|extit|au|o|riangle|herefore|op|frac|ilde|hickapprox)(?![a-z])/;

// Models often write "\frac" in JSON where "\\frac" is needed. Double those backslashes.
// Models sometimes write LaTeX in a note and forget the dollar signs, which would show the raw code.
// A line that is only a formula is wrapped whole; inside a sentence, only the LaTeX itself is.
const LATEX = /\\[a-zA-Z]{2,}(?:\{[^{}]*\})*(?:[_^](?:\{[^{}]*\}|\w))*/g;
// $x$ is a formula. "$5 and $10" is money, and so is "a $5 fee ($)".
export const MATHS = '\\$(?![\\s,.;:)])(?!\\d[^$\\\\]*\\s[a-z]{3,})([^$]*[^\\s$])\\$(?!\\d)';
// **bold** loses its stars. 2**3 and **kwargs keep them.
export const unbold = s => s.replace(/(^|[\s(])\*\*(\S(?:[^*]*[^\s*])?)\*\*(?=$|[\s).,:;!?])/g, '$1$2');
function dollars(s) {
  return unbold(s).replace(/ ?(?<![-<])-+> ?/g, ' → ').split('\n').map(l => {
    const keep = l.replace(/\\\$/g, '\u0001'), bare = keep.replace(new RegExp(MATHS, 'g'), '');
    if (!/\\[a-zA-Z]{2,}/.test(bare)) return l;
    if (keep.includes('$')) return /[a-zA-Z]{3,}/.test(bare.replace(/\\text\{[^{}]*\}/g, '').replace(LATEX, '')) ? l : `$${keep.replace(/\$|\u0001/g, '\\$').replace(/(?<!\\)%/g, '\\%')}$`; // "$100 \times 5\% = $5": the signs are money
    const [, before, rest] = /^([^=\\]*=\s*)?(.*)$/.exec(l);
    if (/[a-zA-Z]{3,}/.test(rest.replace(/\\text\{[^{}]*\}/g, '').replace(LATEX, ''))) return l.replace(LATEX, m => '$' + m + '$');
    return (before ?? '') + '$' + rest + '$';
  }).join('\n');
}

const SIGNS = { Omega: 'Ω', omega: 'ω', mu: 'μ', Delta: 'Δ', delta: 'δ', theta: 'θ', Theta: 'Θ', pi: 'π', Pi: 'Π', alpha: 'α', beta: 'β', gamma: 'γ', Gamma: 'Γ', lambda: 'λ', Lambda: 'Λ', sigma: 'σ', Sigma: 'Σ', rho: 'ρ', phi: 'φ', varphi: 'φ', Phi: 'Φ', psi: 'ψ', Psi: 'Ψ', tau: 'τ', eta: 'η', epsilon: 'ε', varepsilon: 'ε', kappa: 'κ', nu: 'ν', xi: 'ξ', chi: 'χ', zeta: 'ζ', hbar: 'ℏ', ell: 'ℓ', partial: '∂', nabla: '∇', times: '×', cdot: '·', div: '÷', circ: '°', degree: '°', approx: '≈', sim: '~', equiv: '≡', propto: '∝', pm: '±', leq: '≤', le: '≤', geq: '≥', ge: '≥', ll: '≪', gg: '≫', neq: '≠', ne: '≠', infty: '∞', rightarrow: '→', to: '→', Rightarrow: '⇒', implies: '⇒', leftarrow: '←', leftrightarrow: '↔', rightleftharpoons: '⇌', int: '∫', sum: 'Σ', angle: '∠', perp: '⊥', parallel: '∥', cup: '∪', cap: '∩', in: '∈', notin: '∉', subset: '⊂', subseteq: '⊆', emptyset: '∅', forall: '∀', exists: '∃', land: '∧', wedge: '∧', lor: '∨', vee: '∨', neg: '¬', lnot: '¬', oplus: '⊕', cdots: '…', ldots: '…', dots: '…', prime: '′', left: '', right: '', quad: ' ', qquad: ' ', displaystyle: '', limits: '' };
const SMALL = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '-': '⁻', '−': '⁻', n: 'ⁿ', x: 'ˣ', i: 'ⁱ' }, DEEP = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', '+': '₊', '-': '₋', i: 'ᵢ', n: 'ₙ', x: 'ₓ' };
const all = (map, t) => ([...t].every(c => map[c]) ? [...t].map(c => map[c]).join('') : null);
const raised = t => all(SMALL, t) ?? `^(${t})`, sunk = t => (/^[a-z]{2,}$/i.test(t) ? null : all(DEEP, t)) ?? `_${t}`;
const WORDY = /\\(?:text|textbf|textit|mathrm|mathcal|mathbf|mathbb|mathit|operatorname|boxed|overline|vec|hat|bar)\s*\{([^{}]*)\}/g;
const MATH = new RegExp(MATHS, 'g');
const side = t => (/^[\w.√ᵢₙₓ₊₋₀-₉⁰¹²³⁴-⁹Ͱ-Ͽ]+$/.test(t.trim()) ? t.trim() : `(${t.trim()})`);
// LaTeX as ordinary characters, from the inside out.
function flatMath(m) {
  let s = m.replace(/\\ce\{((?:[^{}]|\{[^{}]*\})*)\}/g, (_, c) => c.replace(/\s*<->\s*|\s*<=>\s*/g, ' ⇌ ').replace(/\s*->\s*/g, ' → ').replace(/(?<=[A-Za-z)\]])(\d+)/g, '_$1')).replace(/\\\\?([{}])/g, (_, b) => (b === '{' ? '\u0003' : '\u0004')).replace(/\^\s*\{?\s*\\circ\s*\}?/g, '°').replace(/\\[ ,;:!]/g, ' ');
  for (let i = 0, was = ''; i < 12 && s !== was; i++) {
    was = s;
    s = s.replace(WORDY, '$1').replace(/\\([a-zA-Z]+)(?!\s*[\[{a-zA-Z])/g, (_, w) => SIGNS[w] ?? w).replace(/\\sqrt\s*\[3\]\s*\{([^{}]*)\}/g, (_, t) => `∛${side(t)}`).replace(/\\sqrt\s*\{([^{}]*)\}/g, (_, t) => `√${side(t)}`)
      .replace(/\^\s*\{([^{}]*)\}/g, (_, t) => raised(t)).replace(/_\s*\{([^{}]*)\}/g, (_, t) => sunk(t)).replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, (_, p, q) => `${side(p)}/${side(q)}`);
  }
  return s.replace(/\\([a-zA-Z]+)/g, (_, w) => SIGNS[w] ?? w).replace(/\\%/g, '%').replace(/(?<!=\s*)\{([^{},]*)\}/g, '$1').replace(/\u0003/g, '{').replace(/\u0004/g, '}');
}
// Small raised and lowered numbers: dm^3, 2e^-, CO_2.
const small = s => s.replace(/\^\(?(\d*[+−-])\)?(?![\w(])/g, (_, t) => raised(t)).replace(/\^(-?\d+)(?![\d.])/g, (_, t) => raised(t)).replace(/(?<=[A-Za-z)\]])_(\d{1,3})(?!\d)/g, (_, t) => sunk(t));
// Labels and units are plain text, so LaTeX in them becomes ordinary characters.
export const plainMath = s => small(flatMath(unbold(s).replace(/\\\$/g, '\u0001').replace(MATH, (_, m) => flatMath(m)).replace(/\$(?=.*\\)/g, ''))).replace(/\u0001/g, '$').replace(/ {2,}/g, ' ');
const label = (v, max) => plainMath(str(v, max * 2)).slice(0, max);

// What is said is read aloud, so no code may reach it.
const WORDS = { Omega: 'ohms', times: 'times', cdot: 'times', div: 'divided by', approx: 'is about', sim: 'is about', circ: 'degrees', degree: 'degrees', leq: 'is at most', le: 'is at most', geq: 'is at least', ge: 'is at least', neq: 'is not equal to', ne: 'is not equal to', pm: 'plus or minus', infty: 'infinity', rightarrow: 'gives', to: 'goes to', Rightarrow: 'so', implies: 'so', rightleftharpoons: 'is in balance with', int: 'the integral of', sum: 'the sum of', ln: 'the natural log of', log: 'the log of', sin: 'sine', cos: 'cosine', tan: 'tangent', cup: 'union', cap: 'intersection', in: 'is in', left: '', right: '', quad: '', hbar: 'h bar', varphi: 'phi', dots: 'and so on', ldots: 'and so on', cdots: 'and so on' };
const power = (_, p) => (p === '2' ? ' squared' : p === '3' ? ' cubed' : /^\d*[+−-]$/.test(p) ? ` ${p.slice(0, -1)} ${p.at(-1) === '+' ? 'plus' : 'minus'}` : ` to the power ${p.replace(/^[-−]/, 'minus ')}`);
function aloud(m) {
  let s = m.replace(/\\ce\{((?:[^{}]|\{[^{}]*\})*)\}/g, (_, c) => c.replace(/->/g, ' gives ')).replace(/\\[,;:! ]/g, ' ').replace(/\\mu\s*(?=[FAVmgLsHCW]\b)/g, 'micro').replace(/\^\s*\{?\s*\\circ\s*\}?/g, ' degrees')
    .replace(/(?<![\w)\]}])\^\{?(\d+)\}?(?:_\{?\d+\}?)?\s*([A-Z][a-z]?)/g, '$2 $1') // carbon 14
    .replace(/\b([1-7][spdf])\^\{?(\d{1,2})\}?/g, '$1 $2').replace(/\b([XYI])\^\{?([A-Ma-mw][+]?)\}?(?![a-z])/g, '$1 $2') // electron shells and genes are no powers
    .replace(/\\(sum|int|prod)\s*(?:\\limits)?\s*_(\{[^{}]*\}|\w)\s*\^(\{[^{}]*\}|\\?\w+)/g, (_, w, a, z) => ` the ${{ sum: 'sum', int: 'integral', prod: 'product' }[w]} from ${a.replace(/[{}]/g, '').replace('=', ' equals ')} to ${z.replace(/[{}\\]/g, '')} of `);
  for (let i = 0, was = ''; i < 12 && s !== was; i++) {
    was = s;
    s = s.replace(WORDY, '$1').replace(/(\d)\s*\\[dt]?frac\s*\{(\d+)\}\s*\{(\d+)\}/g, '$1 and $2 over $3').replace(/\\sqrt\s*\[3\]\s*\{([^{}]*)\}/g, ' the cube root of $1 ').replace(/\\sqrt\s*\{([^{}]*)\}/g, ' the square root of $1 ')
      .replace(/\^\s*\{([^{}]*)\}/g, power).replace(/_\s*\{([^{}]*)\}/g, ' $1').replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '$1 over $2');
  }
  return s.replace(/\^(\d*[+−-])(?![\w(])/g, power).replace(/\^(-?\d+|\w)/g, power).replace(/_(\w+)/g, ' $1');
}
export const spoken = s => (!/[$\\^]|_\{/.test(s) ? s : aloud(s.replace(/\\\$/g, '$').replace(/\\mathrm\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g, '$1').replace(MATH, (_, m) => m.replace(/\bm\/s\b/g, 'metres per second').replace(/\s*=\s*/g, ' equals ').replace(/\s*\/\s*/g, ' over ').replace(/\s*\*\s*/g, ' times ')))
  .replace(/\\%/g, '%').replace(/\\([a-zA-Z]+)/g, (_, w) => ` ${WORDS[w] ?? w} `).replace(/(\d)\$(?=[\s,.;:!?)]|$)/g, '$1 dollars').replace(/(?<!\d)\$(?!\s?\d)|\\/g, '').replace(/\$\s+(?=\d)/g, '$').replace(/\{(?!\d+\})|(?<!\{\d+)\}/g, '').replace(/ {2,}/g, ' ').replace(/ ([.,?!])/g, '$1').trim());

// A line of maths: "%" and "$" are signs here, not commands, and words keep their spaces.
// Fe + O2 -> Fe2O3 is a chemical equation: the numbers in it are small.
const KIND = '\\d*\\s?(?:[A-Z][a-z]?\\d*|\\((?:[A-Z][a-z]?\\d*)+\\)\\d*)+(?:\\^?\\{?\\d*[+-]\\}?)?(?:\\s?\\((?:s|l|g|aq)\\))?';
const REACTION = new RegExp(`^\\s*${KIND}(?:\\s\\+\\s${KIND})*\\s*(?:->|→|\\\\rightarrow|<->|⇌|\\\\rightleftharpoons)\\s*${KIND}(?:\\s\\+\\s${KIND})*\\s*$`);
export function mathLine(l) {
  if (/^\s*\$*\s*\\ce\{.*\}\s*\$*\s*$/.test(l)) return l.replace(/^[\s$]+|[\s$]+$/g, '');
  if (REACTION.test(l.replace(/\$/g, ''))) return `\\ce{${l.replace(/\$/g, '').replace(/→|\\rightarrow/, '->').replace(/⇌|\\rightleftharpoons|<->/, '<=>').trim()}}`;
  const whole = l.trim().replace(/^\$\$?([^$]*)\$\$?$/, '$1');
  let s = unbold(whole).replace(/\s*<->\s*/g, ' \\leftrightarrow ').replace(/\s*(?<![-<])->\s*/g, ' \\rightarrow ').replace(/(?<=\w)\*\*(?=[\w(])/g, '^').replace(/\\\$/g, '\u0001').replace(MATH, '\u0002$1\u0002');
  if (s.includes('\u0002')) s = s.split('\u0002').map((x, i) => (i % 2 || !x ? x : `\\text{${x}}`)).join(''); // words with formulas between them
  return s.replace(/\$/g, '\u0001').replace(/(?<!\\)%/g, '\\%').split(/(\\(?:text|textbf|mathrm|mathbf|operatorname|begin|end|color|ce)\{[^{}]*\}|\\[a-zA-Z]+)/)
    .map((x, i) => (i % 2 ? x : x.replace(/\s*(?<![A-Za-z_^{])[A-Za-z]{2,}(?:\s+[A-Za-z]+)*(?![A-Za-z}])\s*|(?<=\{)[A-Za-z]{2,}(?:\s+[A-Za-z]+)+(?=\})/g, m => (/\s/.test(m) && /\b([a-z]{4,}|of|if|and|or|is|to|in|for|per|the|at|by|from|are|so|then|with|but|not)\b/i.test(m) ? `\\text{${m}}` : m)))).join('').replace(/\u0001/g, '\\$');
}

export function repairEscapes(s) {
  const code = /"type"\s*:\s*"code"/.test(s); // program lines may begin with "e" or "to"
  let out = '', inside = false;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '"') inside = !inside;
    if (code && inside && s[i] === '\n') { out += '\\n'; continue; }
    if (s[i] !== '\\') { out += s[i] === '\n' || s[i] === '\t' || s[i] === '\r' ? ' ' : s[i]; continue; }
    const c = s[i + 1] ?? '';
    const rest = s.slice(i + 2, i + 16);
    let valid = false;
    if (c === '"' || c === '\\' || c === '/') valid = true;
    else if (c === 'u') valid = /^[0-9a-fA-F]{4}/.test(rest);
    else if (code && (c === 'n' || c === 't')) valid = true;
    else if (c === 'n') valid = !N_CMDS.test(rest) || (/^[eu](?![a-z])/.test(rest) && /[\p{L}.;:!?)]/u.test(s[i - 1] ?? '')); // "x \\ne y" is maths, "pan\\ne Inés" is a new line
    else if (c === 't') valid = !T_CMDS.test(rest);
    else if (c === 'b' || c === 'f' || c === 'r') valid = !/^[a-z]/i.test(rest);
    out += valid ? '\\' + c : '\\\\' + c;
    i++;
  }
  return out;
}

export function parseLoose(text) {
  for (const t of [repairEscapes(text), repairEscapes(text).replace(/,\s*([}\]])/g, '$1')]) {
    try { return JSON.parse(t); } catch { /* try the next repair */ }
  }
  return null;
}

// Feed text chunks in, get complete top-level {...} objects out.
export class ObjectStream {
  buf = ''; depth = 0; inStr = false; esc = false; start = -1; pos = 0;
  push(chunk) {
    this.buf += chunk;
    const found = [];
    for (; this.pos < this.buf.length; this.pos++) {
      const c = this.buf[this.pos];
      if (this.inStr) {
        if (this.esc) this.esc = false;
        else if (c === '\\') this.esc = true;
        else if (c === '"') this.inStr = false;
      } else if (c === '"' && this.depth) this.inStr = true;
      else if (c === '[' && this.depth === 1 && /^\{\s*"steps"\s*:\s*$/.test(this.buf.slice(this.start, this.pos))) {
        this.depth = 0; // {"steps":[ is only a wrapper: hand out the steps inside it as they arrive
      }
      else if (c === '{') { if (this.depth++ === 0) this.start = this.pos; }
      else if (c === '}' && this.depth && --this.depth === 0) {
        const obj = parseLoose(this.buf.slice(this.start, this.pos + 1));
        if (obj) found.push(obj);
        this.buf = this.buf.slice(this.pos + 1);
        this.pos = -1;
      }
    }
    return found;
  }
}

export function firstObject(text) {
  return new ObjectStream().push(text)[0] ?? null;
}

const str = (v, max = 400) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, max) : '');
// "1/3" is a number too.
const amount = (v, d) => (typeof v === 'string' && /^\s*[-+]?\d[\d,]*\.?\d*\s*(?:[a-zµ°%][a-z²³/%°]*)?\s*$/i.test(v) ? parseFloat(v.replace(/,/g, '')) : num(v, d)); // "3 cm"
const part = v => {
  if (typeof v === 'string' && /[a-zπ√*]/i.test(v)) { try { const n = evaluate(v); return Number.isFinite(n) ? n : undefined; } catch { return undefined; } } // "pi/2"
  const m = /^\s*(-?\d+)\s*\/\s*(\d+)\s*$/.exec(v); return m && Number(m[2]) ? Number(m[1]) / Number(m[2]) : num(v); };
const num = (v, d) => (v !== null && v !== '' && typeof v !== 'object' && Number.isFinite(Number(v)) ? Number(v) : d);
const arr = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
// Only path letters and numbers, and at least one line: no markup, and nothing that is only a starting point.
const isPath = (d, max) => typeof d === 'string' && d.length <= max && /^[Mm][\d\s.,+\-eMmLlHhVvCcSsQqTtAaZz]+$/.test(d)
  && /^[Mm][\s,]*[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?([\s,]+[-+]?|[-+]|(?=\.))[\d.]/.test(d) && (/[LlHhVvCcSsQqTtAa]/.test(d) || (d.match(/\d*\.?\d+/g) ?? []).length >= 4);
const pct = v => Math.min(100, Math.max(0, num(v, 50)));

// The most common isotope of hydrogen to krypton, for when the number of neutrons is not given.
const MASS = [0, 1, 4, 7, 9, 11, 12, 14, 16, 19, 20, 23, 24, 27, 28, 31, 32, 35, 40, 39, 40, 45, 48, 51, 52, 55, 56, 59, 58, 63, 64, 69, 74, 75, 80, 79, 84];

const hidden = b => (b.hide === true ? { hide: true } : {}); // homework: the student works it out
// Code keeps its spaces and lines.
const program = v => (typeof v === 'string' ? v.replace(/^\s*```(?:[^\n`]*\n)?|\n?```\s*$/g, '').replace(/\r/g, '').replace(/\t/g, '    ').replace(/^\n+|\s+$/g, '').split('\n').slice(0, 24).map(l => l.slice(0, 90)).join('\n') : '');
const gravity = b => { const g = num(b.g, 0); return g > 0 && g <= 300 && g !== 9.81 ? { g } : {}; };
const GAMETE = /^[A-Za-z][A-Za-z^_+-]{0,4}$/;

const boards = {
  title: b => str(b.text) && { text: str(b.text, 120) },
  photo: b => {
    const search = str(b.search, 90), img = typeof b.img === 'string' && b.img.length < 2_000_000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(b.img) ? b.img : '';
    return search && { search, kind: ['diagram', 'person'].includes(b.kind) ? b.kind : 'photo', caption: plainMath(str(b.caption, 90)),
      ...(img && { img, w: Math.min(900, num(b.w, 640)), h: Math.min(640, num(b.h, 420)), credit: str(b.credit, 160), page: /^https:\/\/(commons|upload)\.wikimedia\.org\/|^https:\/\/en\.wikipedia\.org\/|^https:\/\/bioicons\.com\//.test(b.page) ? str(b.page, 600) : '' }) };
  },
  icons: b => {
    const items = arr(b.items, 5).map(i => (typeof i === 'string' ? { icon: i } : i)).map(i => ({ icon: str(i?.icon, 40), n: Math.min(12, Math.max(0, Math.round(num(i?.n, 1)))), label: plainMath(str(i?.label, 40)),
      strokes: arr(i?.strokes, 24).filter(d => isPath(d, 3000)) })).filter(i => i.icon);
    return items.length && { items, arrows: b.arrows === true };
  },
  fraction: b => {
    const items = arr(b.items ?? [b], 4).map(f => { const m = typeof f === 'string' && /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(f); return m ? { n: m[1], d: m[2] } : f; }).map(f => ({ n: num(f?.n, -1), d: num(f?.d, 0), label: plainMath(str(f?.label, 40)) })).map(f => (f.label === `${f.n}/${f.d}` ? { ...f, label: '' } : f)).filter(f => Number.isInteger(f.n) && Number.isInteger(f.d) && f.d >= 1 && f.d <= 1000 && f.n >= 0 && f.n <= f.d * 3);
    return items.length && { items };
  },
  numberline: b => {
    const jumps = arr(b.jumps, 8).map(j => ({ from: part(j?.from), to: part(j?.to), label: plainMath(str(j?.label, 20)) })).filter(j => Number.isFinite(j.from) && Number.isFinite(j.to));
    const points = arr(b.points, 8).map(q => (typeof q !== 'object' ? { x: part(q), label: typeof q === 'string' && q.includes('/') ? str(q, 20) : '' } : { x: part(q?.x), label: plainMath(str(q?.label, 20)) || (typeof q?.x === 'string' && q.x.includes('/') ? str(q.x, 20) : '') })).filter(q => Number.isFinite(q.x));
    const all = [...jumps.flatMap(j => [j.from, j.to]), ...points.map(q => q.x)];
    const from = Math.min(num(b.from, 0), ...all), to = Math.max(num(b.to, 10), ...all);
    return to > from && to - from < 1e11 && { from, to, jumps, points };
  },
  count: b => {
    const x = num(b.a, 0), y = num(b.b, 0), op = { '×': '*', x: '*', '÷': '/', '−': '-' }[b.op] ?? b.op;
    const ok = Number.isInteger(x) && Number.isInteger(y) && x > 0 && y > 0 && ({ '+': x + y <= 60, '-': x <= 60 && x >= y, '*': x > 1 && y > 1 && x <= 12 && x * y <= 60, '/': y > 1 && x >= y && y <= 10 && x <= 60 })[op];
    return ok && { a: x, op, b: y, what: str(b.what, 24), ...hidden(b) };
  },
  balance: b => {
    // One block per item, up to eight. Longer sides are counted together: nine x become one block "9x", ones become a number.
    const side = v => {
      if (typeof v === 'string') v = v.replace(/\s+/g, '').replace(/([-−])/g, '+-').split('+').filter(Boolean);
      const all = arr(v, 60).map(t => label(t, 24)).filter(Boolean);
      if (all.length <= 8) return all;
      const letters = new Map();
      let sum = 0;
      for (const t of all) { if (/^[-+]?\d+(\.\d+)?$/.test(t)) sum += Number(t); else letters.set(t, (letters.get(t) ?? 0) + 1); }
      return [...[...letters].map(([t, n]) => (n > 1 ? (/^[a-z]/i.test(t) ? `${n}${t}` : `${n}(${t})`) : t)), ...(sum ? [pretty(sum)] : [])].slice(0, 8);
    }, left = side(b.left), right = side(b.right);
    return left.length && right.length && { left, right };
  },
  code: b => { const text = program(b.text ?? b.code ?? (Array.isArray(b.lines) ? b.lines.join('\n') : '')); return text && { text, lang: str(b.lang, 20) }; },
  text: b => str(b.text) && { text: dollars(str(b.text, 600)) },
  key: b => str(b.text) && { text: dollars(str(b.text, 400)) },
  math: b => {
    const lines = (Array.isArray(b.lines) ? b.lines : [b.latex ?? b.text])
      .map(l => mathLine(str(l, 300))).filter(Boolean).slice(0, 8);
    return lines.length && { lines };
  },
  list: b => {
    const items = arr(b.items, 10).map(i => dollars(str(i, 240))).filter(Boolean);
    return items.length && { items };
  },
  table: b => {
    const headers = arr(b.headers, 6).map(h => dollars(str(h, 80)));
    const rows = arr(b.rows, 12).filter(Array.isArray).map(r => r.slice(0, 6).map(c => dollars(str(c, 160))));
    return rows.length && { headers, rows };
  },
  graph: b => {
    const functions = arr(b.functions, 4)
      .map(f => (typeof f === 'string' ? { expr: f } : f)).filter(f => f && str(f.expr))
      .map(f => ({ expr: str(f.expr, 120), label: label(f.label, 40).replace(/^y\s*=\s*(?=(y|[a-z]\(x\))\s*=)/i, '') })).filter(f => { try { curve(f.expr); return true; } catch { return false; } }); // what cannot be read is not shown
    const points = arr(b.points, 10).filter(p => p && Number.isFinite(part(p.x)) && Number.isFinite(part(p.y)))
      .map(p => ({ x: part(p.x), y: part(p.y), label: label(p.label, 30) }));
    let xmin = part(b.xmin) ?? -5, xmax = part(b.xmax) ?? 5;
    if (xmin >= xmax) { xmin = -5; xmax = 5; }
    for (const p of points) { xmin = Math.min(xmin, p.x); xmax = Math.max(xmax, p.x); } // every point is on the graph
    return (functions.length || points.length) &&
      { functions, points, xmin, xmax, xlabel: label(b.xlabel, 30) || 'x', ylabel: label(b.ylabel, 30) || 'y' };
  },
  diagram: b => {
    const nodes = arr(b.nodes, 10).map(n => (typeof n === 'string' ? { id: n, label: n } : n))
      .filter(n => n && (str(n.id) || str(n.label)))
      .map(n => ({ id: str(n.id, 60) || str(n.label, 60), label: label(n.label, 60) || label(n.id, 60) }));
    const ids = new Set(nodes.map(n => n.id));
    const edges = arr(b.edges, 16).filter(e => e && ids.has(str(e.from, 60)) && ids.has(str(e.to, 60)))
      .map(e => ({ from: str(e.from, 60), to: str(e.to, 60), label: label(e.label, 40) }));
    return nodes.length > 1 && { layout: ['cycle', 'tree'].includes(b.layout) ? b.layout : 'flow', nodes, edges };
  },
  sketch: b => {
    const shapes = arr(b.shapes, 24).filter(s => s && ['line', 'arrow', 'circle', 'rect', 'label'].includes(s.kind))
      .map(s => ({
        kind: s.kind, x: pct(s.x), y: pct(s.y), x2: pct(s.x2), y2: pct(s.y2),
        r: Math.min(50, Math.max(1, num(s.r, 8))), w: Math.min(100, Math.max(1, num(s.w, 20))),
        h: Math.min(100, Math.max(1, num(s.h, 20))), text: label(s.text, 50),
      }));
    return shapes.length && { shapes };
  },
  // The tutor names the subject and its parts. The illustrator adds the strokes: plain path data, never markup.
  drawing: b => {
    const shade = c => (['chalk', 'yellow', 'blue', 'pink', 'green', 'orange', 'red', 'brown', 'purple', 'grey', 'dark'].includes(c) ? c : ''), color = c => shade(c) || 'chalk';
    const at = (v, max) => Math.min(max, Math.max(0, num(v, max / 2)));
    const moves = cleanMoves(b.moves), moved = i => Number.isInteger(i) && moves[i] && { m: i }; // which movement a line belongs to
    const parts = arr(b.parts, 40).map(p => (typeof p === 'string' ? { name: p } : p)).filter(p => p && typeof p === 'object').map(p => ({
      name: str((typeof p.label === 'string' && p.label) || p.name, 40),
      strokes: arr(p.strokes, 200).map(s => ({ d: str(s?.d, 12_001), color: s?.color === '' ? '' : color(s?.color), fill: s?.fill === true, ...(shade(s?.solid) && { solid: s.solid }), ...(shade(s?.wash) && { wash: s.wash }), ...(s?.w && { w: Math.min(14, Math.max(1, num(s.w, 2))) }), ...moved(s?.m) }))
        .filter(s => isPath(s.d, 12_000)),
      ...(Number.isInteger(p.z) && { z: p.z }), ...(str(p.was, 40) && { was: str(p.was, 40) }),
      ...(p.label && typeof p.label === 'object' && { label: { x: at(p.label.x, 600), y: at(p.label.y, 400), tx: at(p.label.tx, 600), ty: at(p.label.ty, 400), ...moved(p.label.m) } }),
    })).filter(p => p.name || p.strokes.length);
    const names = parts.map(p => p.name).filter(Boolean), done = parts.some(p => p.strokes.length);
    const own = fromSet(str(b.ready, 40), arr(b.parts, 40).map(p => str(typeof p === 'string' ? p : p?.was ?? p?.name, 40)).filter(Boolean)) ?? (done ? null : guess(str(b.subject, 160), names));
    const subject = str(b.subject, 160) || str(b.ready, 40).replace(/-/g, ' '), key = str(b.key, 60) || str(b.ready, 60);
    // Names in the language of the lesson, for a picture that is known by its English ones.
    if (own) { const said = new Map(arr(b.parts, 40).filter(p => p?.name && (p.was || typeof p.label === 'string')).map(p => [str(p.was ?? p.name, 40), str(p.was ? p.name : p.label, 40)])); for (const p of own.parts) if (said.get(p.name)) { p.was = p.name; p.name = said.get(p.name); } }
    return own ?? (subject && (parts.length || key) && { subject, ...(key && { key }), ...(moves.some(Boolean) && { moves }), parts });
  },
  atom: b => { const z = Math.round(num(b.protons, 0)); const ion = /^\s*(\d*)\s*([+−-])\s*$/.exec(b.charge), charge = ion ? Number(ion[1] || 1) * (ion[2] === '+' ? 1 : -1) : Math.round(num(b.charge, 0)); return z > 0 && z <= 36 && charge <= z && charge >= -4 && charge <= 8 && { protons: z, neutrons: Math.max(0, Math.min(60, Math.round(num(b.neutrons, MASS[z] - z)))), charge, name: label(b.name, 30).replace(/\s*[⁰¹²³⁴⁵⁶⁷⁸⁹]*[⁺⁻]$/, '') }; },
  // The numbers are shown as they were given. What cannot be drawn is left out, never changed to something else.
  wave: b => { const amplitude = amount(b.amplitude), wavelength = amount(b.wavelength, 2); return !(amplitude <= 0) && wavelength > 0 && { ...(amplitude && { amplitude }), wavelength, unit: label(b.unit, 8) || 'm' }; },
  projectile: b => { const speed = amount(b.speed, 20), height = amount(b.height, 0), angle = amount(b.angle, speed ? 45 : 0); return (speed > 0 || (speed === 0 && height > 0)) && speed < 1e6 && angle >= 0 && angle <= 90 && height >= 0 && height < 1e6 && (angle > 0 || height > 0) && { speed, angle, height, ...gravity(b), ...hidden(b) }; },
  incline: b => { const angle = amount(b.angle, 30), mass = amount(b.mass, 5); return angle > 0 && angle < 90 && mass > 0 && { angle, mass, friction: b.friction === true, ...gravity(b), ...hidden(b) }; },
  triangle: b => {
    const [p, q, r] = ['a', 'b', 'c'].map(k => amount(b[k], 0));
    return p > 0 && q > 0 && r > 0 && p + q > r && p + r > q && q + r > p && { a: p, b: q, c: r, labels: arr(b.labels, 3).map(l => label(l, 16)), ...hidden(b) };
  },
  // A bare sin(30) in a sum means degrees, and is shown that way.
  calc: b => {
    let expr = str(b.expr, 160), name = label(b.label, 60), unit = label(b.unit, 20);
    const given = /^([^=]*[a-z][^=]*)=(?!=)\s*([^=]+)$/i.exec(expr), solved = !expr.includes('?') && /^([^=]*\d[^=]*)=\s*[-\d.,\s$€£¥₹%]*\d[\d.,\s%]*([a-z][a-z²³ /]*)?$/i.exec(expr); // "F = 5 * 10", and "5 * 10 = 50"
    if (given && !works(given[1])) { expr = given[2].trim(); name ||= label(given[1].trim(), 60); } else if (solved && works(solved[1])) { expr = solved[1].trim(); unit ||= label(solved[2]?.replace(/^(lakhs?|crores?|million|billion)$/i, ''), 20); }
    const share = /^(.*\S)\s*(?:[*×]|\\times)\s*100\s*%\s*$/.exec(expr); // as a percentage
    if (share) { expr = `${share[1]} * 100`; unit = '%'; }
    if (/°/.test(expr) && !/sin|cos|tan/i.test(expr)) { expr = expr.replace(/°/g, ''); unit ||= '°'; } // 180° - 60° is a sum of degrees
    expr = expr.replace(/\b(sin|cos|tan)(\s*\^\s*\d+)?\s*\(([^()a-z°π]*)\)(?!\s*°)/gi, (m, f, up, arg) => {
      let v = 0; try { v = Math.abs(evaluate(arg)); } catch { return m; }
      return Number.isInteger(v * 2) && v >= 4 && !/[*/]/.test(arg) ? `${f}${up ?? ''}(${/^\s*-?[\d.]+\s*$/.test(arg) ? `${arg.trim()}°` : `(${arg})°`})` : v ? `${f}${up ?? ''}(${arg.trim()} rad)` : m; // and what is not in degrees says so
    });
    const coin = /[$€£¥₹]/.exec(expr)?.[0];
    if (coin && !/\/\s*\(*\s*[$€£¥₹]/.test(expr) && !/[$€£¥₹%]/.test(unit)) unit = unit && !/^(dollars?|euros?|pounds?|rupees?|yen)$/i.test(unit) ? `${coin} ${unit}` : coin; // money by money is a plain number
    if (!expr || /^\s*[-+]?[\d.,\s$€£¥₹]*$/.test(expr)) return null; // a single number is not a sum
    return { expr, ...hidden(b), label: name, unit };
  },
  chart: b => {
    const bars = arr(b.bars, 10).filter(x => x && Number.isFinite(num(x.value)))
      .map(x => ({ label: plainMath(str(x.label, 40)), value: num(x.value) }));
    return bars.length > 1 && { bars, unit: plainMath(str(b.unit, 30)) };
  },
  molecule: b => /^[A-Za-z0-9@+\-[\]()=#$:/\\.%*]{1,200}$/.test(str(b.smiles)) && { smiles: str(b.smiles, 200), name: str(b.name, 60) },
  // Bb and bb, two genes at once (RrYy), or lists of what each parent can pass on: ["X^H","X^h"] and ["X^h","Y"].
  punnett: b => {
    const more = { dominant: str(b.dominant, 40), recessive: str(b.recessive, 40), ...hidden(b) };
    const tidy = v => str(v, 24).replace(/[ᴬ-ᵛʰʷ]/g, c => `^${c.normalize('NFKD')}`).replace(/[$\s\\]/g, '').replace(/\^\{([^}]*)\}/g, '^$1'), split = t => t.match(/[A-Za-z](?:\^[A-Za-z0-9][+-]?|\^[+-])?/g) ?? [];
    const words = [b.parent1, b.parent2].map(p => (Array.isArray(p) ? null : tidy(p))), lists = [b.parent1, b.parent2].map((p, i) => (words[i] === null ? arr(p, 4).map(tidy) : words[i].includes('^') || /^[XY]{2}$/.test(words[i]) ? split(words[i]) : words[i].length === 2 ? [...words[i]] : []));
    const plain = l => l.length === 2 && l.every(g => /^[A-Za-z]$/.test(g)) && l[0].toLowerCase() === l[1].toLowerCase(), linked = lists.flat().some(g => /^X/.test(g));
    if (lists.every(plain) && lists[0][0].toLowerCase() === lists[1][0].toLowerCase() && !linked) return { parent1: lists[0].join(''), parent2: lists[1].join(''), ...more };
    // All four combinations of two genes: that is one parent, RrYy.
    const both = l => { const at = i => [...new Set(l.map(g => g[i]))].sort(), [p, q] = [at(0), at(1)]; return l.length === 4 && l.every(g => /^[A-Za-z]{2}$/.test(g)) && p.length <= 2 && q.length <= 2 ? `${p[0]}${p[1] ?? p[0]}${q[0]}${q[1] ?? q[0]}` : ''; };
    const [p1, p2] = lists.map((l, i) => both(l) || (words[i] ?? '')), pairs = p => p.match(/../g) ?? [], ok = p => /^([A-Za-z]{2}){2}$/.test(p) && pairs(p).every(g => g[0].toLowerCase() === g[1].toLowerCase());
    if (lists.every(plain) && !linked) return false; // two different genes
    if (ok(p1) && ok(p2)) return pairs(p1).every((g, i) => g[0].toLowerCase() === pairs(p2)[i][0].toLowerCase()) && { parent1: p1, parent2: p2, ...more };
    return lists.every(l => l.length > 1 && l.every(g => GAMETE.test(g))) && { parent1: lists[0], parent2: lists[1], ...more };
  },
  // Parts in a row. A list inside the list is a group of branches side by side.
  circuit: b => {
    const named = v => label(v, 14).replace(/^(VOLTAGE|FIRST|BRANCH \d)$/, ''); // the words of the example
    const one = p => { const kind = str(p?.kind, 20).toLowerCase().replace(/^(light )?bulb$/, 'lamp').replace(/^(led|zener( diode)?|light.emitting diode)$/, 'diode').replace(/^(thermistor|ldr|variable resistor|rheostat|potentiometer|fuse|heater)$/, 'resistor').replace(/^coil$/, 'inductor'); return ['resistor', 'lamp', 'switch', 'capacitor', 'ammeter', 'voltmeter', 'motor', 'diode', 'inductor'].includes(kind) && { kind, label: named(p.label) || (/^(thermistor|ldr|variable|rheostat|potent|fuse|heater|led|zener)/i.test(p.kind) ? str(p.kind, 14) : ''), ...(kind === 'switch' && p.open === true && { open: true }) }; };
    const parts = arr(b.parts, 6).map(p => { const list = Array.isArray(p) ? p : Array.isArray(p?.parallel) ? p.parallel : null; if (!list) return one(p); const g = arr(list, 4).map(one); return list.length <= 4 && g.every(Boolean) ? (g.length > 1 ? g : g[0]) : null; });
    // A part that cannot be drawn makes it another circuit: then there is none.
    return parts.length && b.parts.length <= 6 && parts.every(Boolean) && { source: named(typeof b.source === 'object' ? b.source?.label : b.source), parts };
  },
  clock: b => { const h = num(b.hour, -1), m = num(b.minute, 0); return Number.isInteger(h) && h >= 0 && h <= 24 && Number.isInteger(m) && m >= 0 && m < 60 && { hour: h, minute: m, ...hidden(b) }; },
  // A beam from 0 to its length. Loads push down: at one place, or spread out from one place to another.
  beam: b => {
    const length = amount(b.length, 0), unit = (label(b.unit, 8) || 'kN').replace(/\s*(\/|per )\s*m$/, ''), inside = x => x >= 0 && x <= length;
    const supports = arr(b.supports, 3).map(s => { const kind = str(s?.kind).toLowerCase(); return { x: amount(s?.x), kind: ['pin', 'roller', 'fixed'].includes(kind) ? kind : 'pin' }; });
    const loads = arr(b.loads, 8).map(l => {
      const size = amount(l?.size), spread = Number.isFinite(amount(l?.to)), a = spread ? amount(l.from ?? l.x, 0) : amount(l?.x ?? l?.from), z = amount(l?.to);
      return { size, x: spread ? Math.min(a, z) : a, ...(spread && { to: Math.max(a, z) }) };
    });
    // A load or support that cannot be drawn would change every number: then there is no beam at all.
    if (b.supports?.length > 3 || b.loads?.length > 8 || !supports.every(s => inside(s.x)) || !loads.every(l => l.size && inside(l.x) && (l.to === undefined || (inside(l.to) && l.to > l.x)))) return null;
    return length > 0 && supports.length && loads.length && { length, unit, supports, loads, ...hidden(b) };
  },
  timeline: b => {
    const events = arr(b.events, 14).map(e => ({ when: str(e?.when, 24).replace(/^-(\d+)$/, '$1 BC'), text: str(e?.text, 120) })).filter(e => e.when && e.text);
    return events.length > 1 && { events };
  },
  map: b => {
    const groups = arr(b.groups, 4).map(g => ({ label: str(g?.label, 50), countries: arr(g?.countries, 60).map(c => str(c, 50)).filter(Boolean) }))
      .filter(g => g.countries.length);
    return groups.length && { groups };
  },
};

// What the model needs to remember of a picture: what it showed, not its strokes or pixels.
export function slim(b) {
  if (!b) return b;
  if (b.type === 'photo') return { type: 'photo', search: b.search, caption: b.caption };
  if (b.type === 'icons') return { ...b, items: b.items.map(({ strokes, ...i }) => i) };
  if (b.type === 'drawing') return { type: 'drawing', ...(b.ready || b.key ? { ready: b.ready ?? b.key } : { subject: b.subject }), parts: b.parts.filter(p => p.name).map(p => p.was ?? p.name) };
  return b;
}

const WRITTEN = new Set(['title', 'text', 'math', 'key', 'list', 'table', 'calc', 'code']);
// 1/10, 3/4 or \frac{1}{10} in a note: the app shows each one as a cut-up bar.
function fractionsIn(lines) {
  const found = new Map();
  for (const m of lines.join('\n').matchAll(/\\d?frac\{(\d{1,2})\}\{(\d{1,2})\}|(?<![\d/.\w^])(\d{1,2})\/(\d{1,2})(?![\d/.\w])/g)) {
    const n = Number(m[1] ?? m[3]), d = Number(m[2] ?? m[4]);
    if (n > 0 && d > 1 && d <= 20 && n <= d * 2 && n % d) found.set(`${n}/${d}`, { n, d, label: '' });
  }
  return [...found.values()].slice(0, 3);
}

const works = e => { try { return Number.isFinite(evaluate(e)); } catch { return false; } };
export const sides = e => { const m = /^([^=]+)==?([^=]+)$/.exec(e); return m && works(m[1]) && works(m[2]) ? [evaluate(m[1]), evaluate(m[2])] : null; };

export function cleanStep(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const step = { say: spoken(str(raw.say, 1200)) };
  let b = raw.board;
  if (b?.type === 'text' && typeof b.text === 'string' && /^\s*```/.test(b.text)) b = { ...b, type: 'code' };
  if (b?.type === 'count' && !boards.count(b) && /^[-+*/×÷x−]$/.test(b.op) && num(b.a, 0) > 0 && num(b.b, 0) > 0) b = { ...b, type: 'calc', expr: `${b.a} ${b.op} ${b.b}` }; // too many to count
  if (b?.type === 'calc' && str(b.expr).includes('?')) b = { type: 'math', lines: [str(b.expr, 160)] }; // 3 + ? = 8
  if (b?.type === 'calc' && b.expr && !works(b.expr) && !sides(str(b.expr, 160))) { const c = boards.calc(b); if (c && !works(c.expr)) b = { type: 'math', lines: [`${c.label ? `\\text{${c.label.replace(/[{}\\$]/g, '')}: }` : ''}${c.expr}`] }; } // letters in it: a formula, not a sum
  if (b && typeof b === 'object' && Object.hasOwn(boards, b.type)) {
    const clean = boards[b.type](b);
    if (clean) {
      step.board = { type: b.type, ...clean };
      const note = !WRITTEN.has(b.type) && dollars(str(b.note, 160)), seen = ['text', 'math', 'key', 'list'].includes(b.type) && fractionsIn(b.type === 'math' ? clean.lines : b.type === 'list' ? clean.items : [clean.text]);
      if (note) step.board.note = note;
      if (seen?.length) step.board.seen = seen;
    }
  }
  const point = Number(raw.point); // which point of the lesson plan it teaches
  if (raw.point && Number.isInteger(point) && point > 0 && point <= MOST_POINTS) step.point = point;
  if (raw.ask === true) step.ask = true;
  if (raw.done === true) step.done = true;
  return step.say || step.board || step.done ? step : null;
}

export function cleanRecap(raw) {
  const quiz = arr(raw?.quiz, 6).map(q => ({
    question: str(q?.question), options: arr(q?.options, 5).map(o => str(o, 200)).filter(Boolean),
    answer: num(q?.answer, -1), why: str(q?.why),
  })).filter(q => q.question && q.options.length > 1 && Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.options.length);
  const cards = arr(raw?.cards, 10).map(c => ({ front: str(c?.front), back: str(c?.back) })).filter(c => c.front && c.back);
  const notes = arr(raw?.notes, 10).map(n => str(n)).filter(Boolean);
  return notes.length || quiz.length || cards.length ? { notes, quiz, cards } : null;
}

export function cleanCourse(raw) {
  const lessons = arr(raw?.lessons, 12).map(l => ({ title: str(l?.title, 120), goal: str(l?.goal, 240) })).filter(l => l.title);
  return lessons.length ? { title: str(raw.title, 120) || 'Course', lessons } : null;
}

// A lesson file someone shared: keep only fields the app knows, in the shapes it expects.
export function cleanLesson(raw) {
  if (!raw || typeof raw !== 'object' || !str(raw.topic)) return null;
  const history = arr(raw.history, 400).map(h => (h?.role === 'tutor'
    ? { role: 'tutor', steps: arr(h.steps, 60).map(cleanStep).filter(Boolean) }
    : { role: 'student', text: str(h?.text, 4000), interrupted: h?.interrupted === true }));
  return {
    topic: str(raw.topic, 4000), ...(str(raw.title) && { title: str(raw.title, 120) }), mode: ['topic', 'homework', 'exam'].includes(raw.mode) ? raw.mode : 'topic',
    level: str(raw.level, 60) || 'high school', language: str(raw.language, 40) || 'English',
    notes: str(raw.notes, 6000), ...(cleanPlan(raw.plan) && { plan: cleanPlan(raw.plan) }), history, recap: cleanRecap(raw.recap),
  };
}

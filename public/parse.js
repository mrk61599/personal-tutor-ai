// Turns a model's messy text stream into clean lesson steps.
import { fromSet, guess } from './art.js';

// LaTeX commands that begin with a letter JSON also uses as an escape (\n, \t).
const N_CMDS = /^(abla|eq|e|u|ot|otin|eg|i|mid|parallel|rightarrow|leftarrow)(?![a-z])/;
const T_CMDS = /^(imes|heta|an|anh|ext|extbf|extit|au|o|riangle|herefore|op|frac|ilde|hickapprox)(?![a-z])/;

// Models often write "\frac" in JSON where "\\frac" is needed. Double those backslashes.
// Models sometimes write LaTeX in a note and forget the dollar signs, which would show the raw code.
// A line that is only a formula is wrapped whole; inside a sentence, only the LaTeX itself is.
const LATEX = /\\[a-zA-Z]{2,}(?:\{[^{}]*\})*(?:[_^](?:\{[^{}]*\}|\w))*/g;
function dollars(s) {
  return s.split('\n').map(l => {
    if (l.includes('$') || !/\\[a-zA-Z]{2,}/.test(l)) return l;
    const [, before, rest] = /^([^=\\]*=\s*)?(.*)$/.exec(l);
    if (/[a-zA-Z]{3,}/.test(rest.replace(/\\text\{[^{}]*\}/g, '').replace(LATEX, ''))) return l.replace(LATEX, m => '$' + m + '$');
    return (before ?? '') + '$' + rest + '$';
  }).join('\n');
}

const SIGNS = { Omega: 'Ω', omega: 'ω', mu: 'μ', Delta: 'Δ', theta: 'θ', pi: 'π', alpha: 'α', beta: 'β', lambda: 'λ', times: '×', cdot: '·', div: '÷', circ: '°', approx: '≈' };
// Labels and units are plain text, so LaTeX in them becomes ordinary characters.
// $x$ is a formula. "$5 and $10" is money.
const MATH = /\$(?!\s)([^$]*[^\s$])\$(?!\d)/g;
export const plainMath = s => s.replace(MATH, '$1').replace(/\$(?=.*\\)/g, '').replace(/\\(?:text|mathrm|mathcal|mathbf)\{([^{}]*)\}/g, '$1')
  .replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, '$1/$2').replace(/\\([a-zA-Z]+)/g, (_, w) => SIGNS[w] ?? '').replace(/\\[ ,;!]/g, ' ').replace(/\^?\{([^{}]*)\}/g, '$1');

// What is said is read aloud, so no code may reach it.
const WORDS = { Omega: 'ohms', times: 'times', cdot: 'times', div: 'divided by', approx: 'is about', circ: 'degrees' };
export const spoken = s => (!/[$\\]/.test(s) ? s : s.replace(/\\(?:text|mathrm|mathcal|mathbf)\{([^{}]*)\}/g, '$1')
  .replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, '$1 over $2').replace(MATH, (_, m) => m.replace(/\s*=\s*/g, ' equals ').replace(/\s*\/\s*/g, ' over ').replace(/\s*\*\s*/g, ' times ').replace(/\^\{?2\}?/g, ' squared').replace(/\^\{?3\}?/g, ' cubed').replace(/_\{?(\w+)\}?/g, ' $1'))
  .replace(/\\([a-zA-Z]+)/g, (_, w) => ` ${WORDS[w] ?? w} `).replace(/\$(?!\d)|\\/g, '').replace(/ {2,}/g, ' ').replace(/ ([.,?!])/g, '$1').trim());

export function repairEscapes(s) {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== '\\') { out += s[i] === '\n' || s[i] === '\t' || s[i] === '\r' ? ' ' : s[i]; continue; }
    const c = s[i + 1] ?? '';
    const rest = s.slice(i + 2, i + 16);
    let valid = false;
    if (c === '"' || c === '\\' || c === '/') valid = true;
    else if (c === 'u') valid = /^[0-9a-fA-F]{4}/.test(rest);
    else if (c === 'n') valid = !N_CMDS.test(rest);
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
const num = (v, d) => (v !== null && v !== '' && typeof v !== 'object' && Number.isFinite(Number(v)) ? Number(v) : d);
const arr = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
// Only path letters and numbers, and at least one line: no markup, and nothing that is only a starting point.
const isPath = (d, max) => typeof d === 'string' && d.length <= max && /^[Mm][\d\s.,+\-eMmLlHhVvCcSsQqTtAaZz]+$/.test(d)
  && /^[Mm][\s,]*[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?([\s,]+[-+]?|[-+]|(?=\.))[\d.]/.test(d) && (/[LlHhVvCcSsQqTtAa]/.test(d) || (d.match(/\d*\.?\d+/g) ?? []).length >= 4);
const pct = v => Math.min(100, Math.max(0, num(v, 50)));

// The most common isotope of hydrogen to krypton, for when the number of neutrons is not given.
const MASS = [0, 1, 4, 7, 9, 11, 12, 14, 16, 19, 20, 23, 24, 27, 28, 31, 32, 35, 40, 39, 40, 45, 48, 51, 52, 55, 56, 59, 58, 63, 64, 69, 74, 75, 80, 79, 84];

const boards = {
  title: b => str(b.text) && { text: str(b.text, 120) },
  photo: b => {
    const search = str(b.search, 90), img = typeof b.img === 'string' && b.img.length < 2_000_000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(b.img) ? b.img : '';
    return search && { search, kind: ['diagram', 'person'].includes(b.kind) ? b.kind : 'photo', caption: plainMath(str(b.caption, 90)),
      ...(img && { img, w: Math.min(900, num(b.w, 640)), h: Math.min(640, num(b.h, 420)), credit: str(b.credit, 160), page: /^https:\/\/(commons|upload)\.wikimedia\.org\/|^https:\/\/en\.wikipedia\.org\/|^https:\/\/bioicons\.com\//.test(b.page) ? str(b.page, 600) : '' }) };
  },
  icons: b => {
    const items = arr(b.items, 5).map(i => (typeof i === 'string' ? { icon: i } : i)).map(i => ({ icon: str(i?.icon, 40), n: Math.min(12, Math.max(1, Math.round(num(i?.n, 1)))), label: plainMath(str(i?.label, 40)),
      strokes: arr(i?.strokes, 24).filter(d => isPath(d, 3000)) })).filter(i => i.icon);
    return items.length && { items, arrows: b.arrows === true };
  },
  fraction: b => {
    const items = arr(b.items ?? [b], 4).map(f => ({ n: Math.round(num(f?.n, -1)), d: Math.round(num(f?.d, 0)), label: plainMath(str(f?.label, 40)) })).map(f => (f.label === `${f.n}/${f.d}` ? { ...f, label: '' } : f)).filter(f => f.d >= 1 && f.d <= 24 && f.n >= 0 && f.n <= f.d * 3);
    return items.length && { items };
  },
  numberline: b => {
    const jumps = arr(b.jumps, 8).map(j => ({ from: num(j?.from), to: num(j?.to), label: plainMath(str(j?.label, 20)) })).filter(j => Number.isFinite(j.from) && Number.isFinite(j.to));
    const points = arr(b.points, 8).map(q => (typeof q === 'number' ? { x: q, label: '' } : { x: num(q?.x), label: plainMath(str(q?.label, 20)) })).filter(q => Number.isFinite(q.x));
    const all = [...jumps.flatMap(j => [j.from, j.to]), ...points.map(q => q.x)];
    const from = Math.min(num(b.from, 0), ...all), to = Math.max(num(b.to, 10), ...all);
    return to > from && to - from < 1e7 && { from, to, jumps, points };
  },
  count: b => {
    const x = Math.round(num(b.a, 0)), y = Math.round(num(b.b, 0)), op = { '×': '*', x: '*', '÷': '/', '−': '-' }[b.op] ?? b.op;
    const ok = x > 0 && y > 0 && ({ '+': x + y <= 60, '-': x <= 60 && x >= y, '*': x > 1 && y > 1 && x <= 10 && x * y <= 60, '/': y > 1 && x % y === 0 && y <= 10 && x <= 60 })[op];
    return ok && { a: x, op, b: y, what: str(b.what, 24) };
  },
  balance: b => {
    // One block per item, up to eight. Longer sides are counted together: nine x become one block "9x", ones become a number.
    const side = v => {
      const all = arr(v, 60).map(t => plainMath(str(t, 14))).filter(Boolean);
      if (all.length <= 8) return all;
      const letters = new Map();
      let sum = 0;
      for (const t of all) { if (/^[-+]?\d+(\.\d+)?$/.test(t)) sum += Number(t); else letters.set(t, (letters.get(t) ?? 0) + 1); }
      return [...[...letters].map(([t, n]) => (n > 1 ? (/^[a-z]/i.test(t) ? `${n}${t}` : `${n}(${t})`) : t)), ...(sum ? [String(sum)] : [])].slice(0, 8);
    }, left = side(b.left), right = side(b.right);
    return left.length && right.length && { left, right };
  },
  text: b => str(b.text) && { text: dollars(str(b.text, 600)) },
  key: b => str(b.text) && { text: dollars(str(b.text, 400)) },
  math: b => {
    const lines = (Array.isArray(b.lines) ? b.lines : [b.latex ?? b.text])
      .map(l => str(l, 300).replace(/^\$+|\$+$/g, '')).filter(Boolean).slice(0, 8);
    return lines.length && { lines };
  },
  list: b => {
    const items = arr(b.items, 10).map(i => str(i, 240)).filter(Boolean);
    return items.length && { items };
  },
  table: b => {
    const headers = arr(b.headers, 6).map(h => str(h, 80));
    const rows = arr(b.rows, 12).filter(Array.isArray).map(r => r.slice(0, 6).map(c => str(c, 160)));
    return rows.length && { headers, rows };
  },
  graph: b => {
    const functions = arr(b.functions, 4)
      .map(f => (typeof f === 'string' ? { expr: f } : f)).filter(f => f && str(f.expr))
      .map(f => ({ expr: str(f.expr, 120), label: str(f.label, 40) }));
    const points = arr(b.points, 10).filter(p => p && Number.isFinite(num(p.x)) && Number.isFinite(num(p.y)))
      .map(p => ({ x: num(p.x), y: num(p.y), label: str(p.label, 30) }));
    let xmin = num(b.xmin, -5), xmax = num(b.xmax, 5);
    if (xmin >= xmax) { xmin = -5; xmax = 5; }
    for (const p of points) { xmin = Math.min(xmin, p.x); xmax = Math.max(xmax, p.x); } // every point is on the graph
    return (functions.length || points.length) &&
      { functions, points, xmin, xmax, xlabel: str(b.xlabel, 30) || 'x', ylabel: str(b.ylabel, 30) || 'y' };
  },
  diagram: b => {
    const nodes = arr(b.nodes, 10).map(n => (typeof n === 'string' ? { id: n, label: n } : n))
      .filter(n => n && (str(n.id) || str(n.label)))
      .map(n => ({ id: str(n.id, 60) || str(n.label, 60), label: str(n.label, 60) || str(n.id, 60) }));
    const ids = new Set(nodes.map(n => n.id));
    const edges = arr(b.edges, 16).filter(e => e && ids.has(str(e.from, 60)) && ids.has(str(e.to, 60)))
      .map(e => ({ from: str(e.from, 60), to: str(e.to, 60), label: str(e.label, 40) }));
    return nodes.length > 1 && { layout: ['cycle', 'tree'].includes(b.layout) ? b.layout : 'flow', nodes, edges };
  },
  sketch: b => {
    const shapes = arr(b.shapes, 24).filter(s => s && ['line', 'arrow', 'circle', 'rect', 'label'].includes(s.kind))
      .map(s => ({
        kind: s.kind, x: pct(s.x), y: pct(s.y), x2: pct(s.x2), y2: pct(s.y2),
        r: Math.min(50, Math.max(1, num(s.r, 8))), w: Math.min(100, Math.max(1, num(s.w, 20))),
        h: Math.min(100, Math.max(1, num(s.h, 20))), text: str(s.text, 50),
      }));
    return shapes.length && { shapes };
  },
  // The tutor names the subject and its parts. The illustrator adds the strokes: plain path data, never markup.
  drawing: b => {
    const shade = c => (['chalk', 'yellow', 'blue', 'pink', 'green', 'orange', 'red', 'brown', 'purple', 'grey', 'dark'].includes(c) ? c : ''), color = c => shade(c) || 'chalk';
    const at = (v, max) => Math.min(max, Math.max(0, num(v, max / 2)));
    const parts = arr(b.parts, 40).map(p => (typeof p === 'string' ? { name: p } : p)).filter(p => p && typeof p === 'object').map(p => ({
      name: str((typeof p.label === 'string' && p.label) || p.name, 40),
      strokes: arr(p.strokes, 200).map(s => ({ d: str(s?.d, 12_001), color: s?.color === '' ? '' : color(s?.color), fill: s?.fill === true, ...(shade(s?.solid) && { solid: s.solid }), ...(shade(s?.wash) && { wash: s.wash }), ...(s?.w && { w: Math.min(14, Math.max(1, num(s.w, 2))) }) }))
        .filter(s => isPath(s.d, 12_000)),
      ...(Number.isInteger(p.z) && { z: p.z }), ...(str(p.was, 40) && { was: str(p.was, 40) }),
      ...(p.label && typeof p.label === 'object' && { label: { x: at(p.label.x, 600), y: at(p.label.y, 400), tx: at(p.label.tx, 600), ty: at(p.label.ty, 400) } }),
    })).filter(p => p.name || p.strokes.length);
    const names = parts.map(p => p.name).filter(Boolean), done = parts.some(p => p.strokes.length);
    const own = fromSet(str(b.ready, 40), arr(b.parts, 40).map(p => str(typeof p === 'string' ? p : p?.was ?? p?.name, 40)).filter(Boolean)) ?? (done ? null : guess(str(b.subject, 160), names));
    const subject = str(b.subject, 160) || str(b.ready, 40).replace(/-/g, ' '), key = str(b.key, 60) || str(b.ready, 60);
    // Names in the language of the lesson, for a picture that is known by its English ones.
    if (own) { const said = new Map(arr(b.parts, 40).filter(p => p?.name && (p.was || typeof p.label === 'string')).map(p => [str(p.was ?? p.name, 40), str(p.was ? p.name : p.label, 40)])); for (const p of own.parts) if (said.get(p.name)) { p.was = p.name; p.name = said.get(p.name); } }
    return own ?? (subject && (parts.length || key) && { subject, ...(key && { key }), parts });
  },
  atom: b => { const z = Math.round(num(b.protons, 0)); return z > 0 && z <= 36 && { protons: z, neutrons: Math.max(0, Math.min(60, Math.round(num(b.neutrons, MASS[z] - z)))), charge: Math.max(-4, Math.min(4, Math.round(num(b.charge, 0)))), name: str(b.name, 30) }; },
  // The numbers are shown as they were given. What cannot be drawn is left out, never changed to something else.
  wave: b => { const amplitude = num(b.amplitude, 1), wavelength = num(b.wavelength, 2); return amplitude > 0 && wavelength > 0 && { amplitude, wavelength, unit: str(b.unit, 8) || 'm' }; },
  projectile: b => { const speed = num(b.speed, 20), angle = num(b.angle, 45), height = num(b.height, 0); return speed > 0 && speed < 1e6 && angle >= 0 && angle <= 90 && height >= 0 && height < 1e6 && (angle > 0 || height > 0) && { speed, angle, height }; },
  incline: b => { const angle = num(b.angle, 30), mass = num(b.mass, 5); return angle > 0 && angle < 90 && mass > 0 && { angle, mass, friction: b.friction === true }; },
  triangle: b => {
    const [p, q, r] = ['a', 'b', 'c'].map(k => num(b[k], 0));
    return p > 0 && q > 0 && r > 0 && p + q > r && p + r > q && q + r > p && { a: p, b: q, c: r, labels: arr(b.labels, 3).map(l => str(l, 16)) };
  },
  // A bare sin(30) in a sum means degrees, and is shown that way.
  calc: b => str(b.expr) && { expr: str(b.expr, 160).replace(/\b(sin|cos|tan)\s*\(\s*(\d+(?:\.\d+)?)\s*\)/gi, (m, f, n) => (Number(n) >= 5 ? `${f}(${n}°)` : m)), ...(b.hide === true && { hide: true }), label: plainMath(str(b.label, 60)), unit: plainMath(str(b.unit, 20)) },
  chart: b => {
    const bars = arr(b.bars, 10).filter(x => x && Number.isFinite(num(x.value)))
      .map(x => ({ label: plainMath(str(x.label, 40)), value: num(x.value) }));
    return bars.length > 1 && { bars, unit: plainMath(str(b.unit, 30)) };
  },
  molecule: b => /^[A-Za-z0-9@+\-[\]()=#$:/\\.%*]{1,200}$/.test(str(b.smiles)) && { smiles: str(b.smiles, 200), name: str(b.name, 60) },
  punnett: b => {
    const [p1, p2] = [str(b.parent1, 2), str(b.parent2, 2)];
    const ok = p => /^[A-Za-z]{2}$/.test(p) && p[0].toLowerCase() === p[1].toLowerCase();
    return ok(p1) && ok(p2) && p1[0].toLowerCase() === p2[0].toLowerCase() &&
      { parent1: p1, parent2: p2, dominant: str(b.dominant, 40), recessive: str(b.recessive, 40) };
  },
  timeline: b => {
    const events = arr(b.events, 9).map(e => ({ when: str(e?.when, 24), text: str(e?.text, 120) })).filter(e => e.when && e.text);
    return events.length > 1 && { events };
  },
  map: b => {
    const groups = arr(b.groups, 4).map(g => ({ label: str(g?.label, 50), countries: arr(g?.countries, 30).map(c => str(c, 50)).filter(Boolean) }))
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

const WRITTEN = new Set(['title', 'text', 'math', 'key', 'list', 'table', 'calc']);
// 1/10, 3/4 or \frac{1}{10} in a note: the app shows each one as a cut-up bar.
function fractionsIn(lines) {
  const found = new Map();
  for (const m of lines.join('\n').matchAll(/\\d?frac\{(\d{1,2})\}\{(\d{1,2})\}|(?<![\d/.\w])(\d{1,2})\/(\d{1,2})(?![\d/.\w])/g)) {
    const n = Number(m[1] ?? m[3]), d = Number(m[2] ?? m[4]);
    if (n > 0 && d > 1 && d <= 20 && n <= d * 2 && n % d) found.set(`${n}/${d}`, { n, d, label: '' });
  }
  return [...found.values()].slice(0, 3);
}

export function cleanStep(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const step = { say: spoken(str(raw.say, 1200)) };
  const b = raw.board;
  if (b && typeof b === 'object' && Object.hasOwn(boards, b.type)) {
    const clean = boards[b.type](b);
    if (clean) {
      step.board = { type: b.type, ...clean };
      const note = !WRITTEN.has(b.type) && dollars(str(b.note, 160)), seen = ['text', 'math', 'key', 'list'].includes(b.type) && fractionsIn(b.type === 'math' ? clean.lines : b.type === 'list' ? clean.items : [clean.text]);
      if (note) step.board.note = note;
      if (seen?.length) step.board.seen = seen;
    }
  }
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
    notes: str(raw.notes, 6000), history, recap: cleanRecap(raw.recap),
  };
}

// Turns a model's messy text stream into clean lesson steps.

// LaTeX commands that begin with a letter JSON also uses as an escape (\n, \t).
const N_CMDS = /^(abla|eq|e|u|ot|otin|eg|i|mid|parallel|rightarrow|leftarrow)(?![a-z])/;
const T_CMDS = /^(imes|heta|an|anh|ext|extbf|extit|au|o|riangle|herefore|op|frac|ilde|hickapprox)(?![a-z])/;

// Models often write "\frac" in JSON where "\\frac" is needed. Double those backslashes.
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
const num = (v, d) => (v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
const arr = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
const pct = v => Math.min(100, Math.max(0, num(v, 50)));

const boards = {
  title: b => str(b.text) && { text: str(b.text, 120) },
  text: b => str(b.text) && { text: str(b.text, 600) },
  key: b => str(b.text) && { text: str(b.text, 400) },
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
  calc: b => str(b.expr) && { expr: str(b.expr, 160), label: str(b.label, 60), unit: str(b.unit, 20) },
  chart: b => {
    const bars = arr(b.bars, 10).filter(x => x && Number.isFinite(num(x.value)))
      .map(x => ({ label: str(x.label, 40), value: num(x.value) }));
    return bars.length > 1 && { bars, unit: str(b.unit, 30) };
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

export function cleanStep(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const step = { say: str(raw.say, 1200) };
  const b = raw.board;
  if (b && typeof b === 'object' && Object.hasOwn(boards, b.type)) {
    const clean = boards[b.type](b);
    if (clean) step.board = { type: b.type, ...clean };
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
    topic: str(raw.topic, 4000), mode: ['topic', 'homework', 'exam'].includes(raw.mode) ? raw.mode : 'topic',
    level: str(raw.level, 60) || 'high school', language: str(raw.language, 40) || 'English',
    notes: str(raw.notes, 6000), history, recap: cleanRecap(raw.recap),
  };
}

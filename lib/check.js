// Looks at each step before the student gets it. Plain code, so it is free and takes no time.
// What can safely be put right is put right. The rest is left out.
import { evaluate, pretty } from '../public/expr.js';
import { slim } from '../public/parse.js';
import { sentences } from '../public/timing.js';
import { isGo, wordsOf } from '../public/plan.js';
import { answersIn, halfway, leaksIn, numbersIn, readings, same, secretsOf, timesIn, unitOf } from './answers.js';
export { answersIn, leaksIn, numbersIn, secretsOf };

const upTo = (text, at) => text.slice(0, at).replace(/\{\d+\}\s*/g, ''); // without the marks

/* ---------- the answers of a problem ---------- */
const KEEP = new Set(['type', 'ready', 'search', 'icon', 'd', 'id', 'from', 'to', 'key', 'op', 'layout', 'kind', 'lang', 'smiles', 'was', 'color', 'img', 'page', 'credit', 'strokes', 'parent1', 'parent2']);
// Every answer written on the board becomes a question mark. Returns nothing when the picture itself is the answer.
function cover(board, secrets) {
  const hits = v => leaksIn(String(v), secrets).length > 0, is = v => secrets.some(a => a.value === v && !a.given && !secrets.known.some(k => k.value === v));
  if (board.type === 'calc' && hits(`= ${board.expr}`)) return null;
  if (['photo', 'drawing'].includes(board.type) && [board.search, board.subject].some(v => v && hits(v))) return null;
  // The checked drawing of the 3-4-5 triangle, when one of these sides is looked for.
  if (board.type === 'drawing' && board.parts.some(p => numbersIn(`${p.was ?? ''} ${p.name}`).some(n => secrets.some(a => !a.given && a.value !== undefined && [a.value, a.value ** 2].includes(n.value))))) return null;
  if (board.type === 'fraction' && board.items.some(i => secrets.some(a => !a.given && a.value === i.n / i.d))) return null;
  if (board.type === 'chart' && board.bars.some(x => is(x.value))) return null;
  if (board.type === 'atom' && /how many|number of|atomic number/i.test(secrets.asked ?? '') && [board.protons, board.neutrons].some(is)) return null;
  if (board.type === 'graph' && board.functions.some(f => hits(f.expr))) return null;
  // The app would work these out on the board.
  if (['calc', 'count'].includes(board.type) && !board.hide && hits(`= ${worth(board)}`)) board = { ...board, hide: true };
  // A small number in a table is only the answer in the column, or the row, of what is looked for.
  const about = t => t && secrets.some(a => a.name === String(t).trim() || (!a.given && String(t).trim().length > 3 && secrets.wanted.includes(String(t).trim().toLowerCase())));
  const cell = (c, i, row) => { const at = leaksIn(c, secrets); return !at.length || (/^\s*[-−]?\d{1,2}\s*$/.test(c) && !about(board.headers?.[i]) && !(i > 0 && about(row[0]))) ? c : walk(c, ''); };
  const walk = (v, k) => {
    if (KEEP.has(k)) return v;
    if (k === 'rows') return v.map(row => (Array.isArray(row) ? row.map(cell) : row));
    if (typeof v === 'string') { const at = leaksIn(v, secrets).sort((p, q) => q[0] - p[0]); return at.reduce((s, [a, z]) => `${s.slice(0, a)}?${s.slice(z)}`, v); }
    if (Array.isArray(v)) return v.map(x => walk(x, ''));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([n, x]) => [n, walk(x, n)]));
    return v;
  };
  const b = walk(board, '');
  if (b.type === 'numberline') { b.points = b.points.filter(p => !is(p.x)); b.jumps = b.jumps.filter(j => !is(j.to)); if (is(b.to)) { const nice = 10 ** Math.floor(Math.log10(Math.abs(b.to - b.from) || 1)) / 2; b.to = Math.ceil((b.to + (b.to - b.from) / 5) / nice) * nice; } } // the end of the line has its number too
  if (b.type === 'triangle') b.labels = ['a', 'b', 'c'].map((s, i) => (is(b[s]) ? '?' : b.labels[i] || pretty(b[s])));
  if (b.note === '?') delete b.note;
  return b;
}

/* ---------- the voice against the board ---------- */
// What the app writes down for a sum.
function worth(b) {
  if (b.type === 'count') return { '+': b.a + b.b, '-': b.a - b.b, '*': b.a * b.b, '/': b.a / b.b }[b.op];
  try { return Number(evaluate(b.expr, { degrees: /°|deg/i.test(b.unit) }).toPrecision(6)); } catch { return NaN; }
}
const RESULT = /(?:\b(?:is|are|equals?|gives?(?: us)?|makes?|leaves?|get|gets)|=)\s+(?:about |exactly |only |just |roughly )?[$€£]?$/i;
// Same figures, other unit: 0.5 m and 50 cm, 2 hours and 120 minutes.
const otherUnit = (a, b) => { const r = Math.abs(a / b), t = Math.log10(r); return [60, 3600, 1 / 60, 1 / 3600].some(k => Math.abs(r / k - 1) < 0.01) || Math.abs(t - Math.round(t)) < 0.003; };

// The app computes the sums on the board. A voice that says another number is put right, when it is clear which one.
function agree(step, topic) {
  const b = step.board, say = step.say;
  if (!b || !say) return;
  if (b.type === 'clock') {
    const said = timesIn(say), at = ([h, m]) => h % 12 === b.hour % 12 && m === b.minute;
    if (said.length && !said.some(at)) [b.hour, b.minute] = said[0]; // the voice is what is being taught
    return;
  }
  if (b.type === 'projectile') return flight(step);
  if (b.type !== 'count' && b.type !== 'calc') return;
  const real = worth(b), inputs = b.type === 'count' ? [b.a, b.b] : numbersIn(b.expr).map(n => n.value), kind = unitOf(b.unit ?? '');
  if (!Number.isFinite(real) || b.hide) return;
  const nums = numbersIn(say), rough = n => /\b(?:about|roughly|around|nearly|almost)\s+$/i.test(say.slice(0, n.at)) && Math.abs(n.value - real) < Math.abs(real) * 0.05;
  if (readings(say).some(n => same(n, real)) || nums.some(n => rough(n) || same(n, real) || Number(real.toFixed(n.places)) === n.value || (n.value && real && otherUnit(n.value, real)))) return;
  const wrong = nums.filter(n => RESULT.test(upTo(say, n.at)) && !inputs.includes(n.value) && !topic.some(k => k.value === n.value) && !/^\s*(?:\/|over|divided|times|plus|minus|of|out|groups?|equal|parts?|and a|\w+illion)\b/i.test(say.slice(n.end)) && [kind, ''].includes(unitOf(say.slice(n.end)))); // "an hour is 60 minutes" is not about this sum
  if (wrong.length === 1) step.say = `${say.slice(0, wrong[0].at)}${pretty(Number(real.toPrecision(4)))}${say.slice(wrong[0].end)}`;
}
function flight(step) {
  const b = step.board, g = b.g ?? 9.81, a = b.angle * Math.PI / 180, vy = b.speed * Math.sin(a), T = (vy + Math.sqrt(vy * vy + 2 * g * b.height)) / g;
  if (b.hide) return;
  for (const [near, unit, real] of [[/\b(range|lands?|how far)\b/i, /^\s*met/i, b.speed * Math.cos(a) * T], [/\b(highest|peak|top)\b/i, /^\s*met/i, b.height + vy * vy / (2 * g)], [/\b(in the air|flight|lands?)\b/i, /^\s*seconds?/i, T]]) {
    for (const s of sentences(step.say)) {
      const n = near.test(s) ? numbersIn(s).filter(x => unit.test(s.slice(x.end)) && !/^\s*met\w+ per/i.test(s.slice(x.end))) : [];
      if (n.length === 1 && Math.abs(n[0].value - real) > Math.max(real * 0.06, 0.05) && ![b.speed, b.angle, b.height].includes(n[0].value)) step.say = step.say.replace(s, `${s.slice(0, n[0].at)}${pretty(Number(real.toPrecision(3)))}${s.slice(n[0].end)}`);
    }
  }
}

/* ---------- repeats and marks ---------- */
const figures = s => numbersIn(s).map(n => n.value).join();
export function alike(a, b) {
  const p = new Set(wordsOf(a)), q = new Set(wordsOf(b));
  if (Math.min(p.size, q.size) < 5 || figures(a) !== figures(b)) return false; // another number is another example
  const both = [...p].filter(w => q.has(w)).length;
  // Another word in the same place is often a contrast (add, take), and so is the same set of words the other way round.
  if (NOT.test(a) !== NOT.test(b) || both / (p.size + q.size - both) < (both === Math.min(p.size, q.size) ? 0.75 : 0.85)) return false;
  const pairs = s => new Set(wordsOf(s).map((w, i, all) => `${w} ${all[i + 1]}`).slice(0, -1)), x = pairs(a), y = pairs(b);
  return [...x].filter(w => y.has(w)).length * 2 >= Math.min(x.size, y.size);
}
const NOT = /\b(?:not|never|no|without|nothing)\b|n[’']t\b/i;
const PARTS = { icons: b => b.items.length, list: b => b.items.length, math: b => b.lines.length, code: b => b.text.split('\n').length, drawing: b => b.parts.filter(p => p.name).length || 1, timeline: b => b.events.length, chart: b => b.bars.length, diagram: b => b.nodes.length, balance: () => 2 };
const marks = (say, most) => say.replace(/\s?\{(\d+)\}(?=\s?[.,;:!?])|\{(\d+)\}\s?/g, (m, x, y) => (Number(x ?? y) >= 1 && Number(x ?? y) <= most ? m : ''));

export const asks = s => typeof s === 'string' && /[?？؟]["'”’)\s]*$/.test(s);
// Small models flag a step as a question when there is none in it. "Tell me the longest side." is one, though.
const TASK = /(?:^|[.!:,]\s+)(?:now |please |then |so |first )*(?:you |your turn|tell|try|write|find|work|calculate|choose|show|draw|name|explain|give|pick|use|count|solve|say|describe|sketch|think)\b[^.!]*[.!]?$/i;
export const question = (s, english = true) => !!s && (asks(s.say) || (s.ask === true && (!english || /[?？؟]/.test(s.say ?? '') || // "What is the pressure? Remember the kelvins!"
   TASK.test((s.say ?? '').replace(/\s?\{\d+\}/g, '').trim()))));
const SHOWN = new Set(['text', 'math', 'key', 'list', 'table']);

const CHOICE = /(?:^|[\s¿])(?:or|o|ou|oder|atau|или|veya|या|કે|أم|أو)\s|還是|还是|それとも|또는|아니면/iu;
// lesson: with mode, topic, notes and history. before: the steps of this part so far. answers: to the questions of this part.
// Gives the step, or null when nothing useful is left of it, and what was wrong.
export function check(step, { lesson, before = [], answers = [] }) {
  if (!step) return { step: null };
  const talk = lesson.mode !== 'topic', english = (lesson.language ?? 'English') === 'English';
  let leaked = false;
  if (talk) {
    // A word that is asked for at the end may be used while explaining, but a number may not.
    const secrets = secretsOf(lesson, question(step, english) ? answers : answers.filter(t => /\p{N}/u.test(t)));
    const hidden = question(step, english) ? Object.assign([...secrets, ...halfway(lesson, [...before, step])], { known: secrets.known, asked: secrets.asked, wanted: secrets.wanted }) : secrets;
    if (secrets.length || hidden.length) {
      const kept = sentences(step.say).filter(s => !leaksIn(s, secrets).length || (CHOICE.test(s) && asks(s))); // "Is it 4 or 5?" tells nothing
      const say = kept.join(' ');
      if (say !== sentences(step.say).join(' ')) { leaked = true; step.say = say; if (!asks(say)) delete step.ask; }
      if (step.board) {
        const was = JSON.stringify(slim(step.board)), b = cover(step.board, hidden);
        if (!b) { delete step.board; leaked = true; } else if (JSON.stringify(slim(b)) !== was) { step.board = b; leaked = true; }
      }
      if (!step.say) return { step: null, leaked };
    }
    if (asks(step.say)) step.ask = true; else if (!question(step, english)) delete step.ask;
  }
  if (english) agree(step, numbersIn(lesson.topic));
  // A student who asks for something may well need to hear it again.
  const old = [...(isGo((lesson.history ?? []).findLast(h => h.role === 'student')) ? lesson.history ?? [] : []).filter(h => h.role === 'tutor').slice(-2).flatMap(h => h.steps), ...before];
  if (step.board && SHOWN.has(step.board.type) && before.some(s => JSON.stringify(s.board) === JSON.stringify(step.board))) delete step.board;
  if (step.say && !step.done && !question(step) && old.some(s => s.say && alike(s.say, step.say))) return { step: null, leaked, repeated: true };
  if (step.say) step.say = marks(step.say, step.board ? PARTS[step.board.type]?.(step.board) ?? 99 : 0).trim();
  return { step: step.say || step.board || step.done ? step : null, leaked };
}

// The plan is shown to the student, so it tells no answers either.
export function coverPlan(plan, lesson) {
  if (!plan || lesson.mode === 'topic') return plan;
  const secrets = secretsOf(lesson), hide = s => leaksIn(s, secrets).sort((p, q) => q[0] - p[0]).reduce((t, [a, z]) => `${t.slice(0, a)}?${t.slice(z)}`, s);
  return plan.map(p => ({ ...p, point: hide(p.point), ...(p.idea && { idea: hide(p.idea) }) }));
}

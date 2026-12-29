// Looks at each step before the student gets it. Plain code, so it is free and takes no time.
// What can safely be put right is put right. The rest is left out.
import { evaluate, pretty } from '../public/expr.js';
import { plainMath, slim } from '../public/parse.js';
import { sentences } from '../public/timing.js';
import { isGo, wordsOf } from '../public/plan.js';

/* ---------- numbers, in figures and in English words ---------- */
const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const BIG = { thousand: 1e3, million: 1e6, billion: 1e9 };
const ANY = [...ONES, ...TENS, 'hundred', ...Object.keys(BIG)].sort((a, b) => b.length - a.length).join('|');
const FIGURES = /(?<![\w.{])[-−]?\d{1,3}(?:,\d{3})+(?:\.\d+)?|(?<![\w.{])[-−]?\d+(?:\.\d+)?/g, IN_WORDS = new RegExp(`\\b(?:${ANY}|point)\\b`, 'gi');
export function numbersIn(text) {
  const out = [];
  for (const m of text.matchAll(FIGURES)) out.push({ value: Number(m[0].replace(/,/g, '').replace('−', '-')), at: m.index, end: m.index + m[0].length, places: (/\.(\d+)/.exec(m[0])?.[1] ?? '').length });
  let run = null;
  const close = () => { if (run?.any) out.push({ value: run.places ? Number(`${run.sum + run.now}.${run.places}`) : run.sum + run.now, at: run.at, end: run.end, places: run.places.length }); run = null; };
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
const same = (said, real) => { const v = Math.abs(said.value), r = Math.abs(real); return Math.abs(v - r) <= Math.max(1e-9, r * 0.006) || (v !== 0 && (r > 20 || said.places > 0) && Number(r.toFixed(said.places)) === v); };

const upTo = (text, at) => text.slice(0, at).replace(/\{\d+\}\s*/g, ''); // without the marks

/* ---------- the answers of a homework problem ---------- */
const UNITS = { m: 'met(?:re|er)s?', cm: 'centimet(?:re|er)s?', km: 'kilomet(?:re|er)s?', mm: 'millimet(?:re|er)s?', s: 'seconds?', h: 'hours?', kg: 'kilograms?|kilos?', g: 'grams?', '°': 'degrees?', N: 'newtons?', J: 'joules?', W: 'watts?', V: 'volts?', A: 'amp(?:ere)?s?', 'Ω': 'ohms?', '%': 'per ?cent', $: 'dollars?', '€': 'euros?', '£': 'pounds?' };
const COMMON = /^(yes|no|true|false|none|both|zero|one)$/i;
// The notes end with a line such as "ANSWERS: 4 m | 53.1°". It never leaves this computer's server except as part of the notes.
export function answersIn(notes) {
  const m = [...String(notes ?? '').matchAll(/^[\s*_#\d.]*ANSWERS?[\s*_]*:[\s*_]*(.+)$/gim)].at(-1);
  if (!m) return [];
  return m[1].split('|').map(t => plainMath(t).replace(/[*_`]/g, '').replace(/^\s*[\p{L}\w ]{1,30}(?:=|≈|:)\s*/u, '').replace(/[\s.]+$/, '').trim()).filter(Boolean).slice(0, 8).map(text => {
    const n = /^[≈~]?\s*([$€£])?\s*([-−]?\d[\d,]*(?:\.\d+)?)\s*([^\s\d/*+^=()]{0,12})(?:\s*\/\s*\w+[²³]?)?$/u.exec(text);
    if (n) return { value: Number(n[2].replace(/,/g, '').replace('−', '-')), unit: n[1] ?? n[3] };
    return text.length > 2 && !COMMON.test(text) && wordsOf(text).length < 6 ? { text } : null;
  }).filter(Boolean);
}
const squash = s => s.toLowerCase().replace(/[\s*·×]+/g, '').replace(/−/g, '-');

// What the student may not be told: the answers, without those in the question or already found by the student.
export function secretsOf(lesson, more = '') {
  const open = [lesson.topic, lesson.source ?? '', ...(lesson.history ?? []).filter(h => h.role === 'student').map(h => h.text)].join('\n'), known = numbersIn(open), list = answersIn(`${lesson.notes ?? ''}`).concat(more ? answersIn(`ANSWERS: ${more}`) : []);
  // "Mitochondrion" is as good as "mitochondria", and 0.75 as good as 3/4.
  const words = wordsOf(open), told = t => squash(open).includes(squash(t)) || (wordsOf(t).length > 0 && wordsOf(t).every(w => w.length > 4 && words.some(o => o.startsWith(w.slice(0, Math.max(4, w.length - 3))))));
  const worth = t => { try { return evaluate(t); } catch { return NaN; } }, found = v => known.some(k => same(k, v));
  const left = list.filter(a => (a.text ? !told(a.text) && !found(worth(a.text)) : !found(a.value)));
  return Object.assign(left, { known });
}
const TELLS = /(?:=|≈|:|\b(?:(?<!there )(?:is|are)|equals?|gives?|makes?|get|gets|leaves?|be|answer|exactly|about|only|just))\s*$/i;
// Where a text gives an answer away, as [from, to] pairs. A small whole number is only an answer when it is said to be one.
export function leaksIn(text, secrets) {
  const out = [];
  if (!secrets.length || !text) return out;
  const nums = numbersIn(text), given = n => secrets.known?.some(k => k.value === n.value);
  for (const a of secrets) {
    if (a.text) {
      const pattern = a.text.trim().split(/\s+/).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*');
      for (const m of text.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${pattern}(?![\\p{L}\\p{N}])`, 'giu'))) out.push([m.index, m.index + m[0].length]);
      continue;
    }
    nums.forEach((n, i) => {
      if (!same(n, a.value)) return;
      const small = Number.isInteger(a.value) && Math.abs(a.value) <= 20, unit = !a.unit ? null : new RegExp(`^\\s*(?:${a.unit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}${UNITS[a.unit] ? `|${UNITS[a.unit]}` : ''})(?![\\p{L}\\p{N}])`, 'u');
      const near = k => nums[k] && /^[\s,–-]+$/.test(k < i ? text.slice(nums[k].end, n.at) : text.slice(n.end, nums[k].at)) && given(nums[k]); // "a 3-4-5 triangle"
      if (!small || TELLS.test(upTo(text, n.at)) || unit?.test(text.slice(n.end)) || /^\s*[$€£]?\s*$/.test(text.slice(0, n.at) + text.slice(n.end)) || (near(i - 1) && near(i + 1))) out.push([n.at, n.end]);
    });
  }
  return out;
}

const KEEP = new Set(['type', 'ready', 'search', 'icon', 'd', 'id', 'from', 'to', 'key', 'op', 'layout', 'kind', 'lang', 'smiles', 'was', 'color', 'img', 'page', 'credit', 'strokes', 'parent1', 'parent2']);
// Every answer written on the board becomes a question mark. Returns nothing when the picture itself is the answer.
function cover(board, secrets) {
  const hits = v => leaksIn(String(v), secrets).length > 0, is = v => secrets.some(a => a.value === v && !secrets.known.some(k => k.value === v));
  if (board.type === 'calc' && hits(`= ${board.expr}`)) return null;
  if (board.type === 'fraction' && board.items.some(i => secrets.some(a => a.text && squash(a.text) === `${i.n}/${i.d}`))) return null;
  const walk = (v, k) => {
    if (KEEP.has(k)) return v;
    if (typeof v === 'string') { const at = leaksIn(v, secrets).sort((p, q) => q[0] - p[0]); return at.reduce((s, [a, z]) => `${s.slice(0, a)}?${s.slice(z)}`, v); }
    if (Array.isArray(v)) return v.map(x => walk(x, ''));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([n, x]) => [n, walk(x, n)]));
    return v;
  };
  const b = walk(board, '');
  if (b.type === 'numberline') { b.points = b.points.filter(p => !is(p.x)); b.jumps = b.jumps.filter(j => !is(j.to)); }
  if (b.type === 'triangle') b.labels = ['a', 'b', 'c'].map((s, i) => (is(b[s]) ? '?' : b.labels[i] || pretty(b[s])));
  if (b.note === '?') delete b.note;
  return b;
}

/* ---------- the voice against the board ---------- */
const HOUR = `(?:${ONES.slice(1, 13).join('|')}|1[0-2]|[1-9])`, num = w => (/\d/.test(w) ? Number(w) : ONES.indexOf(w.toLowerCase()));
function timesIn(say) {
  const out = [], take = (re, fn) => { for (const m of say.matchAll(re)) out.push(fn(m)); };
  take(new RegExp(`\\b(half|quarter|ten|twenty|five) past (${HOUR})\\b`, 'gi'), m => [num(m[2]), { half: 30, quarter: 15, ten: 10, twenty: 20, five: 5 }[m[1].toLowerCase()]]);
  take(new RegExp(`\\b(quarter|ten|twenty|five) to (${HOUR})\\b`, 'gi'), m => [(num(m[2]) + 11) % 12 || 12, 60 - { quarter: 15, ten: 10, twenty: 20, five: 5 }[m[1].toLowerCase()]]);
  take(new RegExp(`\\b(${HOUR}) o.?clock\\b`, 'gi'), m => [num(m[1]), 0]);
  take(/\b(1[0-2]|0?[1-9]):([0-5]\d)\b/g, m => [Number(m[1]), Number(m[2])]);
  return out;
}
const RESULT = /(?:\b(?:is|are|equals?|gives?(?: us)?|makes?|leaves?|get|gets|have|has)|=)\s+(?:about |exactly |only |just |roughly )?[$€£]?$/i;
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
  let real, inputs;
  if (b.type === 'count') { real = { '+': b.a + b.b, '-': b.a - b.b, '*': b.a * b.b, '/': b.a / b.b }[b.op]; inputs = [b.a, b.b]; }
  else if (b.type === 'calc') { try { real = evaluate(b.expr, { degrees: /°|deg/i.test(b.unit) }); } catch { return; } inputs = numbersIn(b.expr).map(n => n.value); }
  else if (b.type === 'projectile') return flight(step);
  else return;
  if (!Number.isFinite(real) || b.hide) return;
  const nums = numbersIn(say);
  if (nums.some(n => same(n, real) || Number(real.toFixed(n.places)) === n.value || (n.value && real && otherUnit(n.value, real)))) return;
  const wrong = nums.filter(n => RESULT.test(upTo(say, n.at)) && !inputs.includes(n.value) && !topic.some(k => k.value === n.value) && !/^\s*(?:\/|over|divided|times|plus|minus|of|out|groups?|equal|parts?)\b/i.test(say.slice(n.end)));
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
  return both / (p.size + q.size - both) >= 0.75;
}
const PARTS = { icons: b => b.items.length, list: b => b.items.length, math: b => b.lines.length, code: b => b.text.split('\n').length, drawing: b => b.parts.filter(p => p.name).length || 1, timeline: b => b.events.length, chart: b => b.bars.length, diagram: b => b.nodes.length, balance: () => 2 };
const marks = (say, most) => say.replace(/\s?\{(\d+)\}(?=\s?[.,;:!?])|\{(\d+)\}\s?/g, (m, x, y) => (Number(x ?? y) >= 1 && Number(x ?? y) <= most ? m : ''));

export const asks = s => typeof s === 'string' && /[?？؟]["'”’)\s]*$/.test(s);
// Small models flag a step as a question when there is none in it. "Tell me the longest side." is one, though.
const TASK = /(?:^|[.!:,]\s+)(?:now |please |then |so |first )*(?:you |your turn|tell|try|write|find|work|calculate|choose|show|draw|name|explain|give|pick|use|count|solve|say|describe|sketch|think)\b[^.!]*[.!]?$/i;
export const question = (s, english = true) => !!s && (asks(s.say) || (s.ask === true && (!english || TASK.test((s.say ?? '').replace(/\s?\{\d+\}/g, '').trim()))));
const SHOWN = new Set(['text', 'math', 'key', 'list', 'table']);

// lesson: with mode, topic, notes and history. before: the steps of this part so far. answer: what the tutor says it is asking for.
// Gives the step, or null when nothing useful is left of it, and what was wrong.
export function check(step, { lesson, before = [], answer = '' }) {
  if (!step) return { step: null };
  const talk = lesson.mode !== 'topic', english = (lesson.language ?? 'English') === 'English';
  let leaked = false;
  if (talk) {
    const secrets = secretsOf(lesson, answer);
    if (secrets.length) {
      const kept = sentences(step.say).filter(s => !leaksIn(s, secrets).length || (/ or /i.test(s) && asks(s))); // "Is it 4 or 5?" tells nothing
      const say = kept.join(' ');
      if (say !== sentences(step.say).join(' ')) { leaked = true; step.say = say; if (!asks(say)) delete step.ask; }
      if (step.board) {
        const was = JSON.stringify(slim(step.board)), b = cover(step.board, secrets);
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

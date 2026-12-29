// Draws one lesson step on the chalkboard. Every drawing is computed here from data, never from model-written markup.
import katex from '/vendor/katex/katex.mjs';
import '/vendor/katex/contrib/mhchem.mjs'; // chemical equations
import { carryOn } from './art.js';
import { MATHS, sides, unbold } from './parse.js';
import { curve, evaluate, jumps, pretty, ticks } from './expr.js';
import { apply, beside, boxOf, carries, ease, measure, motion, spacing, travels } from './motion.js';

const NS = 'http://www.w3.org/2000/svg';
const COLORS = ['yellow', 'blue', 'pink', 'green'];
let uid = 0;
// Fixed words on the pictures are English. In a lesson in another language, signs that are the same everywhere take their place.
let english = true;
export const inLanguage = name => { english = !name || name === 'English'; };
// On a phone some pictures are laid out narrower, because a wide one would shrink until its words cannot be read.
const phone = globalThis.matchMedia?.('(max-width: 560px)');
const say = (words, signs) => (english ? words : signs);

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const svg = (tag, attrs = {}, text) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
};
const canvas = (w, h, label) => svg('svg', { viewBox: `0 0 ${w} ${h}`, role: 'img', 'aria-label': label, class: 'drawing' });
const stroke = (tag, attrs, color = 'chalk') => svg(tag, { ...attrs, pathLength: 1, class: `stroke c-${color}` });
// V_DS on a line of text
const low = t => powers(t).split(/_(\p{L}{1,6}|\d{1,3})(?![\p{L}\d_])/u).map((x, i) => (i % 2 ? el('sub', '', x) : x)).filter(Boolean);
const raise = n => [...String(n)].map(c => ({ '-': '⁻', '+': '' })[c] ?? '⁰¹²³⁴⁵⁶⁷⁸⁹'[c]).join('');
// A sum as people write it: 10⁻⁶ and π, not 1e-6 and pi.
const nice = t => t.replace(/\*\*/g, '^').replace(/(\d)e([+-]?\d+)\b/gi, (_, d, n) => `${d}×10${raise(n)}`).replace(/\^\(?(-?\d+)\)?(?![\d.])/g, (_, n) => raise(n)).replace(/\^([nx])\b/g, (_, c) => ({ n: 'ⁿ', x: 'ˣ' }[c])).replace(/\\?\bpi\b/g, 'π').replace(/\btheta\b/g, 'θ').replace(/\bsqrt\b/g, '√').replace(/\s*\*\s*/g, ' × ').replace(/\s*==\s*/g, ' = ');
const powers = t => t.replace(/\^([0-9])(?![0-9])/g, (_, d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[d]);
const label = (x, y, text, { anchor = 'middle', color = 'chalk', size = 16 } = {}) => {
  const t = svg('text', { x, y, 'text-anchor': anchor, 'dominant-baseline': 'middle', 'font-size': size, class: `ink f-${color}` });
  // V_DS: the index is small and low
  powers(text).split(/(?<=(?:^|[^\p{L}_])\p{L})_(\p{L}{1,6}|\d{1,3})(?![\p{L}\d_])/u).forEach((x, i, all) => { if (!x) return; if (all.length === 1) t.textContent = x; else t.append(svg('tspan', i % 2 ? { dy: size * 0.25, 'font-size': size * 0.72 } : { dy: i ? -size * 0.25 : 0 }, x)); });
  return t;
};

function math(tex, display) {
  const s = el('span', 'ink math');
  katex.render(tex, s, { displayMode: display, throwOnError: false, trust: false, maxExpand: 200, maxSize: 20, errorColor: 'currentColor' });
  return s;
}

// Text with $inline math$, one span per word so it can be written out in time with the voice.
export function rich(text, target = el('span')) {
  // $x$ is a formula. "$5 and $10" is money.
  const all = unbold(text).replace(/\\\$/g, '\u0001'), pieces = [];
  let from = 0;
  for (const m of all.matchAll(new RegExp(MATHS, 'g'))) { pieces.push(all.slice(from, m.index), m[1]); from = m.index + m[0].length; }
  pieces.push(all.slice(from));
  for (const [i, raw] of pieces.entries()) {
    const part = raw.replace(/\u0001/g, i % 2 ? '\\$' : '$');
    if (i % 2) target.append(math(part, false));
    else for (const w of part.split(/(\s+)/)) {
      if (!w) continue;
      const power = /^([(]?)([\w().+-]*\w?\^[\w{}().+-]+?)([,.;:)]?)$/.exec(w); // a bare x^2 the model forgot to mark as math
      if (power && !w.includes('$')) { target.append(power[1], math(power[2], false), power[3]); continue; }
      const named = /^([(]?)([A-Za-z])(?:_\{?([A-Za-z]+|\d+)\}?|(?<=[IRVQCFEPTxyv])(\d))([,.;:)]*)$/.exec(w); // I1 or R_total: a symbol with an index, unreadable by hand
      if (named) { target.append(named[1] ? el('span', 'ink', named[1]) : '', math(`${named[2]}_{${/^[a-z]{2,}$/i.test(named[3] ?? '') ? `\\text{${named[3]}}` : named[3] ?? named[4]}}`, false), named[5] ? el('span', 'ink', named[5]) : ''); continue; }
      target.append(/^\s+$/.test(w) ? ' ' : el('span', 'ink', w));
    }
  }
  return target;
}

function wrap(text, max) {
  const lines = [''], half = Math.max(4, Math.floor(max * 0.55)); // Chinese and Japanese have no spaces, and wide letters
  for (const w of text.split(/\s+/).flatMap(w => (/[\u3040-\u30ff\u4e00-\u9fff]/.test(w) && w.length > half ? w.match(new RegExp(`.{1,${half}}`, 'gu')) : [w]))) {
    if (lines.at(-1) && (lines.at(-1) + ' ' + w).length > max) lines.push(w);
    else lines[lines.length - 1] += (lines.at(-1) ? ' ' : '') + w;
  }
  return lines;
}
// About how wide a text is, before it is on the page. The hand-written letters differ a lot.
const width = (text, size = 16) => [...text].reduce((n, c) => n + (/[ilj.,;:'|!()]/.test(c) ? 0.3 : /[ftr1 I-]/.test(c) ? 0.42 : /[mwMW@%]/.test(c) ? 0.92 : /[A-Z]/.test(c) ? 0.7 : c > '\u2e80' ? 1.05 : 0.56), 0) * size;
// Moves labels that would run over the edge back into the picture.
function tuck(s) {
  const W = s.viewBox.baseVal.width, big = n => (phone?.matches && W >= 500 ? { 12: 18, 13: 18, 14: 19.5, 15: 19.5, 16: 20 }[n] ?? n : n); // style.css enlarges the words of wide pictures on a phone
  for (const t of s.querySelectorAll('text')) {
    const w = width(t.textContent, big(Number(t.getAttribute('font-size')))), x = Number(t.getAttribute('x')), a = t.getAttribute('text-anchor'), left = a === 'end' ? x - w : a === 'middle' ? x - w / 2 : x;
    if (w > W - 8) { t.setAttribute('textLength', W - 8); t.setAttribute('lengthAdjust', 'spacingAndGlyphs'); }
    const over = left < 4 ? 4 - left : left + w > W - 4 ? Math.max(4 - left, W - 4 - left - w) : 0;
    if (over) t.setAttribute('x', x + over);
  }
}
const multiline = (x, y, lines, opts, lh = 18) => lines.map((l, i) => label(x, y + (i - (lines.length - 1) / 2) * lh, l, opts));

function arrow(s, x1, y1, x2, y2, color = 'chalk') {
  const a = Math.atan2(y2 - y1, x2 - x1), k = 10;
  s.append(stroke('line', { x1, y1, x2, y2 }, color),
    stroke('path', { d: `M${x2 - k * Math.cos(a - 0.45)} ${y2 - k * Math.sin(a - 0.45)}L${x2} ${y2}L${x2 - k * Math.cos(a + 0.45)} ${y2 - k * Math.sin(a + 0.45)}` }, color));
}

const niceStep = span => { if (!(span > 0)) return 1; const p = 10 ** Math.floor(Math.log10(span / 6)), r = span / 6 / p; return (r < 1.5 ? 1 : r < 3.5 ? 2 : r < 7.5 ? 5 : 10) * p; };

// 25000000000000 is hard to read on an axis: 2.5×10^13 is not.
const tick = v => (Math.abs(v) >= 1e7 || (v && Math.abs(v) < 1e-4) ? v.toExponential(4).replace(/\.?0*e\+?(-?)(\d+)$/, (_, m, n) => `×10${m ? '⁻' : ''}${[...n].map(d => '⁰¹²³⁴⁵⁶⁷⁸⁹'[d]).join('')}`) : pretty(v));

function graph(b) {
  const W = phone?.matches ? 440 : 620, H = phone?.matches ? 340 : 380, N = 1200;
  const curves = b.functions.map(f => { try { return { ...f, ...curve(f.expr) }; } catch { return { ...f, bad: true }; } });
  const good = curves.filter(c => !c.bad), upright = good.filter(c => c.at !== undefined).map(c => c.at);
  for (const x of upright) { if (x <= b.xmin) b.xmin = x - 1; if (x >= b.xmax) b.xmax = x + 1; }
  const ys = good.filter(c => c.fn).flatMap(c => Array.from({ length: N + 1 }, (_, i) => c.fn(b.xmin + (b.xmax - b.xmin) * i / N))).filter(Number.isFinite).sort((p, q) => p - q);
  // A wave that is far too fast for the picture would look like another, slower one: then less of it is shown.
  for (const c of good) if (c.fn) {
    let turns = 0, up = 0, was = NaN;
    for (let i = 0; i <= 20011; i++) { const y = c.fn(b.xmin + (b.xmax - b.xmin) * i / 20011), d = Math.sign(y - was); if (d && up && d !== up) turns++; if (d) up = d; was = y; }
    if (turns > 160 && !b.points.length) { b.xmax = b.xmin + (b.xmax - b.xmin) * 16 / turns; return graph(b); }
  }
  const fences = b.points.map(p => p.y);
  // A real peak stays whole. Near a place where the curve runs off to infinity, a closer look finds ever larger values.
  const h = (b.xmax - b.xmin) / N, tame = side => good.every(c => {
    if (!c.fn) return true;
    let best = null, top = -Infinity;
    for (let i = 0; i <= N; i++) { const x = b.xmin + h * i, y = side * c.fn(x); if (y === Infinity) return false; if (y > top) { top = y; best = x; } }
    if (best === null) return true;
    for (let i = -200; i <= 200; i++) { const x = best + h * i / 200, y = side * c.fn(x); if (x >= b.xmin && x <= b.xmax && y > top + Math.abs(top) * 0.5 + 1e-9) return false; }
    return true;
  });
  if (ys.length) {
    // Curves such as 1/x or tan run off to infinity: frame the middle of the data instead.
    const q = t => ys[Math.floor(t * (ys.length - 1))], mid = q(0.9) - q(0.1);
    fences.push(tame(-1) ? ys[0] : Math.max(ys[0], q(0.1) - 2 * mid), tame(1) ? ys.at(-1) : Math.min(ys.at(-1), q(0.9) + 2 * mid));
  }
  if (!fences.length && upright.length) fences.push(-5, 5);
  if (!fences.length) return el('p', 'warn', 'This graph could not be drawn.');
  let lo = Math.min(...fences), hi = Math.max(...fences);
  if (lo > 0 && lo < hi * 0.6) lo = 0;
  if (hi < 0 && hi > lo * 0.6) hi = 0;
  const m = (hi - lo) * 0.1 || Math.abs(hi) * 0.5 || 1;
  lo -= m; hi += m;
  const sx = niceStep(b.xmax - b.xmin), sy = niceStep(hi - lo), xs = ticks(b.xmin, b.xmax, sx), rows = ticks(lo, hi, sy);
  const pad = { l: Math.max(46, Math.min(150, Math.max(0, ...rows.map(y => width(tick(y), 12))) + 18)), r: 20, t: 24, b: 36 };
  const X = x => pad.l + (x - b.xmin) / (b.xmax - b.xmin) * (W - pad.l - pad.r);
  const Y = y => H - pad.b - (y - lo) / (hi - lo) * (H - pad.t - pad.b);
  const s = canvas(W, H, `Graph of ${b.functions.map(f => f.label || f.expr).join(', ') || 'points'}`);
  const ax = Math.min(H - pad.b, Math.max(pad.t, Y(0))), ay = Math.min(W - pad.r, Math.max(pad.l, X(0)));
  const every = Math.ceil(Math.max(0, ...xs.map(x => width(tick(x), 12) + 10)) / Math.max(1, X(b.xmin + sx) - X(b.xmin))) || 1; // long numbers: not at every line
  for (const [i, x] of xs.entries()) {
    s.append(svg('line', { x1: X(x), x2: X(x), y1: pad.t, y2: H - pad.b, class: 'grid' }));
    if (Math.abs(x) > sx / 1e3 && i % every === 0) s.append(label(X(x), ax + 14, tick(x), { size: 12, color: 'dim' }));
  }
  for (const y of rows) {
    s.append(svg('line', { y1: Y(y), y2: Y(y), x1: pad.l, x2: W - pad.r, class: 'grid' }));
    if (Math.abs(y) > sy / 1e3) s.append(label(ay - 8, Y(y), tick(y), { anchor: 'end', size: 12, color: 'dim' }));
  }
  arrow(s, pad.l, ax, W - pad.r + 8, ax); arrow(s, ay, H - pad.b, ay, pad.t - 10);
  const axes = [label(W - pad.r, ax - 14, b.xlabel, { anchor: 'end' }), label(ay + 10, pad.t - 8, b.ylabel, { anchor: 'start' })];
  axes.forEach(t => t.classList.add('halo'));
  const clip = `clip${++uid}`, cp = svg('clipPath', { id: clip });
  cp.append(svg('rect', { x: pad.l, y: pad.t, width: W - pad.l - pad.r, height: H - pad.t - pad.b }));
  const g = svg('g', { 'clip-path': `url(#${clip})` });
  s.append(cp, g);
  good.forEach((c, k) => {
    if (!c.fn) { g.append(stroke('path', { d: `M${X(c.at)} ${H - pad.b}V${pad.t}` }, COLORS[k % 4])); return; }
    let d = '', pen = false, last = 0;
    for (let i = 0; i <= N; i++) {
      const x = b.xmin + (b.xmax - b.xmin) * i / N, y = c.fn(x);
      const jump = pen && Math.abs(y - last) > (hi - lo) * 0.02 && jumps(c.fn, x - (b.xmax - b.xmin) / N, x);
      if (!Number.isFinite(y) || Math.abs(y - (hi + lo) / 2) > (hi - lo) * 1e4) { pen = false; continue; }
      d += `${pen && !jump ? 'L' : 'M'}${X(x).toFixed(1)} ${Y(y).toFixed(1)}`;
      pen = true; last = y;
    }
    g.append(stroke('path', { d }, COLORS[k % 4]));
  });
  b.points.forEach(p => {
    s.append(svg('circle', { cx: X(p.x), cy: Y(p.y), r: 5, class: 'ink dot' }));
    const t = label(X(p.x) + 9, Y(p.y) - 13, p.label || `(${pretty(Number(p.x.toFixed(2)))}, ${pretty(Number(p.y.toFixed(2)))})`, { anchor: X(p.x) > W - 110 || (X(p.x) > W / 2 && X(p.x) + width(p.label) > W - 14) ? 'end' : 'start' }); t.classList.add('halo'); s.append(t);
  });
  s.append(...axes); // on top of the lines, or they could not be read
  const box = el('div');
  box.append(s);
  if (curves.length) {
    const key = el('div', 'legend');
    let k = 0;
    curves.forEach(c => key.append(el('span', c.bad ? 'ink warn' : `ink t-${COLORS[k++ % 4]}`, c.bad ? `Could not read the formula ${c.expr}` : '')));
    [...key.children].forEach((e, i) => { if (!curves[i].bad) e.append(...low(curves[i].label || nice(curves[i].expr.includes('=') ? curves[i].expr : `y = ${curves[i].expr}`))); });
    box.append(key);
  }
  return box;
}

function diagram(b) {
  if (b.layout === 'cycle' && !b.edges.length && b.nodes.length > 1) b.edges = b.nodes.map((n, i) => ({ from: n.id, to: b.nodes[(i + 1) % b.nodes.length].id, label: '' }));
  const nodes = b.nodes.map(n => { const lines = wrap(n.label, 16); return { ...n, lines, w: Math.max(70, Math.max(...lines.map(l => l.length)) * 9.5 + 26), h: lines.length * 18 + 22 }; });
  const slim = !!phone?.matches;
  let W = slim && b.layout === 'cycle' && nodes.length < 5 ? 460 : 640, H;
  // A row only suits a plain chain. Anything that branches is laid out in levels, or its arrows would cross the boxes.
  const order = new Map(nodes.map((n, i) => [n.id, i]));
  const branches = b.layout === 'flow' && b.edges.some(e => Math.abs(order.get(e.to) - order.get(e.from)) > 1);
  if (b.layout === 'cycle') {
    H = Math.max(300, nodes.length * 62);
    nodes.forEach((n, i) => { const a = -Math.PI / 2 + i * 2 * Math.PI / nodes.length; n.x = W / 2 + Math.cos(a) * (W / 2 - 100); n.y = H / 2 + Math.sin(a) * (H / 2 - 40); });
  } else if (b.layout === 'tree' || branches) {
    const depth = new Map(), targets = new Set(b.edges.map(e => e.to));
    const queue = nodes.filter(n => !targets.has(n.id)).map(n => n.id);
    if (!queue.length) queue.push(nodes[0].id);
    queue.forEach(id => depth.set(id, 0));
    for (let i = 0; i < queue.length; i++) for (const e of b.edges) if (e.from === queue[i] && !depth.has(e.to)) { depth.set(e.to, depth.get(e.from) + 1); queue.push(e.to); }
    // Every box sits over the middle of the boxes that hang from it, and has the room it needs.
    const own = new Map(nodes.map(n => [n.id, n])), kids = new Map(nodes.map(n => [n.id, []])), taken = new Set();
    for (const id of queue) for (const e of b.edges) if (e.from === id && !taken.has(e.to) && depth.get(e.to) === depth.get(id) + 1) { taken.add(e.to); kids.get(id).push(e.to); }
    const span = id => Math.max(own.get(id).w + 26, kids.get(id).reduce((t, k) => t + span(k), 0));
    const place = (id, left) => {
      const n = own.get(id), list = kids.get(id), full = span(id);
      let x = left + (full - list.reduce((t, k) => t + span(k), 0)) / 2;
      for (const k of list) { place(k, x); x += span(k); }
      n.x = list.length ? (own.get(list[0]).x + own.get(list.at(-1)).x) / 2 : left + full / 2;
      n.y = 52 + (depth.get(id) ?? 0) * 104;
    };
    const tops = nodes.filter(n => !taken.has(n.id)), all = tops.reduce((t, n) => t + span(n.id), 0);
    W = Math.max(W, all);
    let x = (W - all) / 2;
    for (const n of tops) { place(n.id, x); x += span(n.id); }
    H = Math.max(...nodes.map(n => n.y)) + 52;
  } else if (slim) { // one under the other
    W = 400; H = 12;
    nodes.forEach(n => { n.x = W / 2; n.y = H + n.h / 2; H += n.h + 46; });
    H -= 34;
  } else {
    const per = nodes.length <= 4 ? nodes.length : Math.ceil(nodes.length / Math.ceil(nodes.length / 3));
    W = Math.max(W, per * (Math.max(...nodes.map(n => n.w)) + 70));
    H = Math.ceil(nodes.length / per) * 112;
    // Rows alternate direction, so the arrow to the next row stays short.
    nodes.forEach((n, i) => { const row = Math.floor(i / per), c = i % per; n.x = W * ((row % 2 ? per - 1 - c : c) + 0.5) / per; n.y = 56 + row * 112; });
  }
  // An arrow back over several boxes runs around them, along the side.
  const far = e => { const p = nodes.find(n => n.id === e.from), q = nodes.find(n => n.id === e.to); return p && q && nodes.some(n => n !== p && n !== q && Array.from({ length: 19 }, (_, i) => (i + 1) / 20).some(t => Math.abs(p.x + (q.x - p.x) * t - n.x) < n.w / 2 + 5 && Math.abs(p.y + (q.y - p.y) * t - n.y) < n.h / 2 + 5)); };
  const side = Math.max(...nodes.map(n => n.x + n.w / 2)), under = Math.max(...nodes.map(n => n.y + n.h / 2)), level = Math.max(...nodes.map(n => n.y)) - Math.min(...nodes.map(n => n.y)) < 10;
  if (b.edges.some(far)) { if (level) H = Math.max(H, under + 56); else W = Math.max(W, side + 90); }
  const s = canvas(W, H, `Diagram: ${nodes.map(n => n.label).join(', ')}`);
  const at = Object.fromEntries(nodes.map(n => [n.id, n]));
  const edge = (n, dx, dy) => { const k = Math.min((n.w / 2 + 6) / Math.abs(dx || 1e-9), (n.h / 2 + 6) / Math.abs(dy || 1e-9)); return [n.x + dx * k, n.y + dy * k]; };
  const drawn = new Set();
  const connect = e => {
    if (e.from === e.to || drawn.has(e)) return;
    drawn.add(e);
    const p = at[e.from], q = at[e.to];
    const back = b.edges.some(o => o.from === e.to && o.to === e.from) ? 9 : 0;
    const len = Math.hypot(q.x - p.x, q.y - p.y) || 1, ox = -(q.y - p.y) / len * back, oy = (q.x - p.x) / len * back;
    const [x1, y1] = edge(p, q.x - p.x, q.y - p.y), [x2, y2] = edge(q, p.x - q.x, p.y - q.y);
    // A straight arrow that would run through another box goes around it.
    const others = nodes.filter(n => n !== p && n !== q), hits = pts => pts.some(([x, y]) => others.some(n => Math.abs(x - n.x) < n.w / 2 + 5 && Math.abs(y - n.y) < n.h / 2 + 5));
    const curve = (cx, cy) => Array.from({ length: 25 }, (_, i) => { const t = i / 24, u = 1 - t; return [u * u * x1 + 2 * u * t * cx + t * t * x2, u * u * y1 + 2 * u * t * cy + t * t * y2]; });
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, ways = hits(curve(mx, my)) ? [80, -80, 160, -160, 240, -240, 340, -340].map(k => [mx - (y2 - y1) / len * k, my + (x2 - x1) / len * k]).filter(([cx, cy]) => curve(cx, cy).every(([x, y]) => x > 6 && x < W - 6 && y > 4 && y < H - 4) && !hits(curve(cx, cy))) : [];
    let mid = [mx, my];
    if (ways.length) {
      const [cx, cy] = ways[0], a = Math.atan2(y2 - cy, x2 - cx), k = 10;
      mid = curve(cx, cy)[12];
      s.append(stroke('path', { d: `M${x1} ${y1}Q${cx} ${cy} ${x2} ${y2}` }, 'blue'), stroke('path', { d: `M${x2 - k * Math.cos(a - 0.45)} ${y2 - k * Math.sin(a - 0.45)}L${x2} ${y2}L${x2 - k * Math.cos(a + 0.45)} ${y2 - k * Math.sin(a + 0.45)}` }, 'blue'));
    } else if (hits(curve(mx, my))) {
      const pts = level ? [[p.x, p.y + p.h / 2 + 4], [p.x, under + 26], [q.x, under + 26], [q.x, q.y + q.h / 2 + 6]] : [[p.x + p.w / 2 + 4, p.y], [side + 34, p.y], [side + 34, q.y], [q.x + q.w / 2 + 6, q.y]];
      mid = level ? [(p.x + q.x) / 2, under + 40] : [side + 38, (p.y + q.y) / 2];
      s.append(stroke('path', { d: `M${pts.slice(0, 3).join('L')}` }, 'blue')); arrow(s, ...pts[2], ...pts[3], 'blue');
    } else arrow(s, x1 + ox, y1 + oy, x2 + ox, y2 + oy, 'blue');
    if (e.label) {
      const flat = Math.abs(q.y - p.y) < 30;
      s.append(...multiline(mid[0] + ox * 2 + (flat ? 0 : 8), mid[1] + oy * 2 - (flat ? 16 : 0), wrap(e.label, 14), { size: 13, color: 'blue', anchor: flat ? 'middle' : 'start' }, 14));
    }
  };
  const seen = new Set();
  nodes.forEach(n => {
    s.append(stroke('rect', { x: n.x - n.w / 2, y: n.y - n.h / 2, width: n.w, height: n.h, rx: 9 }, 'yellow'), ...multiline(n.x, n.y, n.lines, {}));
    seen.add(n.id);
    b.edges.filter(e => seen.has(e.from) && seen.has(e.to)).forEach(connect);
  });
  return s;
}

function sketch(b) {
  const k = 5.6, ky = 3.8, s = canvas(560, 380, `Sketch: ${b.shapes.map(x => x.text).filter(Boolean).join(', ')}`);
  for (const h of b.shapes) {
    const x = h.x * k, y = h.y * ky, x2 = h.x2 * k, y2 = h.y2 * ky;
    if (h.kind === 'rect') {
      s.append(stroke('rect', { x, y, width: h.w * k, height: h.h * ky, rx: 3 }));
      if (h.text) s.append(...multiline(x + h.w * k / 2, y + h.h * ky / 2, wrap(h.text, Math.max(6, h.w * k / 9))));
    } else if (h.kind === 'circle') {
      s.append(stroke('circle', { cx: x, cy: y, r: h.r * 4.4 }));
      if (h.text) s.append(...multiline(x, y, wrap(h.text, Math.max(6, h.r))));
    } else if (h.kind === 'label') s.append(label(x, y, h.text, { anchor: h.x > 80 ? 'end' : h.x < 20 ? 'start' : 'middle', color: 'yellow' }));
    else {
      if (h.kind === 'arrow') arrow(s, x, y, x2, y2, 'pink'); else s.append(stroke('line', { x1: x, y1: y, x2, y2 }));
      if (h.text) s.append(h.kind === 'arrow'
        ? label(x2 + (h.x2 > 75 ? -10 : 10), y2 + (y2 > y + 5 ? -6 : y2 < y - 5 ? 6 : -14), h.text, { anchor: h.x2 > 75 ? 'end' : 'start', color: 'pink' })
        : label((x + x2) / 2, (y + y2) / 2 - 12, h.text));
    }
  }
  return s;
}

const group = (...kids) => { const g = svg('g', { 'data-part': '' }); g.append(...kids); return g; };
const inPart = (s, fn) => { const g = group(); fn(g); s.append(g); return g; };
const near = (x, W) => (x > W * 0.8 ? 'end' : x < W * 0.2 ? 'start' : 'middle');

// Names that travel beside their part, and where: movement -> box. All parts are looked at, named yet or not, so a name has the same place in every step.
const NAME = 16;
function riders(b, moves) {
  const all = (b.still ?? b.parts).map(p => ({ p, at: p.label ?? p.spot, text: p.name || p.called || p.was })).filter(({ at, text }) => text && carries(moves.list[at?.m])), out = new Map(), list = [];
  for (const { p, at, text } of all) {
    const own = p.strokes.filter(k => moves.chain(k.m).includes(moves.list[at.m])), box = own.length ? boxOf(own.map(k => k.d)) : [at.tx - 6, at.ty - 6, at.tx + 6, at.ty + 6], lines = wrap(text, 13);
    if (!list.some(o => o.m === at.m) && travels(moves, at.m, [at.tx, at.ty], box)) list.push({ m: at.m, at: [at.tx, at.ty], box, w: Math.max(...lines.map(l => width(l, NAME))) + 2, h: lines.length * (NAME + 1) });
  }
  if (!list.length) return out;
  const fixed = (b.still ?? b.parts).filter(p => p.strokes.some(k => k.solid) && !p.strokes.some(k => k.m !== undefined)).map(p => boxOf(p.strokes.map(k => k.d))).filter(([x0, y0, x1, y1]) => (x1 - x0) * (y1 - y0) < 12_000);
  list.sort((p, q) => p.m - q.m);
  beside(moves, list, fixed).forEach((box, i) => out.set(list[i].m, box));
  return out;
}

function drawing(b) {
  const s = canvas(600, 400, `Drawing: ${b.subject}. ${b.parts.map(p => p.name).filter(Boolean).join(', ')}`);
  if (!b.parts.some(p => p.strokes.length)) { // no picture came back: the names still help
    const u = el('ul'); b.parts.forEach(p => { const li = rich(p.name, el('li')); li.dataset.part = ''; u.append(li); }); return u;
  }
  const moves = b.moves ? motion(b.moves) : null, does = i => moves?.list[i], rides = moves ? riders(b, moves) : new Map();
  // Labels sit in the side strips, in the order of the things they point at, so that no two overlap and few lines cross.
  const spots = new Map(), leads = svg('g'), tall = p => wrap(p.name, 13).length * 17 + 9;
  for (const left of [true, false]) {
    const list = [...(b.still ?? []), ...b.parts].filter(p => p.label && p.name && !rides.has(p.label.m) && (p.label.x < 300) === left).sort((p, q) => p.label.ty - q.label.ty);
    let y = 4;
    for (const p of list) { const h = tall(p), at = Math.max(y + h / 2, p.label.y); spots.set(p, at); y = at + h / 2; }
    let low = 396;
    for (const p of list.reverse()) { const h = tall(p), at = Math.min(low - h / 2, spots.get(p)); spots.set(p, at); low = at - h / 2; }
  }
  let dots = 3000; // in the whole picture
  const place = (whole, p, again, part) => {
    let g = whole, now;
    for (const k of p.strokes) {
      if (k.m !== now) { g = whole; now = k.m; if (does(now)) { g = svg('g', { 'data-move': now }); whole.append(g); } } // lines that move together share a group
      if (does(k.m)?.do === 'flow') { // dots that run along the line
        const o = does(k.m), gap = spacing(o, k.d, Math.min(400, dots)), line = svg('path', { d: k.d, class: `ink flow c-${k.color || 'chalk'}`, 'data-gap': gap });
        line.style.strokeWidth = k.w ?? 5; line.style.strokeDasharray = `${o.long} ${gap - o.long}`;
        dots -= measure(k.d).length / gap;
        g.append(line);
        continue;
      }
      if (k.solid) g.append(svg('path', { d: k.d, class: `ink wash solid s-${k.solid}` })); // covers what lies behind it
      else if (k.fill || k.wash) g.append(svg('path', { d: k.d, class: `ink wash w-${k.wash ?? k.color}` }));
      if (!k.color) continue;
      const line = stroke('path', { d: k.d }, k.color);
      if (k.w && !again) line.style.strokeWidth = k.w; else if (p.z !== undefined && !again) line.style.strokeWidth = 1.8;
      g.append(line);
    }
    if (again) whole.setAttribute('class', 'again');
    if (!p.label || !p.name) return;
    const left = p.label.x < 300, y = spots.get(p) ?? p.label.y, x = left ? 8 : 592, lines = wrap(p.name, 13);
    const w = Math.max(...lines.map(l => width(l))) + 6, sx = left ? x + w : x - w;
    // Labels lie on top of the whole picture, or a layer in front would hide the end of the line.
    const lead = svg('g', part === undefined ? { class: 'done' } : { 'data-with': part });
    leads.append(lead);
    const [x0, y0, x1, y1] = rides.get(p.label.m) ?? [];
    if (x0 !== undefined) { // it travels with its part
      Object.assign(lead.dataset, { goes: moves.name(p.label.m, [p.label.tx, p.label.ty], [x0, y0, x1, y1]), tx: p.label.tx, ty: p.label.ty });
      const name = svg('g', { class: 'ink name' });
      name.append(...multiline((x0 + x1) / 2, (y0 + y1) / 2, wrap(p.name, 13), { color: 'yellow', size: NAME }, NAME + 1));
      for (const t of name.children) t.setAttribute('class', 'f-yellow halo');
      lead.append(name);
      return;
    }
    if (carries(does(p.label.m))) Object.assign(lead.dataset, { goes: p.label.m, tx: p.label.tx, ty: p.label.ty });
    const line = svg('g');
    line.append(stroke('path', { d: `M${sx} ${y}L${p.label.tx} ${p.label.ty}` }, 'dim'), svg('circle', { cx: p.label.tx, cy: p.label.ty, r: 3, class: 'ink dot' }));
    lead.append(line, ...multiline(x, y, lines, { anchor: left ? 'start' : 'end', color: 'yellow', size: 16 }, 17));
  };
  if (b.still) { const g = svg('g', { class: 'done' }); b.still.forEach(p => { const k = svg('g'); place(k, p); g.append(k); }); s.append(g); }
  // Drawn in the order it is spoken of, but stacked from back to front.
  const all = b.parts.map((p, i) => { const named = p.name || p.z === undefined, g = named ? group() : svg('g'); if (named) g.dataset.part = i; place(g, p, !!b.still, i); return { g, z: p.z ?? i }; });
  s.append(...all.sort((p, q) => p.z - q.z).map(x => x.g), leads);
  if (moves) MOVING.set(s, moves);
  return s;
}

function atom(b) {
  const s = canvas(640, 400, `${b.name || 'Atom'}: ${b.protons} protons, ${b.neutrons} neutrons`), cx = 230, cy = 200;
  // Shells fill 2, 8, 8, 18, which holds for the main groups up to krypton once 3d is counted in the third shell.
  const count = b.protons - b.charge, sub = [[0, 2], [1, 2], [1, 6], [2, 2], [2, 6], [3, 2], [2, 10], [3, 6]], shells = [];
  let left = b.charge > 0 && b.protons > 20 ? b.protons : Math.max(0, count); // ions of the fourth row lose their outer electrons first
  for (const [n, cap] of sub) { const k = Math.min(cap, left); if (k) shells[n] = (shells[n] ?? 0) + k; left -= k; }
  if (b.charge >= 0 && (b.protons === 24 || b.protons === 29)) { shells[3]--; shells[2]++; }
  if (b.charge > 0 && b.protons > 20) for (let i = 0; i < b.charge; i++) { const last = shells.findLastIndex(Boolean); if (last < 0) break; shells[last]--; if (!shells[last]) shells.length = last; }
  inPart(s, g => g.append(svg('circle', { cx, cy, r: 34, class: 'ink wash w-pink' }), stroke('circle', { cx, cy, r: 34 }, 'pink'), label(cx, cy - 9, `${b.protons} p`), label(cx, cy + 10, `${b.neutrons} n`)));
  shells.forEach((k, i) => inPart(s, g => {
    const r = 64 + i * 38;
    g.append(stroke('circle', { cx, cy, r }, 'blue'));
    for (let e = 0; e < k; e++) { const a = -Math.PI / 2 + e * 2 * Math.PI / k; g.append(svg('circle', { cx: cx + r * Math.cos(a), cy: cy + r * Math.sin(a), r: 6, class: 'ink electron' })); }
    g.append(label(440, 90 + i * 34, say(`shell ${i + 1}: ${k} electron${k === 1 ? '' : 's'}`, `${i + 1}: ${k} e⁻`), { anchor: 'start', color: 'blue' }));
  }));
  if (b.name || b.charge) s.append(label(440, 50, `${b.name}${b.charge ? ` (${Math.abs(b.charge) > 1 ? Math.abs(b.charge) : ''}${b.charge > 0 ? '+' : '−'})` : ''}`, { anchor: 'start', color: 'yellow', size: 22 }));
  return s;
}

function wave(b) {
  // A unit of time belongs to the period, never to the height of the wave.
  const time = /^([µumn]?s|min|h|(milli|micro)?seconds?|minutes?|hours?)$/i.test(b.unit);
  const s = canvas(620, 300, `Wave, wavelength ${b.wavelength} ${b.unit}`), L = 230, A = 78, x0 = 40, y0 = 160;
  inPart(s, g => arrow(g, x0 - 10, y0, 600, y0));
  let d = ''; for (let x = 0; x <= 540; x += 4) d += `${x ? 'L' : 'M'}${x0 + x} ${(y0 - A * Math.sin(2 * Math.PI * x / L)).toFixed(1)}`;
  inPart(s, g => g.append(stroke('path', { d }, 'yellow')));
  inPart(s, g => { arrow(g, x0 + L / 4, y0, x0 + L / 4, y0 - A + 3, 'pink'); g.append(label(x0 + L / 4, y0 + 18, b.amplitude ? `${say('amplitude', 'A =')} ${pretty(b.amplitude)}${time ? '' : ` ${b.unit}`}` : say('amplitude', 'A'), { color: 'pink', size: 15 })); });
  inPart(s, g => { const y = 48, a = x0 + L / 4, c = a + L; arrow(g, (a + c) / 2, y, a, y, 'blue'); arrow(g, (a + c) / 2, y, c, y, 'blue'); g.append(label((a + c) / 2, y - 16, `${time ? say('period', 'T =') : say('wavelength', 'λ =')} ${pretty(b.wavelength)} ${b.unit}`, { color: 'blue' })); });
  return s;
}

function projectile(b) {
  const G = b.g ?? 9.81, ask = v => (b.hide ? '?' : pretty(Number(v.toPrecision(3)))), a = b.angle * Math.PI / 180, vx = b.speed * Math.cos(a), vy = b.speed * Math.sin(a);
  const T = (vy + Math.sqrt(vy * vy + 2 * G * b.height)) / G, R = b.angle === 90 ? 0 : vx * T, top = b.height + vy * vy / (2 * G);
  const s = canvas(620, 360, `Projectile at ${b.speed} m/s and ${b.angle} degrees`), k = Math.min(500 / Math.max(R, 1e-9), 230 / Math.max(top, 1e-9)), x0 = 60, y0 = 310;
  const X = x => x0 + x * k, Y = y => y0 - y * k;
  inPart(s, g => { g.append(stroke('path', { d: `M20 ${y0}L605 ${y0}` })); if (b.height) g.append(stroke('path', { d: `M20 ${Y(b.height)}L${x0} ${Y(b.height)}L${x0} ${y0}` })); });
  const tip = Math.max(14, Y(b.height) - 80 * Math.sin(a) - 20), crowded = vy > 0.01 && Math.abs(tip - (b.angle > 70 ? Y(top) + 4 : (Y(top) + y0) / 2 + 20)) < 20 && X(vx * vy / G) < 330;
  if (!b.speed) inPart(s, g => { arrow(g, X(0) + 24, Y(b.height), X(0) + 24, Y(b.height) + 60, 'pink'); g.append(label(X(0) + 36, Y(b.height) + 30, `${pretty(b.height)} m`, { anchor: 'start', color: 'pink' })); });
  else inPart(s, g => { arrow(g, X(0), Y(b.height), X(0) + 80 * Math.cos(a), Y(b.height) - 80 * Math.sin(a), 'pink'); g.append(label(a > 1.2 ? X(0) + 40 : 12, crowded ? tip + 26 : tip, `${pretty(b.speed)} m/s${say(' at', ',')} ${pretty(b.angle)}°`, { anchor: 'start', color: 'pink' })); });
  let d = ''; for (let i = 0; i <= 80; i++) { const t = T * i / 80; d += `${i ? 'L' : 'M'}${X(vx * t).toFixed(1)} ${Y(b.height + vy * t - G * t * t / 2).toFixed(1)}`; }
  inPart(s, g => { g.append(stroke('path', { d }, 'yellow')); for (let i = 1; i < 6; i++) { const t = T * i / 6; g.append(svg('circle', { cx: X(vx * t), cy: Y(b.height + vy * t - G * t * t / 2), r: 5, class: 'ink dot' })); } });
  if (vy > 0.01) inPart(s, g => { const x = X(vx * vy / G); g.append(stroke('path', { d: `M${x} ${Y(top)}L${x} ${y0}` }, 'blue'), label(x + 8, b.angle > 70 ? Y(top) + 4 : (Y(top) + y0) / 2 + 20, `${say('highest', 'h =')} ${ask(top)} m`, { anchor: 'start', color: 'blue' })); });
  inPart(s, g => g.append(label((X(0) + X(R)) / 2, y0 + 24, `${b.speed && b.angle !== 90 ? `${say('range', 'x =')} ${ask(R)} m, ` : ''}${say('in the air', 't =')} ${ask(T)} s`, { color: 'green' })));
  return s;
}

function incline(b) {
  // Very flat and very steep ramps are drawn a little less so. The numbers stay exact.
  const real = b.angle * Math.PI / 180, a = Math.min(60, Math.max(8, b.angle)) * Math.PI / 180, W = b.mass * (b.g ?? 9.81), s = canvas(620, 400, `Block of ${b.mass} kg on a ${b.angle} degree ramp`), f = v => pretty(Number(v.toPrecision(3))), F = v => (b.hide ? '?' : f(v));
  const run = Math.min(420, 270 / Math.tan(a)), rise = run * Math.tan(a), x0 = b.angle > 40 ? 170 : 110, y0 = 360, u = [Math.cos(a), -Math.sin(a)], n = [-Math.sin(a), -Math.cos(a)];
  inPart(s, g => { g.append(stroke('path', { d: `M${x0} ${y0}L${x0 + run} ${y0}L${x0 + run} ${y0 - rise}Z` }), stroke('path', { d: `M${x0 + 50} ${y0}A50 50 0 0 0 ${x0 + 50 * u[0]} ${y0 + 50 * u[1]}` }, 'yellow'), label(x0 + 74, y0 - 74 * Math.tan(a / 2) - 2, `${f(b.angle)}°`, { color: 'yellow' })); });
  const mx = x0 + run * 0.52, my = y0 - rise * 0.52, pt = (i, j) => [mx + u[0] * i + n[0] * j, my + u[1] * i + n[1] * j], c = pt(0, 24);
  inPart(s, g => { const q = [pt(-32, 0), pt(32, 0), pt(32, 48), pt(-32, 48)].map(p => p.map(v => v.toFixed(1)).join(' ')); g.append(stroke('path', { d: `M${q.join('L')}Z` }, 'yellow'), label(...c, `${f(b.mass)} kg`, { size: 14 })); });
  const force = (from, to, text, color, anchor = 'start', dx = 8, dy = 0) => inPart(s, g => { arrow(g, ...from, ...to, color); const t = label(to[0] + dx, to[1] + dy, text, { anchor, color, size: 15 }); t.classList.add('halo'); g.append(t); });
  const long = Math.min(388 - c[1] - 30, 112); // all three arrows on one scale
  force(c.map((v, i) => v + [0, 30][i]), [c[0], c[1] + 30 + long], `${say('weight', 'mg =')} ${F(W)} N`, 'pink');
  force(pt(0, 50), pt(0, 50 + Math.max(12, long * Math.cos(real))), `${say('normal', 'N =')} ${F(W * Math.cos(real))} N`, 'blue', 'end', -8);
  force(pt(-34, 24), pt(-34 - Math.max(12, long * Math.sin(real)), 24), `${say('along ramp', 'mg sin θ =')} ${F(W * Math.sin(real))} N`, 'green', 'end', -10, b.angle > 55 ? 12 : -8);
  if (b.friction) force(pt(34, 24), pt(34 + 60, 24), say('friction', 'f'), 'chalk', 'end', -8, -8);
  return s;
}

function triangle(b) {
  const s = canvas(560, 360, `Triangle with sides ${b.a}, ${b.b}, ${b.c}`), angle = (o, p, q) => Math.acos((p * p + q * q - o * o) / (2 * p * q));
  // Side c is the base from A to B. Side a is opposite A.
  const A = angle(b.a, b.b, b.c), B = angle(b.b, b.a, b.c), C = Math.PI - A - B, cx = b.b * Math.cos(A), cy = b.b * Math.sin(A);
  const lo = Math.min(0, cx), hi = Math.max(b.c, cx), k = Math.min(400 / (hi - lo), 240 / cy), X = x => 280 + (x - (lo + hi) / 2) * k, Y = y => 180 + (cy / 2 - y) * k;
  const P = (() => {
    if (Math.abs(C - Math.PI / 2) > 1e-3) return [[X(0), Y(0)], [X(b.c), Y(0)], [X(cx), Y(cy)]];
    const q = Math.min(400 / b.a, 240 / b.b), x = 280 - b.a * q / 2, y = 180 + b.b * q / 2; // a right angle stands on the ground: wall, floor and ladder
    return [[x, y - b.b * q], [x + b.a * q, y], [x, y]];
  })(), mid = P.reduce((m, p) => [m[0] + p[0] / 3, m[1] + p[1] / 3], [0, 0]);
  const away = (x, y, d) => { const l = Math.hypot(x - mid[0], y - mid[1]) || 1; return [x + (x - mid[0]) / l * d, y + (y - mid[1]) / l * d]; };
  [[1, 2, b.a, 0], [0, 2, b.b, 1], [0, 1, b.c, 2]].forEach(([i, j, v, t]) => inPart(s, g => {
    const m = [(P[i][0] + P[j][0]) / 2, (P[i][1] + P[j][1]) / 2], nx = P[j][1] - P[i][1], ny = P[i][0] - P[j][0], l = Math.hypot(nx, ny), sgn = Math.sign(nx * (m[0] - mid[0]) + ny * (m[1] - mid[1])) || 1;
    const lx = m[0] + nx / l * sgn * 16, text = b.labels[t] || (b.hide && b.labels.some(Boolean) ? '?' : pretty(v));
    g.append(stroke('path', { d: `M${P[i]}L${P[j]}` }, 'yellow'), label(lx, m[1] + ny / l * sgn * 18, text, { anchor: Math.abs(nx) < l * 0.3 ? 'middle' : nx * sgn > 0 ? 'start' : 'end' }));
  }));
  [[0, A, 'A'], [1, B, 'B'], [2, C, 'C']].forEach(([i, r, name]) => inPart(s, g => {
    const deg = r * 180 / Math.PI, [x, y] = P[i], to = Math.hypot(mid[0] - x, mid[1] - y) || 1, right = Math.abs(deg - 90) < 0.05;
    if (right) { const o = P.filter((_, j) => j !== i).map(p => { const d = Math.hypot(p[0] - x, p[1] - y); return [(p[0] - x) / d * 18, (p[1] - y) / d * 18]; }); g.append(stroke('path', { d: `M${x + o[0][0]} ${y + o[0][1]}l${o[1][0]} ${o[1][1]}l${-o[0][0]} ${-o[0][1]}` }, 'pink')); }
    const [m, n] = P.filter((_, j) => j !== i).map(p => { const d = Math.hypot(p[0] - x, p[1] - y); return [(p[0] - x) / d, (p[1] - y) / d]; }), dx = m[0] + n[0], dy = m[1] + n[1], l = Math.hypot(dx, dy) || 1, d = Math.min(to * 1.1, Math.max(right ? 40 : 34, 13 / Math.tan(r / 2) + 16)); // where there is room between the two sides
    const edge = Math.min(...P.filter((_, j) => j !== i).map(p => Math.hypot(p[0] - x, p[1] - y)));
    if (edge < 80 && !b.hide) { const next = P.filter((_, j) => j !== i).sort((p, q) => Math.hypot(p[0] - x, p[1] - y) - Math.hypot(q[0] - x, q[1] - y))[0], e = next[0] > x ? -1 : 1; g.append(label(x + e * 10, y, `${name} ${pretty(Number(deg.toFixed(1)))}°`, { anchor: e < 0 ? 'end' : 'start', color: 'pink' })); return; } // no room inside
    g.append(label(x + dx / l * d, y + dy / l * d, b.hide ? (right ? '' : '?') : `${pretty(Number(deg.toFixed(1)))}°`, { color: 'pink', size: 14 }), label(...away(x, y, 18), name));
  }));
  return s;
}

// 2100 is $2,100, 3.5 is $3.50, and 0.006 stays $0.006.
const cash = (v, coin) => v.toLocaleString(coin === '₹' ? 'en-IN' : 'en-US', Number.isInteger(v) ? {} : Math.abs(v - Number(v.toFixed(2))) > Math.abs(v) * 0.01 ? { maximumSignificantDigits: 3 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// "$" and "$ per year" stand before the number, "$ trillion" around it.
const amountOf = (v, unit) => { const m = /^([$€£¥₹])\s*(.*)$/.exec(unit); return m ? `${v < 0 ? '−' : ''}${m[1]}${/illion|crore|lakh|thousand|bn|^m$/i.test(m[2]) ? pretty(Math.abs(v)) : cash(Math.abs(v), m[1])}${m[2] ? ` ${m[2]}` : ''}` : `${tick(v)}${unit === '%' || unit === '°' ? ` ${unit}` : unit ? ` ${unit}` : ''}`; };
function chart(b) {
  const row = 38, slim = phone?.matches, W = slim ? 460 : 620, left = slim ? 140 : 170, s = canvas(W, b.bars.length * row + 16, `Bar chart: ${b.bars.map(x => `${x.label} ${x.value}`).join(', ')}`);
  const value = x => amountOf(x.value, b.unit), room = Math.min(260, Math.max(60, ...b.bars.map(x => width(value(x), 14))) + 24);
  const lo = Math.min(0, ...b.bars.map(x => x.value)), hi = Math.max(0, ...b.bars.map(x => x.value)), X = v => left + (v - lo) / (hi - lo || 1) * (W - left - room);
  b.bars.forEach((x, i) => {
    const y = i * row + 12;
    s.append(label(left - 12, y + 13, x.label.length > 20 ? x.label.slice(0, 19) + '…' : x.label, { anchor: 'end', size: 15 }),
      svg('rect', { x: Math.min(X(0), X(x.value)), y, width: Math.max(2, Math.abs(X(x.value) - X(0))), height: 26, rx: 3, class: 'ink bar' }),
      label(Math.max(X(0), X(x.value)) + 8, y + 13, value(x), { anchor: 'start', size: 14 }));
  });
  return s;
}

function table(b) {
  const box = el('div', 'table-wrap'), t = el('table');
  if (b.headers.some(Boolean)) { const tr = t.createTHead().insertRow(); b.headers.forEach(h => tr.append(rich(h, el('th')))); }
  const body = t.createTBody();
  b.rows.forEach(r => { const tr = body.insertRow(); r.forEach(c => tr.append(rich(c, el('td')))); });
  box.append(t);
  return box;
}

function punnett(b) {
  // X before Y, I^A before i, and plain letters side by side
  const rank = g => (/^X/.test(g) ? 0 : /^Y$/.test(g) ? 3 : /^[A-Z]/.test(g) ? 1 : 2), joined = (p, q) => { const two = [p, q].sort((x, y) => rank(x) - rank(y) || (/^X/.test(x) ? 0 : x < y ? -1 : 1)); return two.join(two.some(x => x.length > 1) ? ' ' : ''); };
  const order = (p, q) => (p < q ? p + q : q + p); // capital letters sort first
  const listed = Array.isArray(b.parent1), two = !listed && b.parent1.length === 4;
  const gametes = p => (listed ? p : two ? [p[0] + p[2], p[0] + p[3], p[1] + p[2], p[1] + p[3]] : [...p]), top = gametes(b.parent1), side = gametes(b.parent2);
  const cross = (p, q) => (listed ? joined(p, q) : [...p].map((c, i) => order(c, q[i])).join('')), shows = g => g.match(/../g).map(x => /[A-Z]/.test(x)), kids = [];
  const write = (tag, cls, text) => { const e = el(tag, cls); for (const [i, x] of text.split(/\^(\w+|[+-])/).entries()) if (x) e.append(i % 2 ? el('sup', '', x) : x); return e; };
  const t = el('table', 'punnett'), head = t.createTHead().insertRow();
  head.append(el('th'), ...top.map(a => write('th', 'ink', a)));
  const body = t.createTBody();
  for (const q of side) {
    const tr = body.insertRow();
    tr.append(write('th', 'ink', q));
    for (const p of top) { const g = cross(p, q); kids.push(g); tr.append(b.hide ? el('td', 'ink', '?') : write('td', `ink ${listed || shows(g)[0] ? 'dom' : 'rec'}`, g)); }
  }
  const box = el('div', 'punnett-box'), note = el('p'), of = f => kids.filter(f).length;
  if (listed) { const same = new Map(); for (const g of kids) { const k = g.includes(' ') ? joined(...g.split(' ').sort()) : g; same.set(k, (same.get(k) ?? 0) + 1); } [...same].forEach(([g, n], i) => note.append(i ? ', ' : '', write('span', 'ink', `${pretty(n / kids.length * 100)}% ${g}`))); }
  else if (two) { const n = [[1, 1], [1, 0], [0, 1], [0, 0]].map(([x, y]) => of(g => { const s = shows(g); return s[0] === !!x && s[1] === !!y; })); const left = n.filter(Boolean), gcd = (p, q) => (q ? gcd(q, p % q) : p), d = left.reduce(gcd), D = b.dominant, R = b.recessive; rich(left.map(x => x / d).join(' : ') + (D && R && /[,/]| and /.test(D) ? ` (${D}; ${R})` : ''), note); }
  else { const n = of(g => shows(g)[0]); rich(say(`${n * 25}% ${b.dominant || 'dominant trait'}, ${100 - n * 25}% ${b.recessive || 'recessive trait'}`, `${n * 25}% ${b.dominant}, ${100 - n * 25}% ${b.recessive}`), note); }
  box.append(t);
  if (!b.hide) box.append(note);
  return box;
}

// Code: every space and line as it was written.
function code(b) {
  const box = el('pre', 'code');
  b.text.split('\n').forEach(l => { const d = el('div'); d.dataset.part = ''; d.append(el('span', 'ink', l || ' ')); box.append(d); });
  return box;
}

// A circuit with the battery on the left. Parts follow each other along the wire; a group lies in branches side by side.
function circuit(b) {
  const deep = Math.max(1, ...b.parts.map(p => (Array.isArray(p) ? p.length : 1))), gap = 74, W = 640, x0 = 118, x1 = 610, y0 = 60, y1 = y0 + Math.max(170, (deep - 1) * gap + 110), s = canvas(W, y1 + 40, `Circuit: ${b.source}, ${b.parts.flat().map(p => `${p.kind} ${p.label}`).join(', ')}`);
  const path = (g, d, c = 'chalk') => g.append(stroke('path', { d }, c)), cell = (x1 - x0 - 30) / b.parts.length, mid = (y0 + y1) / 2;
  const swings = /~|\bac\b|a\.c\.|alternating|mains/i.test(b.source);
  if (swings) inPart(s, g => { path(g, `M${x0} ${mid - 20}V${y0}M${x0} ${mid + 20}V${y1}`); g.append(stroke('circle', { cx: x0, cy: mid, r: 20 }, 'yellow'), stroke('path', { d: `M${x0 - 11} ${mid}q5.5 -12 11 0t11 0` }, 'yellow'), label(x0 - 28, mid, b.source.replace(/~/g, '').trim(), { anchor: 'end', color: 'yellow' })); });
  else inPart(s, g => {
    path(g, `M${x0} ${mid - 8}V${y0}`); path(g, `M${x0} ${mid + 8}V${y1}`); path(g, `M${x0 - 24} ${mid - 8}h48`, 'yellow'); path(g, `M${x0 - 12} ${mid + 8}h24`, 'yellow');
    g.append(label(x0 - 34, mid - 20, '+', { color: 'yellow' }), label(x0 - 34, mid + 20, '−', { color: 'yellow' }), label(x0 - 34, mid, b.source, { anchor: 'end', color: 'yellow' }));
  });
  const part = (g, p, a, z, y) => {
    const c = (a + z) / 2, r = 26, wire = (l, q) => path(g, `M${a} ${y}H${l}M${q} ${y}H${z}`), ring = t => { wire(c - 18, c + 18); g.append(stroke('circle', { cx: c, cy: y, r: 18 }, 'pink')); if (t) g.append(label(c, y, t)); };
    if (p.kind === 'resistor') { wire(c - r, c + r); path(g, `M${c - r} ${y - 11}h${2 * r}v22h${-2 * r}Z`, 'blue'); }
    else if (p.kind === 'lamp') { ring(); path(g, `M${c - 12.7} ${y - 12.7}l25.4 25.4M${c + 12.7} ${y - 12.7}l-25.4 25.4`, 'pink'); }
    else if (p.kind === 'switch') { wire(c - 22, c + 22); path(g, p.open ? `M${c - 22} ${y}L${c + 16} ${y - 24}` : `M${c - 22} ${y}H${c + 22}`, 'green'); g.append(svg('circle', { cx: c - 22, cy: y, r: 4, class: 'ink dot' }), svg('circle', { cx: c + 22, cy: y, r: 4, class: 'ink dot' })); }
    else if (p.kind === 'capacitor') { wire(c - 6, c + 6); path(g, `M${c - 6} ${y - 18}v36M${c + 6} ${y - 18}v36`, 'blue'); }
    else if (p.kind === 'diode') { wire(c - 12, c + 12); path(g, `M${c - 12} ${y - 13}v26L${c + 12} ${y}ZM${c + 12} ${y - 13}v26`, 'green'); }
    else if (p.kind === 'inductor') { wire(c - 32, c + 32); path(g, `M${c - 32} ${y}${'a8 8 0 0 1 16 0'.repeat(4)}`, 'blue'); }
    else ring({ ammeter: 'A', voltmeter: 'V', motor: 'M' }[p.kind]);
    if (p.label) g.append(label(c, y - (p.kind === 'switch' && p.open ? 36 : 30), p.label, { color: 'yellow', size: 15 }));
  };
  b.parts.forEach((p, i) => {
    const a = x0 + 30 + i * cell, z = a + cell;
    if (!i) inPart(s, g => path(g, `M${x0} ${y0}H${a}`)).removeAttribute('data-part');
    inPart(s, g => {
      if (!Array.isArray(p)) return part(g, p, a, z, y0);
      const l = a + 16, q = z - 16;
      path(g, `M${a} ${y0}H${l}M${q} ${y0}H${z}M${l} ${y0}V${y0 + (p.length - 1) * gap}M${q} ${y0}V${y0 + (p.length - 1) * gap}`);
      g.append(svg('circle', { cx: l, cy: y0, r: 4, class: 'ink dot' }), svg('circle', { cx: q, cy: y0, r: 4, class: 'ink dot' }));
      p.forEach((x, k) => part(g, x, l, q, y0 + k * gap));
    });
  });
  inPart(s, g => path(g, `M${x1} ${y0}V${y1}H${x0}`)).removeAttribute('data-part');
  return s;
}

function clock(b) {
  const s = canvas(420, 330, `Clock at ${b.hour}:${String(b.minute).padStart(2, '0')}`), cx = 210, cy = 150, at = (turn, r) => [cx + r * Math.sin(turn * 2 * Math.PI), cy - r * Math.cos(turn * 2 * Math.PI)];
  inPart(s, g => { g.append(stroke('circle', { cx, cy, r: 138 })); for (let m = 0; m < 60; m++) { const [x, y] = at(m / 60, 134), [p, q] = at(m / 60, m % 5 ? 129 : 124); g.append(stroke('path', { d: `M${x} ${y}L${p} ${q}` }, 'dim')); } for (let h = 1; h <= 12; h++) g.append(label(...at(h / 12, 108), String(h), { size: 22 })); });
  const hand = (turn, r, w, c) => inPart(s, g => { const [x, y] = at(turn, r), l = stroke('path', { d: `M${cx} ${cy}L${x} ${y}` }, c); l.style.strokeWidth = w; g.append(l); });
  hand((b.hour % 12 + b.minute / 60) / 12, 62, 7, 'yellow'); hand(b.minute / 60, 94, 4, 'blue');
  s.append(svg('circle', { cx, cy, r: 7, class: 'ink dot' }));
  if (!b.hide) s.append(label(cx, 312, `${b.hour}:${String(b.minute).padStart(2, '0')}`, { size: 22, color: 'yellow' }));
  return s;
}

// Reactions of a beam on two supports, or on one fixed end, from the balance of forces and turning effects.
export function reactions({ supports, loads }) {
  const force = l => (l.to === undefined ? l.size : l.size * (l.to - l.x)), place = l => (l.to === undefined ? l.x : (l.x + l.to) / 2), all = loads.reduce((t, l) => t + force(l), 0);
  if (supports.length === 1) return supports[0].kind === 'fixed' ? [all] : null;
  if (supports.length > 2 || supports.some(s => s.kind === 'fixed') || supports[0].x === supports[1].x) return null; // more unknowns than balances
  const [p, q] = supports, R = loads.reduce((t, l) => t + force(l) * (place(l) - p.x), 0) / (q.x - p.x);
  return [all - R, R];
}
function beam(b) {
  const s = canvas(640, 330, `Beam of ${b.length} m`), X = x => 60 + x / b.length * 520, y = 160, R = b.hide ? null : reactions(b), f = v => pretty(Number(v.toPrecision(Math.abs(v) >= 1000 ? 6 : 4))), arrows = v => (v < 0 ? '↓' : '↑');
  const end = p => p.x > b.length / 2;
  inPart(s, g => {
    g.append(stroke('path', { d: `M60 ${y}H580v14H60Z` }, 'blue'));
    b.supports.forEach((p, i) => {
      const x = X(p.x);
      if (p.kind === 'fixed') { const e = end(p) ? 1 : -1; let d = `M${x} ${y - 40}v94`; for (let k = 0; k < 7; k++) d += `M${x} ${y - 36 + k * 14}l${e * 14} 12`; g.append(stroke('path', { d })); }
      else g.append(stroke('path', { d: `M${x} ${y + 14}l-14 24h28Z${p.kind === 'pin' ? `M${x - 22} ${y + 46}h44` : ''}` }), ...(p.kind === 'roller' ? [stroke('circle', { cx: x - 7, cy: y + 44, r: 5 }), stroke('circle', { cx: x + 7, cy: y + 44, r: 5 })] : []));
      if (!R) return;
      if (p.kind === 'fixed') { // the wall holds the beam up and also keeps it from turning
        const turn = b.loads.reduce((t, l) => t + (l.to === undefined ? l.size * Math.abs(l.x - p.x) : l.size * (l.to - l.x) * Math.abs((l.x + l.to) / 2 - p.x)), 0), o = { color: 'green', size: 15, anchor: end(p) ? 'end' : 'start' }, tx = x + (end(p) ? -10 : 10);
        g.append(label(tx, y + 36, `R = ${f(Math.abs(R[i]))} ${b.unit} ${arrows(R[i])}`, o), label(tx, y + 58, `M = ${f(turn)} ${b.unit}·m`, o));
      } else { const close = b.supports.length > 1 && Math.abs(X(b.supports[0].x) - X(b.supports[1].x)) < 130; g.append(label(x, y + (close && i ? 92 : 72), `R${b.supports.length > 1 ? '₁₂'[i] : ''} = ${f(Math.abs(R[i]))} ${b.unit} ${arrows(R[i])}`, { color: 'green', size: 15 })); }
    });
    // How far apart everything is: the supports, and both ends.
    const marks = [...new Set([0, ...b.supports.map(p => p.x), b.length])].sort((p, q) => p - q), dy = 288;
    for (let i = 1; i < marks.length; i++) { const p = X(marks[i - 1]), q = X(marks[i]), m = (p + q) / 2; arrow(g, m, dy, p, dy, 'blue'); arrow(g, m, dy, q, dy, 'blue'); g.append(label(m, dy + 18, `${pretty(marks[i] - marks[i - 1])} m`, { color: 'blue', size: 15 })); }
    if (!R && !b.hide) g.append(label(320, y + 92, say('These supports need more than the balance of forces.', ''), { size: 14, color: 'dim' }));
  });
  // Labels that would touch go one line higher.
  const taken = [], free = (x, text, from) => { const w = width(text) / 2 + 4; let at = from; while (taken.some(t => Math.abs(t.x - x) < t.w + w && Math.abs(t.y - at) < 18)) at -= 18; taken.push({ x, w, y: at }); return at; };
  const crowd = l => b.loads.some(o => o !== l && o.to === undefined && X(o.x) > X(l.x) && X(o.x) - X(l.x) < 46);
  const upright = (g, x, top, up, c) => (up ? arrow(g, x, y - 3, x, top, c) : arrow(g, x, top, x, y - 3, c));
  b.loads.forEach(l => inPart(s, g => {
    if (l.to === undefined) { const t = `${pretty(Math.abs(l.size))} ${b.unit}`; upright(g, X(l.x), 62, l.size < 0, 'pink'); g.append(label(X(l.x), free(X(l.x), t, 48), t, { color: 'pink' }), label(X(l.x) + (crowd(l) ? -8 : 8), y - 16, `${pretty(l.x)} m`, { anchor: crowd(l) ? 'end' : 'start', size: 13, color: 'dim' })); }
    else {
      const a = X(l.x), z = X(l.to), n = Math.max(2, Math.round((z - a) / 34)), t = `${pretty(Math.abs(l.size))} ${b.unit}/m${l.x > 0 || l.to < b.length ? `, ${pretty(l.x)}–${pretty(l.to)} m` : ''}`;
      g.append(stroke('path', { d: `M${a} 106H${z}` }, 'yellow')); for (let k = 0; k <= n; k++) upright(g, a + (z - a) * k / n, 106, l.size < 0, 'yellow');
      g.append(label((a + z) / 2, free((a + z) / 2, t, 92), t, { color: 'yellow' }));
    }
  }));
  return s;
}

function photo(b) {
  if (!b.img && !b.strokes?.length) { // nothing to show: at least the name, and why it matters
    const f = el('figure', 'found'); f.append(rich(b.search, el('p', 'key')));
    if (b.caption) f.append(rich(b.caption, el('figcaption')));
    return f;
  }
  if (!b.img) return icons({ items: [{ icon: b.search, n: 1, label: b.caption || b.search, strokes: b.strokes ?? [] }] });
  const f = el('figure', 'found'), i = el('img', 'ink');
  i.src = b.img; i.alt = b.caption || b.search; i.width = b.w; i.height = b.h;
  const c = el('small', 'credit ink', b.credit);
  f.append(i);
  if (b.caption) f.append(rich(b.caption, el('figcaption')));
  if (b.page) { const a = el('a', 'credit ink', b.credit); a.href = b.page; a.target = '_blank'; a.rel = 'noopener noreferrer'; f.append(a); } else f.append(c);
  return f;
}

// Everyday things in chalk, side by side, as many of each as needed, with arrows if one leads to the next.
function icons(b) {
  const k = b.items.length, cell = Math.min(phone?.matches && k < 4 ? 156 : 230, 700 / k), W = Math.max(420, cell * k), s = canvas(W, 200, b.items.map(i => i.label || i.icon).join(', ')), left = (W - cell * k) / 2;
  b.items.forEach((item, i) => inPart(s, g => {
    const cx = left + cell * (i + 0.5), color = COLORS[i % 4], room = Math.min(120, cell - (b.arrows ? 56 : 24)), cols = Math.ceil(Math.sqrt(item.n)), size = room / cols, rows = Math.ceil(item.n / cols), top = 74 - rows * size / 2;
    if (b.arrows && i) arrow(g, cx - cell / 2 - 18, 74, cx - cell / 2 + 18, 74);
    for (let j = 0; j < item.n; j++) {
      const x = cx - cols * size / 2 + (j % cols) * size, y = top + Math.floor(j / cols) * size, z = size * 0.94 / 24, h = svg('g', { transform: `translate(${x} ${y}) scale(${z})` });
      if (item.strokes.length) item.strokes.forEach(d => { const q = stroke('path', { d }, color); q.style.strokeWidth = 2.6 / z; h.append(q); });
      else continue; // no picture of it: the name alone, never an empty circle
      g.append(h);
    }
    g.append(...multiline(cx, item.strokes.length && item.n ? 164 : 74, wrap(item.label || item.icon, Math.max(10, Math.floor(cell / 10))), { color, size: 17 }, 19));
  }));
  return s;
}

// Numbers as things you can see.
const brick = (x, y, w, h, color) => svg('rect', { x, y, width: w, height: h, class: `ink f-${color}`, 'fill-opacity': 0.85 });

// 3/10 is a bar cut into ten pieces with three coloured in, and a round one next to it when it stands alone.
function fraction(b) {
  const items = b.items, one = items.length === 1, row = one ? 190 : 92, s = canvas(640, items.length * row, items.map(f => `${f.n} of ${f.d} equal parts`).join(', '));
  items.forEach((f, i) => {
    const color = COLORS[i % 4], wholes = Math.max(1, Math.ceil(f.n / f.d)), x0 = one ? 210 : 110, W = !one && items.some(q => q.label) ? 330 : 410, gap = 10, w = (W - gap * (wholes - 1)) / wholes, y = i * row + (one ? 66 : 18), h = 56, c = w / f.d;
    const round = one && wholes === 1, cx = 100, cy = 94, r = 74, at = k => { const a = -Math.PI / 2 + k / f.d * 2 * Math.PI; return `${(cx + r * Math.cos(a)).toFixed(1)} ${(cy + r * Math.sin(a)).toFixed(1)}`; };
    inPart(s, g => {
      for (let q = 0; q < wholes; q++) { const x = x0 + q * (w + gap); g.append(stroke('path', { d: `M${x} ${y}h${w}v${h}h${-w}Z` })); if (c >= 5) for (let k = 1; k < f.d; k++) g.append(stroke('path', { d: `M${x + k * c} ${y}v${h}` })); }
      if (round) { g.append(stroke('circle', { cx, cy, r })); if (f.d > 1 && f.d <= 40) for (let k = 0; k < f.d; k++) g.append(stroke('path', { d: `M${cx} ${cy}L${at(k)}` })); }
    });
    inPart(s, g => {
      if (c < 5) for (let q = 0; q < wholes; q++) { const n = Math.min(f.d, f.n - q * f.d); if (n > 0) g.append(brick(x0 + q * (w + gap), y + 2, n * c, h - 4, color)); }
      else for (let k = 0; k < f.n; k++) { const q = Math.floor(k / f.d); g.append(brick(x0 + q * (w + gap) + (k % f.d) * c + 2, y + 2, Math.max(1, c - 4), h - 4, color)); }
      if (round) g.append(f.n === f.d ? svg('circle', { cx, cy, r: r - 2, class: `ink f-${color}`, 'fill-opacity': 0.85 }) : svg('path', { d: `M${cx} ${cy}L${at(0)}A${r} ${r} 0 ${f.n / f.d > 0.5 ? 1 : 0} 1 ${at(f.n)}Z`, class: `ink f-${color}`, 'fill-opacity': 0.85 }));
      const text = f.label || say(`${f.n} out of ${f.d} equal parts`, `${f.n}/${f.d}`);
      if (one) g.append(label(x0 + W / 2, y + h + 26, text, { color, size: 18 }));
      else g.append(label(98, y + h / 2, `${f.n}/${f.d}`, { anchor: 'end', color, size: 22 }), ...multiline(456, y + h / 2, wrap(f.label, 20), { anchor: 'start', color, size: 15 }));
    });
  });
  return s;
}

function numberline(b) {
  const s = canvas(640, 224, `Number line from ${b.from} to ${b.to}`), X = v => 40 + (v - b.from) / (b.to - b.from) * 560, y = 130, span = b.to - b.from, step = span <= 1 && span > 0.5 ? 0.1 : span >= 3 && span <= 20 && Number.isInteger(b.from) ? 1 : niceStep(span);
  inPart(s, g => {
    arrow(g, 20, y, 625, y);
    const marks = ticks(b.from, b.to, step), every = Math.ceil((Math.max(...marks.map(v => width(tick(v), 14))) + 8) / Math.max(1, X(b.from + step) - X(b.from))) || 1;
    marks.forEach((v, i) => { g.append(stroke('path', { d: `M${X(v)} ${y - 7}v14` })); if (i % every === 0) g.append(label(X(v), y + 24, tick(v), { size: 14, color: 'dim' })); });
  });
  b.jumps.forEach((j, i) => inPart(s, g => {
    const p = X(j.from), q = X(j.to), top = y - Math.min(90, 26 + Math.abs(q - p) * 0.35), c = COLORS[(i + 1) % 4], d = Math.sign(q - p) || 1;
    g.append(stroke('path', { d: `M${p} ${y - 8}Q${(p + q) / 2} ${2 * top - y + 8} ${q} ${y - 8}` }, c), stroke('path', { d: `M${q - 10 * d} ${y - 14}L${q} ${y - 8}L${q - 2 * d} ${y - 20}` }, c), label((p + q) / 2, top - 12, j.label || `${j.to >= j.from ? '+' : '−'}${pretty(Math.abs(j.to - j.from))}`, { color: c }));
  }));
  const line = new Map(), ends = [-Infinity, -Infinity, -Infinity];
  for (const p of [...b.points].filter(p => p.label).sort((p, q) => p.x - q.x)) { const w = width(p.label) / 2, free = ends.findIndex(e => X(p.x) - w > e + 6), k = free < 0 ? 2 : free; line.set(p, k * 18); ends[k] = X(p.x) + w; } // close neighbours: one label lower
  b.points.forEach(p => inPart(s, g => { g.append(svg('circle', { cx: X(p.x), cy: y, r: 8, class: 'ink dot' })); if (p.label) g.append(label(X(p.x), y + 46 + line.get(p), p.label, { color: 'pink' })); }));
  return s;
}

// a + b, a - b, a × b and a ÷ b with dots.
function count({ a, op, b, what, hide }) {
  const kind = { '+': 'plus', '-': 'minus', '*': 'times', '/': 'shared by' }[op], dot = (g, x, y, c, r = 11) => g.append(svg('circle', { cx: x, cy: y, r, class: `ink f-${c}`, 'fill-opacity': 0.9 }));
  if (op === '/' && hide) { // the sharing itself is the question: the things, and the empty boxes
    const rows = Math.ceil(a / 15), s = canvas(620, rows * 30 + 110, `${a} ${kind} ${b}`), w = Math.min(90, 560 / b - 8);
    inPart(s, g => { for (let i = 0; i < a; i++) dot(g, 100 + (i % 15) * 30, 18 + Math.floor(i / 15) * 30, 'yellow'); });
    inPart(s, g => { for (let k = 0; k < b; k++) g.append(stroke('path', { d: `M${310 + (k - b / 2) * (w + 8)} ${rows * 30 + 20}h${w}v44h${-w}Z` }, 'blue')); });
    s.append(label(310, rows * 30 + 88, `${a}${what ? ` ${what}` : ''} ÷ ${b} = ?`, { size: 17 }));
    return s;
  }
  if (op === '*' || op === '/') {
    // Groups in a row: b groups of a / b, or a rows of b.
    const groups = op === '/' ? b : a, each = op === '/' ? Math.floor(a / b) : b, over = op === '/' ? a % b : 0, across = Math.min(groups, 5), cols = Math.ceil(Math.sqrt(each)), size = Math.max(74, cols * 27 + 18), tall = Math.max(1, Math.ceil(each / cols)) * 27 + 18, lines = Math.ceil(groups / across);
    const W = Math.max(420, across * (size + 16) + 16), s = canvas(W, lines * (tall + 34) + (over ? 76 : 40), `${a} ${kind} ${b}`), left = (W - across * (size + 16) + 16) / 2;
    for (let k = 0; k < groups; k++) inPart(s, g => {
      const x = left + (k % across) * (size + 16), y = 8 + Math.floor(k / across) * (tall + 34);
      g.append(stroke('path', { d: `M${x} ${y}h${size}v${tall}h${-size}Z` }));
      for (let i = 0; i < each; i++) dot(g, x + size / 2 + (i % cols - (cols - 1) / 2) * 27, y + 22 + Math.floor(i / cols) * 27, COLORS[k % 4]);
      g.append(label(x + size / 2, y + tall + 14, pretty(each), { size: 15, color: COLORS[k % 4] === 'chalk' ? 'dim' : COLORS[k % 4] }));
    });
    if (over) { inPart(s, g => { for (let i = 0; i < over; i++) dot(g, W / 2 + (i - (over - 1) / 2) * 27, lines * (tall + 34) + 18, 'chalk'); }); s.append(label(W / 2, lines * (tall + 34) + 54, say(`${a}${what ? ` ${what}` : ''} in ${b} equal groups: ${each} in each, ${over} left over`, `${a} = ${b} × ${each} + ${over}`), { size: 17 })); return s; }
    s.append(label(W / 2, lines * (tall + 34) + 26, op === '/' ? say(`${a}${what ? ` ${what}` : ''} in ${b} equal groups: ${pretty(each)} in each`, `${a} ÷ ${b} = ${pretty(each)}`) : say(`${a} groups of ${b}${what ? ` ${what}` : ''}: ${hide ? '?' : a * b} in all`, `${a} × ${b} = ${hide ? '?' : a * b}`), { size: 17 }));
    return s;
  }
  const all = op === '+' ? a + b : a, s = canvas(620, Math.ceil(all / 10) * 34 + 50, `${a} ${kind} ${b}`), left = 310 - (Math.min(10, all) - 1) * 17;
  const spot = i => [left + (i % 10) * 34, 22 + Math.floor(i / 10) * 34], first = op === '+' ? a : a - b;
  inPart(s, g => { for (let i = 0; i < (op === '+' ? a : all); i++) dot(g, ...spot(i), 'yellow'); });
  inPart(s, g => { for (let i = first; i < all; i++) { const [x, y] = spot(i); if (op === '+') dot(g, x, y, 'blue'); else g.append(stroke('path', { d: `M${x - 13} ${y - 13}L${x + 13} ${y + 13}M${x + 13} ${y - 13}L${x - 13} ${y + 13}` }, 'pink')); } });
  s.append(label(310, Math.ceil(all / 10) * 34 + 28, op === '+' ? say(`${a} and ${b} more make ${hide ? '?' : a + b}`, `${a} + ${b} = ${hide ? '?' : a + b}`) : say(`${a} take away ${b} leaves ${hide ? '?' : a - b}`, `${a} − ${b} = ${hide ? '?' : a - b}`), { size: 17 }));
  return s;
}

// An equation as a pair of scales: what is done to one side is done to the other.
function balance(b) {
  const sum = side => side.join(' + ').replace(/\+ [-−]/g, '− ');
  const s = canvas(640, 250, `Scales: ${b.left.join(' + ')} on the left, ${b.right.join(' + ')} on the right`);
  // The stand comes with the left side: a pair of scales with nothing on it says nothing.
  const stand = [stroke('path', { d: 'M320 100L292 232L348 232ZM110 100L530 100' }), svg('circle', { cx: 320, cy: 100, r: 7, class: 'ink dot' })];
  [[b.left, 150], [b.right, 490]].forEach(([side, cx], i) => inPart(s, g => {
    if (!i) g.append(...stand);
    g.append(stroke('path', { d: `M${cx - 120} 100L${cx + 120} 100` }, 'blue'));
    const per = side.length > 4 ? Math.ceil(side.length / 2) : side.length, w = Math.min(58, 230 / per - 4);
    side.forEach((t, i) => { const line = Math.floor(i / per), n = Math.min(per, side.length - line * per), x = cx + (i % per - (n - 1) / 2) * (w + 4) - w / 2, y = 60 - line * 44, letter = /[a-z]/i.test(t); g.append(brick(x, y, w, 38, letter ? 'yellow' : 'green'), svg('text', { x: x + w / 2, y: y + 20, 'text-anchor': 'middle', 'dominant-baseline': 'middle', 'font-size': Math.min(19, (w - 6) / Math.max(1, width(t, 1))), class: 'ink on-block' }, t)); });
  }));
  s.append(label(150, 128, sum(b.left), { color: 'blue' }), label(490, 128, sum(b.right), { color: 'blue' }));
  return s;
}

// A small sum is shown with things to count, or with a cut-up bar.
function sumPicture(expr) {
  const m = /^\s*\(?\s*(\d+)\s*([-+*/×÷])\s*(\d+)\s*\)?\s*$/.exec(expr);
  if (!m) return null;
  const a = Number(m[1]), b = Number(m[3]), op = { '×': '*', '÷': '/' }[m[2]] ?? m[2];
  if (!a || !b) return null;
  if (op === '/') return a % b === 0 && b > 1 && b <= 10 && a <= 60 ? count({ a, op, b }) : b <= 20 && a <= b * 3 && a % b ? fraction({ items: [{ n: a, d: b, label: '' }] }) : null;
  if (op === '*') return a > 1 && b > 1 && a <= 10 && a * b <= 60 ? count({ a, op, b }) : null;
  return a + b <= 40 && (op === '+' || a >= b) ? count({ a, op, b }) : null;
}

function calc(b) {
  const p = el('p', 'calc');
  let out;
  const seen = b.hide ? null : sumPicture(b.expr);
  // An angle is wanted in degrees when the unit says so.
  const degrees = /°|deg/i.test(b.unit), two = sides(b.expr);
  let sign = '=';
  try {
    const v = two ? NaN : evaluate(b.expr, { degrees });
    if (two) out = `${pretty(two[0])} ${Math.abs(two[0] - two[1]) < 1e-9 * Math.max(1, Math.abs(two[0])) ? '=' : '≠'} ${pretty(two[1])}`;
    else if (Number.isFinite(v)) { out = amountOf(v, b.unit); const shown = /^[$€£¥₹]/.test(b.unit) ? Number(v.toFixed(2)) : Number(v.toPrecision(6)); if (Math.abs(shown - v) > 1e-9 * Math.max(1e-9, Math.abs(v))) sign = '≈'; }
    else out = pretty(v);
  } catch { out = null; }
  if (b.label) p.append(rich(`${b.label}:`), ' ');
  p.append(el('span', 'ink', powers(nice(b.expr))));
  if (b.hide) p.append(el('span', 'ink result', ' = ?')); // homework: the student works it out
  else if (out) p.append(el('span', 'ink', two ? ' → ' : ` ${sign} `), el('span', 'ink result', out));
  if (seen) { const box = el('div'); box.append(seen, p); return box; }
  return p;
}

function timeline(b) {
  const ol = el('ol', 'timeline');
  b.events.forEach(e => { const li = el('li'); li.append(el('b', 'ink', e.when), rich(e.text)); ol.append(li); });
  return ol;
}

const scripts = new Map();
const script = src => {
  if (!scripts.has(src)) scripts.set(src, new Promise((ok, no) => { const s = Object.assign(document.createElement('script'), { src, async: false, onload: ok, onerror: () => { scripts.delete(src); no(new Error('Could not load ' + src)); } }); document.head.append(s); }));
  return scripts.get(src);
};

// Plain formulas that models write where a structure is wanted.
const FORMULAS = { H2O: '[H]O[H]', O: '[H]O[H]', N: '[H]N([H])[H]', C: '[H]C([H])([H])[H]', C2H5OH: 'CCO', CH3OH: 'CO', CH3COOH: 'CC(=O)O', C6H12O6: 'OCC1OC(O)C(O)C(O)C1O', NaCl: '[Na+].[Cl-]', NaOH: '[Na+].[OH-]', CO2: 'O=C=O', O2: 'O=O', N2: 'N#N', H2: '[H][H]', NH3: '[H]N([H])[H]', CH4: '[H]C([H])([H])[H]', HCl: 'Cl', H2O2: 'OO', CO: '[C-]#[O+]', C2H6: 'CC', C2H4: 'C=C', C2H2: 'C#C', SO2: 'O=S=O', SO3: 'O=S(=O)=O', H2SO4: 'OS(=O)(=O)O', HNO3: 'O[N+](=O)[O-]', O3: 'O=[O+][O-]', C6H6: 'c1ccccc1' };
async function molecule(b) {
  await script('/vendor/smiles/smiles-drawer.min.js');
  const box = el('figure', 'molecule'), s = svg('svg', { class: 'ink', role: 'img', 'aria-label': `Structure of ${b.name || b.smiles}` });
  box.append(s);
  const { SmilesDrawer } = window;
  try { await new Promise((ok, no) => SmilesDrawer.parse(FORMULAS[b.smiles] ?? b.smiles, tree => {
    try { new SmilesDrawer.SvgDrawer({ width: 340, height: 230, bondThickness: 1.4, explicitHydrogens: true, terminalCarbons: true, compactDrawing: false }).draw(tree, s, 'dark'); ok(); } catch (e) { no(e); }
  }, no)); } catch { s.remove(); return rich(b.name || b.smiles, el('p', 'key')); } // not a structure: its name at least
  if (b.name) box.append(rich(b.name, el('figcaption')));
  return box;
}

const flat = c => c.normalize('NFD').replace(/[\u0300-\u036f.’']/g, '').toLowerCase().replace(/^the\s+|\s*\(.*\)/g, '').replace(/&/g, 'and').replace(/[\s-]+/g, ' ').trim();
const ALIAS = {
  usa: 'united states of america', us: 'united states of america', america: 'united states of america', 'united states': 'united states of america', uk: 'united kingdom', britain: 'united kingdom', 'great britain': 'united kingdom',
  england: 'united kingdom', scotland: 'united kingdom', wales: 'united kingdom', 'northern ireland': 'united kingdom', 'czech republic': 'czechia', turkiye: 'turkey', bosnia: 'bosnia and herz', 'bosnia and herzegovina': 'bosnia and herz', 'north macedonia': 'macedonia', holland: 'netherlands', 'republic of ireland': 'ireland',
  'south sudan': 's sudan', 'central african republic': 'central african rep', 'democratic republic of the congo': 'dem rep congo', 'democratic republic of congo': 'dem rep congo', 'dr congo': 'dem rep congo', drc: 'dem rep congo', 'republic of the congo': 'congo', 'congo brazzaville': 'congo', 'dominican republic': 'dominican rep',
  'ivory coast': 'cote divoire', burma: 'myanmar', swaziland: 'eswatini', uae: 'united arab emirates', 'western sahara': 'w sahara', 'equatorial guinea': 'eq guinea', 'solomon islands': 'solomon is', 'east timor': 'timor leste', 'cape verde': 'cabo verde', 'vatican city': 'vatican', 'holy see': 'vatican', korea: 'south korea', 'russian federation': 'russia', "people's republic of china": 'china', 'st lucia': 'saint lucia', 'st kitts and nevis': 'st kitts and nevis', 'st vincent and the grenadines': 'st vin and gren', 'st vincent': 'st vin and gren', 'republic of congo': 'congo', 'bosnia herzegovina': 'bosnia and herz', 'republic of korea': 'south korea', dprk: 'north korea', "democratic people's republic of korea": 'north korea', 'viet nam': 'vietnam', macau: 'macao', 'falkland islands': 'falkland is', 'faroe islands': 'faeroe is', 'cook islands': 'cook is', 'french polynesia': 'fr polynesia', 'northern cyprus': 'n cyprus', phillipines: 'philippines', philipines: 'philippines', 'northern mariana islands': 'n mariana is', 'cayman islands': 'cayman is', 'syrian arab republic': 'syria', 'lao pdr': 'laos', 'brunei darussalam': 'brunei', 'state of palestine': 'palestine', 'cabo verde': 'cabo verde', 'marshall islands': 'marshall is', 'antigua and barbuda': 'antigua and barb', 'saint kitts and nevis': 'st kitts and nevis', 'saint vincent and the grenadines': 'st vin and gren', 'sao tome and principe': 'sao tome and principe',
};
// Short names on the map file, written out.
const FULL = { 'St. Vin. and Gren.': 'St Vincent and the Grenadines', 'Antigua and Barb.': 'Antigua and Barbuda', 'Marshall Is.': 'Marshall Islands', 'Falkland Is.': 'Falkland Islands', 'Faeroe Is.': 'Faroe Islands', 'Cook Is.': 'Cook Islands', 'Fr. Polynesia': 'French Polynesia', 'N. Cyprus': 'Northern Cyprus', 'Cayman Is.': 'Cayman Islands', 'N. Mariana Is.': 'Northern Mariana Islands', Macao: 'Macau', Macedonia: 'North Macedonia', 'Dem. Rep. Congo': 'DR Congo', 'S. Sudan': 'South Sudan', 'Bosnia and Herz.': 'Bosnia and Herzegovina', 'Central African Rep.': 'Central African Republic', 'Dominican Rep.': 'Dominican Republic', 'Eq. Guinea': 'Equatorial Guinea', 'W. Sahara': 'Western Sahara', 'Solomon Is.': 'Solomon Islands', 'United States of America': 'United States' };
const loadAtlas = size => (atlases[size] ??= fetch(`/vendor/atlas/countries-${size}.json`).then(r => r.json()).catch(e => { delete atlases[size]; throw e; }));
const atlases = {};
async function map(b) {
  await script('/vendor/d3array/d3-array.min.js');
  await Promise.all([script('/vendor/d3geo/d3-geo.min.js'), script('/vendor/topojson/topojson-client.min.js')]);
  const { d3, topojson } = window, want = b.groups.flatMap(g => g.countries).map(c => ALIAS[flat(c)] ?? flat(c)), features = a => topojson.feature(a, a.objects.countries).features;
  let atlas = await loadAtlas('110m'), all = features(atlas);
  if (want.some(k => !all.some(x => flat(x.properties.name) === k))) { atlas = await loadAtlas('50m'); all = features(atlas); } // small states are only on the finer map
  const missing = [], picked = b.groups.map(g => ({ ...g, shapes: g.countries.map(c => {
    const k = flat(c), f = all.find(x => flat(x.properties.name) === (ALIAS[k] ?? k));
    if (!f) missing.push(c);
    return f;
  }).filter(Boolean) }));
  const chosen = picked.flatMap(g => g.shapes);
  if (!chosen.length) return el('p', 'warn', `These places are not on the map: ${missing.join(', ')}`);
  const W = phone?.matches ? 460 : 640, H = 400, s = canvas(W, H, `Map: ${b.groups.map(g => `${g.label}: ${g.countries.join(', ')}`).join('; ')}`);
  // Frame each country by its largest piece, so overseas territories do not zoom the map out.
  const main = chosen.map(f => (f.geometry.type === 'MultiPolygon'
    ? { type: 'Polygon', coordinates: f.geometry.coordinates.reduce((a, c) => (d3.geoArea({ type: 'Polygon', coordinates: c }) > d3.geoArea({ type: 'Polygon', coordinates: a }) ? c : a)) } : f.geometry));
  // One giant such as Russia should not shrink everything else: let it run off the edge.
  const areas = main.map(g => d3.geoArea(g)), median = [...areas].sort((p, q) => p - q)[Math.floor(areas.length / 2)];
  const centre = d3.geoCentroid({ type: 'GeometryCollection', geometries: main.filter((_, i) => areas[i] <= median) }), framed = main.filter((g, i) => areas.length < 3 || areas[i] < median * 12 || d3.geoDistance(d3.geoCentroid(g), centre) > 0.7); // only a neighbour may run off
  const target = { type: 'GeometryCollection', geometries: framed }, [lon] = d3.geoCentroid(target);
  const proj = d3.geoNaturalEarth1().rotate([-lon, 0]).fitExtent([[60, 40], [W - 60, H - 40]], target);
  if (proj.scale() > 1400) { const c = proj.invert([W / 2, H / 2]); proj.scale(1400).translate([0, 0]); const [x, y] = proj(c); proj.translate([W / 2 - x, H / 2 - y]); }
  const draw = d3.geoPath(proj.clipExtent([[0, 0], [W, H]]));
  s.append(svg('path', { d: draw(topojson.mesh(atlas, atlas.objects.countries)) ?? '', class: 'borders' }));
  const box = el('div'), key = el('div', 'legend');
  picked.forEach((g, i) => {
    g.shapes.forEach(f => s.append(svg('path', { d: draw(f) ?? '', class: `ink land l-${COLORS[i]}` })));
    key.append(el('span', `ink t-${COLORS[i]}`, g.label || g.countries.join(', ')));
  });
  const seen = new Set(), placed = [];
  chosen.forEach((f, i) => { if (seen.has(f)) return; seen.add(f); 
    const [px, py] = proj(d3.geoCentroid(main[i])), [[l, t], [r, d]] = draw.bounds(f), name = FULL[f.properties.name] ?? f.properties.name, half = width(name, 14) / 2;
    if (!Number.isFinite(l) || (px < -30 || px > W + 30 || py < -20 || py > H + 20)) return; // it lies outside the frame
    const small = r - l < 9 && d - t < 9, home = small ? [(l + r) / 2, (t + d) / 2 + 15] : [px, py];
    if (small) s.append(svg('circle', { cx: (l + r) / 2, cy: (t + d) / 2, r: 5, class: 'ink dot' }));
    const inside = ([x, y]) => [Math.min(W - half - 4, Math.max(half + 4, x)), Math.min(H - 10, Math.max(10, y))], free = ([x, y]) => !placed.some(p => Math.abs(p[0] - x) < p[2] + half + 4 && Math.abs(p[1] - y) < 15);
    // The nearest free place. A name that ends up away from its country gets a line to it.
    const spots = [[0, 0]]; for (const q of [16, 32, 50, 70, 92]) for (let k = 0; k < 12; k++) spots.push([Math.cos(k * Math.PI / 6 + Math.PI / 2) * q * 1.4, Math.sin(k * Math.PI / 6 + Math.PI / 2) * q]);
    const at = spots.map(([x, y]) => inside([home[0] + x, home[1] + y])).find(free);
    if (!at) return; // no room: the colour and the key still show it
    placed.push([...at, half]);
    if (Math.hypot(at[0] - home[0], at[1] - home[1]) > 24) s.append(stroke('path', { d: `M${at[0]} ${at[1] + (at[1] < home[1] ? 8 : -8)}L${px} ${py}` }, 'dim'));
    s.append(label(...at, name, { size: 14 }));
  });
  key.append(el('span', 'ink note', `${say('Present-day borders', '')}${missing.length ? `${say('. Not found:', '?')} ${missing.join(', ')}` : ''}`));
  box.append(s, key);
  return box;
}

const draw = {
  title: b => rich(b.text, el('h2')),
  text: b => rich(b.text, el('p')),
  key: b => rich(b.text, el('p', 'key')),
  math: b => { const d = el('div', 'maths'); b.lines.forEach(l => d.append(math(l, true))); return d; },
  list: b => { const u = el('ul'); b.items.forEach(i => u.append(rich(i, el('li')))); return u; },
  drawing, atom, wave, projectile, incline, triangle, table, graph, diagram, sketch, calc, chart, molecule, punnett, timeline, map, photo, icons, fraction, numberline, count, balance, code, circuit, clock, beam,
};

export async function render(board) {
  const block = el('section', `block b-${board.type}`);
  try {
    if (board.seen) block.append(fraction({ items: board.seen })); // fractions in a note are shown, not only written
    block.append(await draw[board.type](board));
    block.querySelectorAll('svg.drawing').forEach(tuck);
    if (board.note) block.append(rich(board.note, el('p', 'under')));
  }
  catch (e) { console.error(e); block.append(el('p', 'warn', 'This drawing could not be made.')); }
  return block;
}

// The pieces that can be timed one by one: marked groups, or the natural pieces of simpler blocks.
const PIECES = { math: '.math', list: 'li', table: 'tr', timeline: 'li', punnett: 'td', calc: '.ink', chart: '.bar', graph: '.stroke[class*="c-"]:not(.c-chalk), .dot', map: '.land' };
export function parts(block, type) {
  const marked = [...block.querySelectorAll('[data-part]')];
  if (marked.length) return marked.sort((p, q) => Number(p.dataset.part) - Number(q.dataset.part));
  if (type === 'diagram') return [...block.querySelectorAll('rect.stroke')];
  if (type === 'sketch') return [...block.querySelectorAll('.stroke')];
  const found = PIECES[type] ? [...block.querySelectorAll(PIECES[type])] : [];
  return found.length ? found : [block];
}

// Gives every stroke and word a start and a length, following the plan (one entry per part).
export function animate(block, type, plan, total) {
  const pieces = parts(block, type), home = new Map(pieces.map((p, i) => [p.dataset?.part, i])), order = [...block.querySelectorAll('.stroke, .ink')].filter(e => !e.closest('.done'));
  const buckets = pieces.map(() => []);
  let now = -1; // ink outside every piece travels with the piece before it
  for (const e of order) {
    const lead = e.closest('[data-with]'), k = lead ? home.get(lead.dataset.with) ?? -1 : pieces.findIndex(p => p === e || p.contains(e));
    if (lead) { buckets[Math.max(0, k)]?.push(e); continue; }
    if (k >= 0) now = k;
    buckets[Math.max(0, now)]?.push(e);
  }
  const length = e => { try { return e.getTotalLength(); } catch { return 200; } }; // shapes that are not on the page have no length
  const cost = e => (e.matches('.stroke') ? Math.min(10, 1 + length(e) / 120) : e.matches('.math') ? 4 : 1);
  buckets.forEach((list, i) => {
    const { at, for: span } = plan[i] ?? { at: 0, for: total }, sum = list.reduce((t, e) => t + cost(e), 0) || 1;
    let t = at;
    for (const e of list) {
      const d = span * cost(e) / sum;
      e.style.setProperty('--at', `${t.toFixed(3)}s`); e.style.setProperty('--for', `${Math.max(0.12, d).toFixed(3)}s`);
      e.dataset.at = t; e.dataset.for = Math.max(0.12, d);
      t += d;
    }
  });
  block.classList.add('writing');
  if (block.closest('#board')) setGoing(block);
}

// ---- Movement. It is worked out in motion.js from a time in seconds; here it is put on the picture.
const MOVING = new WeakMap(); // picture -> its movements
export const movement = block => { const s = block?.querySelector('svg.drawing'); return MOVING.get(s) ?? null; };
const attr = (e, k, v) => { if (e.getAttribute(k) !== v) e.setAttribute(k, v); };
const pointTo = (lead, x, y, a = 1) => { if (lead.firstChild.matches('.name')) { attr(lead, 'transform', `translate(${(x - lead.dataset.tx).toFixed(2)} ${(y - lead.dataset.ty).toFixed(2)})`); lead.style.opacity = a < 1 ? a.toFixed(3) : ''; return; } const [line, dot] = lead.firstChild.children; lead.firstChild.style.opacity = a < 1 ? a.toFixed(3) : ''; attr(line, 'd', line.getAttribute('d').replace(/L.*/, `L${x.toFixed(1)} ${y.toFixed(1)}`)); attr(dot, 'cx', x.toFixed(1)); attr(dot, 'cy', y.toFixed(1)); };
function pose(block, moves, clock) {
  const seen = new Map(), at = i => { if (!seen.has(i)) seen.set(i, moves.pose(i, clock)); return seen.get(i); };
  for (const g of block.querySelectorAll('[data-move]')) {
    const i = Number(g.dataset.move), { m, a } = at(i);
    attr(g, 'transform', `matrix(${m.map(v => +v.toFixed(4)).join(' ')})`);
    g.style.opacity = a < 1 ? a.toFixed(3) : '';
    if (moves.list[i].do === 'flow') for (const e of g.children) e.style.strokeDashoffset = moves.run(i, clock, Number(e.dataset.gap)).toFixed(2);
  }
  for (const l of block.querySelectorAll('[data-goes]')) { const { m, a } = at(Number(l.dataset.goes)); pointTo(l, ...apply(m, [Number(l.dataset.tx), Number(l.dataset.ty)]), a); }
}
// The picture as it was drawn, for prints and still images. Works on a copy too.
export function rest(block) {
  for (const g of block.querySelectorAll('[data-move]')) { g.removeAttribute('transform'); g.style.opacity = ''; for (const e of g.querySelectorAll('.flow')) e.style.strokeDashoffset = ''; }
  for (const l of block.querySelectorAll('[data-goes]')) pointTo(l, Number(l.dataset.tx), Number(l.dataset.ty));
}
// The picture after so many seconds of movement, to look at one moment of it.
export const poseAt = (block, t) => { const moves = movement(block); if (moves) pose(block, moves, () => t); };
// When everything of a set that moves together has been drawn, in seconds of the voice. Lines that only trace a picture again do not count.
export function drawnAt(block, moves) {
  const ends = new Map(moves.list.filter(Boolean).map(o => [o.set, { at: 0, by: null }]));
  for (const g of block.querySelectorAll('[data-move]')) {
    if (g.closest('.again')) continue;
    for (const e of g.children) if (e.dataset.at) for (const o of moves.chain(Number(g.dataset.move))) { const end = Number(e.dataset.at) + Number(e.dataset.for), s = ends.get(o.set); if (end > s.at) Object.assign(s, { at: end, by: e }); }
  }
  return ends;
}

// One picture moves at a time, the newest, and only while it is in sight and the lesson is not paused. In a lesson that is opened again,
// it is the newest one in sight. Nothing runs in between: what stops the movement also says when it may go on.
const quiet = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
const HISTORY = new WeakMap(); // picture -> how long it has been moving, and since when each set does. The next step on the same picture goes on from there.
const MOST = 180; // seconds: a board left open does not keep the computer busy
let going = null; // the one that moves: { block, moves, state, waits, seen, spent, slow }
let known = []; // the pictures that may move, from old to new
let timer = 0, before = 0, printing = false;
const clockOf = state => set => (state.since.has(set) ? ease(state.clock - state.since.get(set)) : 0);
const sight = globalThis.IntersectionObserver && new IntersectionObserver(list => {
  for (const e of list) { const k = known.find(k => k.block === e.target), seen = e.intersectionRatio > 0.3 || e.intersectionRect.height > 250; if (k && k.seen !== seen) { k.seen = seen; k.spent = 0; } }
  if (known.some(k => !k.block.isConnected)) watch(known.filter(k => k.block.isConnected));
  going = known.findLast(k => k.seen) ?? null;
  wake();
}, { threshold: [0, 0.15, 0.3, 0.31, 0.5, 1] });
const pausing = globalThis.MutationObserver && new MutationObserver(() => wake());
function watch(list) {
  for (const k of known) if (!list.includes(k)) sight?.unobserve(k.block);
  for (const k of list) if (!known.includes(k)) sight?.observe(k.block);
  known = list; pausing?.disconnect();
  const board = list[0]?.block.closest('#board');
  if (board) pausing?.observe(board, { attributeFilter: ['class'] });
  if (!list.includes(going)) going = null;
}
const entry = (block, waits) => ({ block, moves: movement(block), state: HISTORY.get(block) ?? HISTORY.set(block, { clock: 0, since: new Map() }).get(block), waits, seen: false, spent: 0, slow: 0 });
function setGoing(block) {
  const moves = movement(block);
  if (!moves && !block.querySelector('svg, img')) return; // a line of writing below the picture does not stop it
  if (!moves) return watch([]);
  const k = entry(block, drawnAt(block, moves));
  for (const s of k.state.since.keys()) k.waits.delete(s);
  if (k.state.clock && !quiet?.matches) pose(block, moves, clockOf(k.state)); // no jump when a picture is continued
  watch([k]);
}
// The pictures of a lesson that is opened again are drawn already.
export function wakeUp(board) {
  watch([...board.querySelectorAll('.block')].filter(movement).map(block => { const k = entry(block, new Map()); for (const o of k.moves.list) if (o && !k.state.since.has(o.set)) k.state.since.set(o.set, k.state.clock); return k; }));
}
const may = () => !!going?.seen && going.spent < MOST && !document.hidden && !printing && !quiet?.matches && going.block.isConnected && !going.block.closest('.paused');
function wake() { if (!timer && may()) { before = performance.now(); timer = setTimeout(step); } }
function step() {
  timer = 0;
  if (quiet?.matches) known.forEach(k => rest(k.block)); // Chrome may leave out the change event when the value has just been read
  if (!may()) return;
  const { block, moves, state, waits } = going, t = performance.now(), d = Math.min(0.1, (t - before) / 1000);
  going.spent += Math.min(1, (t - before) / 1000); before = t;
  for (const [set, { at, by }] of waits) { // has the chalk finished it?
    const a = by?.getAnimations()[0];
    if (!a || Number(a.currentTime) / 1000 >= at - 0.01) { state.since.set(set, state.clock); waits.delete(set); }
  }
  // Once the step is over and everything is drawn, the lines need no animation any more. Plain lines cost far less to repaint.
  if (!waits.size && block.classList.contains('writing') && block.querySelector('.stroke[data-at]')?.getAnimations()[0]?.playState === 'finished') block.classList.remove('writing');
  if (!state.since.size) { timer = setTimeout(step, 200); return; } // nothing to move yet
  state.clock += d; pose(block, moves, clockOf(state));
  // About 20 pictures a second are enough for slow movement, and a picture that takes long to paint gets fewer.
  const mine = going;
  timer = setTimeout(() => { const asked = performance.now(); timer = 1; requestAnimationFrame(() => { mine.slow = mine.slow * 0.8 + (performance.now() - asked) * 0.2; step(); }); }, Math.min(400, Math.max(34, mine.slow * 2)));
}
globalThis.document?.addEventListener('visibilitychange', wake);
quiet?.addEventListener('change', () => { if (quiet.matches) known.forEach(k => rest(k.block)); else wake(); });
globalThis.addEventListener?.('beforeprint', () => { printing = true; document.querySelectorAll('#board .block').forEach(rest); });
globalThis.addEventListener?.('afterprint', () => { printing = false; for (const k of known) if (k.state.clock && !quiet?.matches) pose(k.block, k.moves, clockOf(k.state)); wake(); });

// The same for a detailed picture: it stays as it is, and the big lines of the new parts are traced over it.
function traceOver(board, before) {
  const now = board.parts.filter(p => p.name);
  // Parts that are only filled shapes are traced along their edge.
  const line = k => k.color || k.solid || k.wash, bright = c => (['grey', 'brown', 'dark'].includes(c) ? 'yellow' : c);
  // Running dots are not traced, unless the part has nothing else: then the chalk goes along their way.
  const runs = k => board.moves?.[k.m]?.do === 'flow', own = p => [p.strokes.filter(k => k.color && !runs(k)), p.strokes.filter(k => !runs(k)), p.strokes].find(x => x.length) ?? [];
  return { ...board, still: board.parts.map(p => ({ ...p, name: before.get(p.was) ?? (p.name || p.was || ''), label: !p.name && before.has(p.was) ? p.label : null, spot: p.label, called: p.name || p.was })).sort((p, q) => p.z - q.z),
    parts: now.map(p => ({ ...p, strokes: own(p).toSorted((a, b) => b.d.length - a.d.length).slice(0, 7).map(k => ({ d: k.d, color: bright(line(k)), fill: false, ...(k.m !== undefined && !runs(k) && { m: k.m }) })) })) };
}

// The next picture in a row of steps: the same picture is continued instead of drawn again.
export async function follow(data, last) {
  const key = data.ready ?? data.key, same = !!key && last?.dataset.ready === key, before = new Map(same ? JSON.parse(last.dataset.names) : []); // the parts named so far, and what they are called on the board
  const block = await render(same ? (data.ready ? carryOn : traceOver)(data, before) : data);
  if (key) { block.dataset.ready = key; block.dataset.names = JSON.stringify([...before, ...data.parts.filter(p => p.name).map(p => [p.was ?? p.name, p.name])]); }
  if (same && HISTORY.has(last)) HISTORY.set(block, HISTORY.get(last));
  return { block, old: same ? last : null };
}

// The chalk: follows whatever is being written at this moment.
export function chalkAt(block, t) {
  let best = null;
  for (const e of block.querySelectorAll('[data-at]')) { const a = Number(e.dataset.at), d = Number(e.dataset.for); if (t >= a && t <= a + d && !e.matches('.wash')) best = [e, (t - a) / d]; }
  if (!best) return null;
  const [e, p] = best;
  if (e.matches('.stroke') && e.isConnected && e.getTotalLength) try {
    const q = e.getPointAtLength(e.getTotalLength() * p), m = e.getScreenCTM();
    return m && { x: q.x * m.a + q.y * m.c + m.e, y: q.x * m.b + q.y * m.d + m.f };
  } catch { return null; } // a path that cannot be measured
  const r = e.getBoundingClientRect();
  return r.width ? { x: r.left + r.width * p, y: r.bottom - r.height * 0.2 } : null;
}

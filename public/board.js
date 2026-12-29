// Draws one lesson step on the chalkboard. Every drawing is computed here from data, never from model-written markup.
import katex from '/vendor/katex/katex.mjs';
import { carryOn } from './art.js';
import { compile, evaluate, pretty, ticks } from './expr.js';

const NS = 'http://www.w3.org/2000/svg';
const COLORS = ['yellow', 'blue', 'pink', 'green'];
let uid = 0;

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const svg = (tag, attrs = {}, text) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
};
const canvas = (w, h, label) => svg('svg', { viewBox: `0 0 ${w} ${h}`, role: 'img', 'aria-label': label, class: 'drawing' });
const stroke = (tag, attrs, color = 'chalk') => svg(tag, { ...attrs, pathLength: 1, class: `stroke c-${color}` });
const powers = t => t.replace(/\^([0-9])(?![0-9])/g, (_, d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[d]);
const label = (x, y, text, { anchor = 'middle', color = 'chalk', size = 16 } = {}) =>
  svg('text', { x, y, 'text-anchor': anchor, 'dominant-baseline': 'middle', 'font-size': size, class: `ink f-${color}` }, powers(text));

function math(tex, display) {
  const s = el('span', 'ink math');
  katex.render(tex, s, { displayMode: display, throwOnError: false, trust: false, maxExpand: 200, maxSize: 20, errorColor: 'currentColor' });
  return s;
}

// Text with $inline math$, one span per word so it can be written out in time with the voice.
export function rich(text, target = el('span')) {
  // $x$ is a formula. "$5 and $10" is money.
  for (const [i, part] of text.split(/(\$(?!\s)[^$]*[^\s$]\$(?!\d))/).entries()) {
    if (i % 2) target.append(math(part.slice(1, -1), false));
    else for (const w of part.split(/(\s+)/)) {
      if (!w) continue;
      const power = /^([(]?)([\w().+-]*\w?\^[\w{}().+-]+?)([,.;:)]?)$/.exec(w); // a bare x^2 the model forgot to mark as math
      if (power && !w.includes('$')) { target.append(power[1], math(power[2], false), power[3]); continue; }
      const named = /^([(]?)([A-Za-z])(?:_\{?([A-Za-z]+|\d+)\}?|(?<=[IRVQCFEPTxyv])(\d))([,.;:)]*)$/.exec(w); // I1 or R_total: a symbol with an index, unreadable by hand
      if (named) { target.append(named[1] ? el('span', 'ink', named[1]) : '', math(`${named[2]}_{${/^[a-z]{2,}$/i.test(named[3] ?? '') ? `\\text{${named[3]}}` : named[3] ?? named[4]}}`, false), named[5] ? el('span', 'ink', named[5]) : ''); continue; }
      target.append(/^\s+$/.test(w) ? ' ' : el('span', 'ink', w.replace(/\*\*/g, '')));
    }
  }
  return target;
}

function wrap(text, max) {
  const lines = [''];
  for (const w of text.split(/\s+/)) {
    if (lines.at(-1) && (lines.at(-1) + ' ' + w).length > max) lines.push(w);
    else lines[lines.length - 1] += (lines.at(-1) ? ' ' : '') + w;
  }
  return lines;
}
// About how wide a text is, before it is on the page. The hand-written letters differ a lot.
const width = (text, size = 16) => [...text].reduce((n, c) => n + (/[ilj.,;:'|!()]/.test(c) ? 0.3 : /[ftr1 I-]/.test(c) ? 0.42 : /[mwMW@%]/.test(c) ? 0.92 : /[A-Z]/.test(c) ? 0.7 : c > '\u2e80' ? 1.05 : 0.56), 0) * size;
// Moves labels that would run over the edge back into the picture.
function tuck(s) {
  const W = s.viewBox.baseVal.width;
  for (const t of s.querySelectorAll('text')) {
    const w = width(t.textContent, Number(t.getAttribute('font-size'))), x = Number(t.getAttribute('x')), a = t.getAttribute('text-anchor'), left = a === 'end' ? x - w : a === 'middle' ? x - w / 2 : x;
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
  const W = 620, H = 380, N = 480;
  const curves = b.functions.map(f => { try { return { ...f, fn: compile(f.expr) }; } catch { return { ...f, bad: true }; } });
  const good = curves.filter(c => !c.bad);
  const ys = good.flatMap(c => Array.from({ length: N + 1 }, (_, i) => c.fn(b.xmin + (b.xmax - b.xmin) * i / N))).filter(Number.isFinite).sort((p, q) => p - q);
  const fences = b.points.map(p => p.y);
  if (ys.length) {
    // Curves such as 1/x or tan run off to infinity: frame the middle of the data instead.
    const q = t => ys[Math.floor(t * (ys.length - 1))], mid = q(0.9) - q(0.1);
    fences.push(Math.max(ys[0], q(0.1) - 2 * mid), Math.min(ys.at(-1), q(0.9) + 2 * mid));
  }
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
  s.append(label(W - pad.r, ax - 14, b.xlabel, { anchor: 'end' }), label(ay + 10, pad.t - 8, b.ylabel, { anchor: 'start' }));
  const clip = `clip${++uid}`, cp = svg('clipPath', { id: clip });
  cp.append(svg('rect', { x: pad.l, y: pad.t, width: W - pad.l - pad.r, height: H - pad.t - pad.b }));
  const g = svg('g', { 'clip-path': `url(#${clip})` });
  s.append(cp, g);
  good.forEach((c, k) => {
    let d = '', pen = false, last = 0;
    for (let i = 0; i <= N; i++) {
      const x = b.xmin + (b.xmax - b.xmin) * i / N, y = c.fn(x);
      const jump = pen && Math.abs(y - last) > (hi - lo) * 0.8 && Math.sign(y - (hi + lo) / 2) !== Math.sign(last - (hi + lo) / 2);
      if (!Number.isFinite(y) || Math.abs(y - (hi + lo) / 2) > (hi - lo) * 1e4) { pen = false; continue; }
      d += `${pen && !jump ? 'L' : 'M'}${X(x).toFixed(1)} ${Y(y).toFixed(1)}`;
      pen = true; last = y;
    }
    g.append(stroke('path', { d }, COLORS[k % 4]));
  });
  b.points.forEach(p => {
    s.append(svg('circle', { cx: X(p.x), cy: Y(p.y), r: 5, class: 'ink dot' }));
    s.append(label(X(p.x) + 9, Y(p.y) - 13, p.label || `(${pretty(p.x)}, ${pretty(p.y)})`, { anchor: X(p.x) > W - 110 ? 'end' : 'start' }));
  });
  const box = el('div');
  box.append(s);
  if (curves.length) {
    const key = el('div', 'legend');
    let k = 0;
    curves.forEach(c => key.append(el('span', c.bad ? 'ink warn' : `ink t-${COLORS[k++ % 4]}`, c.bad ? `Could not read the formula ${c.expr}` : powers(c.label || `y = ${c.expr}`))));
    box.append(key);
  }
  return box;
}

function diagram(b) {
  const nodes = b.nodes.map(n => { const lines = wrap(n.label, 16); return { ...n, lines, w: Math.max(70, Math.max(...lines.map(l => l.length)) * 9.5 + 26), h: lines.length * 18 + 22 }; });
  let W = 640, H;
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
    const rows = [];
    nodes.forEach(n => (rows[depth.get(n.id) ?? 0] ??= []).push(n));
    W = Math.max(W, ...rows.map(r => r.reduce((t, n) => t + n.w + 24, 24)));
    H = rows.length * 104;
    rows.forEach((r, y) => r.forEach((n, i) => { n.x = W * (i + 1) / (r.length + 1); n.y = 52 + y * 104; }));
  } else {
    const per = nodes.length <= 4 ? nodes.length : Math.ceil(nodes.length / Math.ceil(nodes.length / 3));
    W = Math.max(W, per * (Math.max(...nodes.map(n => n.w)) + 70));
    H = Math.ceil(nodes.length / per) * 112;
    // Rows alternate direction, so the arrow to the next row stays short.
    nodes.forEach((n, i) => { const row = Math.floor(i / per), c = i % per; n.x = W * ((row % 2 ? per - 1 - c : c) + 0.5) / per; n.y = 56 + row * 112; });
  }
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

function drawing(b) {
  const s = canvas(600, 400, `Drawing: ${b.subject}. ${b.parts.map(p => p.name).filter(Boolean).join(', ')}`);
  if (!b.parts.some(p => p.strokes.length)) { // no picture came back: the names still help
    const u = el('ul'); b.parts.forEach(p => { const li = rich(p.name, el('li')); li.dataset.part = ''; u.append(li); }); return u;
  }
  // Labels sit in the side strips, in the order of the things they point at, so that no two overlap and few lines cross.
  const spots = new Map(), leads = svg('g'), tall = p => wrap(p.name, 13).length * 17 + 9;
  for (const left of [true, false]) {
    const list = [...(b.still ?? []), ...b.parts].filter(p => p.label && p.name && (p.label.x < 300) === left).sort((p, q) => p.label.ty - q.label.ty);
    let y = 4;
    for (const p of list) { const h = tall(p), at = Math.max(y + h / 2, p.label.y); spots.set(p, at); y = at + h / 2; }
    let low = 396;
    for (const p of list.reverse()) { const h = tall(p), at = Math.min(low - h / 2, spots.get(p)); spots.set(p, at); low = at - h / 2; }
  }
  const place = (g, p, again, part) => {
    for (const k of p.strokes) {
      if (k.solid) g.append(svg('path', { d: k.d, class: `ink wash solid s-${k.solid}` })); // covers what lies behind it
      else if (k.fill || k.wash) g.append(svg('path', { d: k.d, class: `ink wash w-${k.wash ?? k.color}` }));
      if (!k.color) continue;
      const line = stroke('path', { d: k.d }, k.color);
      if (k.w && !again) line.style.strokeWidth = k.w; else if (p.z !== undefined && !again) line.style.strokeWidth = 1.8;
      g.append(line);
    }
    if (again) g.setAttribute('class', 'again');
    if (!p.label || !p.name) return;
    const left = p.label.x < 300, y = spots.get(p) ?? p.label.y, x = left ? 8 : 592, lines = wrap(p.name, 13);
    const w = Math.max(...lines.map(l => width(l))) + 6, sx = left ? x + w : x - w;
    // Labels lie on top of the whole picture, or a layer in front would hide the end of the line.
    const lead = svg('g', part === undefined ? { class: 'done' } : { 'data-with': part });
    leads.append(lead);
    lead.append(stroke('path', { d: `M${sx} ${y}L${p.label.tx} ${p.label.ty}` }, 'dim'), svg('circle', { cx: p.label.tx, cy: p.label.ty, r: 3, class: 'ink dot' }), ...multiline(x, y, lines, { anchor: left ? 'start' : 'end', color: 'yellow', size: 16 }, 17));
  };
  if (b.still) { const g = svg('g', { class: 'done' }); b.still.forEach(p => { const k = svg('g'); place(k, p); g.append(k); }); s.append(g); }
  // Drawn in the order it is spoken of, but stacked from back to front.
  const all = b.parts.map((p, i) => { const named = p.name || p.z === undefined, g = named ? group() : svg('g'); if (named) g.dataset.part = i; place(g, p, !!b.still, i); return { g, z: p.z ?? i }; });
  s.append(...all.sort((p, q) => p.z - q.z).map(x => x.g), leads);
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
    g.append(label(440, 90 + i * 34, `shell ${i + 1}: ${k} electron${k === 1 ? '' : 's'}`, { anchor: 'start', color: 'blue' }));
  }));
  if (b.name || b.charge) s.append(label(440, 50, `${b.name}${b.charge ? ` (${Math.abs(b.charge) > 1 ? Math.abs(b.charge) : ''}${b.charge > 0 ? '+' : '−'})` : ''}`, { anchor: 'start', color: 'yellow', size: 22 }));
  return s;
}

function wave(b) {
  // A unit of time belongs to the period, never to the height of the wave.
  const time = /^([µumn]?s|min|h|(milli|micro)?seconds?|minutes?|hours?)$/i.test(b.unit);
  const s = canvas(620, 300, `Wave, amplitude ${b.amplitude}, wavelength ${b.wavelength} ${b.unit}`), L = 230, A = 78, x0 = 40, y0 = 160;
  inPart(s, g => arrow(g, x0 - 10, y0, 600, y0));
  let d = ''; for (let x = 0; x <= 540; x += 4) d += `${x ? 'L' : 'M'}${x0 + x} ${(y0 - A * Math.sin(2 * Math.PI * x / L)).toFixed(1)}`;
  inPart(s, g => g.append(stroke('path', { d }, 'yellow')));
  inPart(s, g => { arrow(g, x0 + L / 4, y0, x0 + L / 4, y0 - A + 3, 'pink'); g.append(label(x0 + L / 4 + 10, y0 - 34, `amplitude ${pretty(b.amplitude)}${time ? '' : ` ${b.unit}`}`, { anchor: 'start', color: 'pink', size: 15 })); });
  inPart(s, g => { const y = 48, a = x0 + L / 4, c = a + L; arrow(g, (a + c) / 2, y, a, y, 'blue'); arrow(g, (a + c) / 2, y, c, y, 'blue'); g.append(label((a + c) / 2, y - 16, `${time ? 'period' : 'wavelength'} ${pretty(b.wavelength)} ${b.unit}`, { color: 'blue' })); });
  return s;
}

function projectile(b) {
  const G = 9.81, a = b.angle * Math.PI / 180, vx = b.speed * Math.cos(a), vy = b.speed * Math.sin(a);
  const T = (vy + Math.sqrt(vy * vy + 2 * G * b.height)) / G, R = b.angle === 90 ? 0 : vx * T, top = b.height + vy * vy / (2 * G);
  const s = canvas(620, 360, `Projectile at ${b.speed} m/s and ${b.angle} degrees`), k = Math.min(500 / Math.max(R, 1e-9), 230 / Math.max(top, 1e-9)), x0 = 60, y0 = 310;
  const X = x => x0 + x * k, Y = y => y0 - y * k;
  inPart(s, g => { g.append(stroke('path', { d: `M20 ${y0}L605 ${y0}` })); if (b.height) g.append(stroke('path', { d: `M20 ${Y(b.height)}L${x0} ${Y(b.height)}L${x0} ${y0}` })); });
  inPart(s, g => { arrow(g, X(0), Y(b.height), X(0) + 80 * Math.cos(a), Y(b.height) - 80 * Math.sin(a), 'pink'); g.append(label(X(0) + 80 * Math.cos(a) + 8, Math.max(14, Y(b.height) - 80 * Math.sin(a) - 10), `${pretty(b.speed)} m/s at ${pretty(b.angle)}°`, { anchor: 'start', color: 'pink' })); });
  let d = ''; for (let i = 0; i <= 80; i++) { const t = T * i / 80; d += `${i ? 'L' : 'M'}${X(vx * t).toFixed(1)} ${Y(b.height + vy * t - G * t * t / 2).toFixed(1)}`; }
  inPart(s, g => { g.append(stroke('path', { d }, 'yellow')); for (let i = 1; i < 6; i++) { const t = T * i / 6; g.append(svg('circle', { cx: X(vx * t), cy: Y(b.height + vy * t - G * t * t / 2), r: 5, class: 'ink dot' })); } });
  if (vy > 0.01) inPart(s, g => { const x = X(vx * vy / G); g.append(stroke('path', { d: `M${x} ${Y(top)}L${x} ${y0}` }, 'blue'), label(x + 8, b.angle > 70 ? Y(top) + 4 : (Y(top) + y0) / 2 + 20, `highest ${pretty(Number(top.toPrecision(3)))} m`, { anchor: 'start', color: 'blue' })); });
  inPart(s, g => g.append(label((X(0) + X(R)) / 2, y0 + 24, `range ${pretty(Number(R.toPrecision(3)))} m, in the air ${pretty(Number(T.toPrecision(3)))} s`, { color: 'green' })));
  return s;
}

function incline(b) {
  // Very flat and very steep ramps are drawn a little less so. The numbers stay exact.
  const real = b.angle * Math.PI / 180, a = Math.min(60, Math.max(8, b.angle)) * Math.PI / 180, W = b.mass * 9.81, s = canvas(620, 400, `Block of ${b.mass} kg on a ${b.angle} degree ramp`), f = v => pretty(Number(v.toPrecision(3)));
  const run = Math.min(420, 270 / Math.tan(a)), rise = run * Math.tan(a), x0 = 90, y0 = 360, u = [Math.cos(a), -Math.sin(a)], n = [-Math.sin(a), -Math.cos(a)];
  inPart(s, g => { g.append(stroke('path', { d: `M${x0} ${y0}L${x0 + run} ${y0}L${x0 + run} ${y0 - rise}Z` }), stroke('path', { d: `M${x0 + 50} ${y0}A50 50 0 0 0 ${x0 + 50 * u[0]} ${y0 + 50 * u[1]}` }, 'yellow'), label(x0 + 74, y0 - 74 * Math.tan(a / 2) - 2, `${f(b.angle)}°`, { color: 'yellow' })); });
  const mx = x0 + run * 0.52, my = y0 - rise * 0.52, pt = (i, j) => [mx + u[0] * i + n[0] * j, my + u[1] * i + n[1] * j], c = pt(0, 24);
  inPart(s, g => { const q = [pt(-32, 0), pt(32, 0), pt(32, 48), pt(-32, 48)].map(p => p.map(v => v.toFixed(1)).join(' ')); g.append(stroke('path', { d: `M${q.join('L')}Z` }, 'yellow'), label(...c, `${f(b.mass)} kg`, { size: 14 })); });
  const force = (from, to, text, color, anchor = 'start', dx = 8) => inPart(s, g => { arrow(g, ...from, ...to, color); g.append(label(to[0] + dx, to[1], text, { anchor, color, size: 15 })); });
  force(c.map((v, i) => v + [0, 30][i]), [c[0], c[1] + 122], `weight ${f(W)} N`, 'pink');
  force(pt(0, 50), pt(0, 50 + 92 * Math.cos(a)), `normal ${f(W * Math.cos(real))} N`, 'blue', 'end', -8);
  force(pt(-34, 24), pt(-34 - 60 - 40 * Math.sin(a), 24), `along ramp ${f(W * Math.sin(real))} N`, 'green', 'middle', -30);
  if (b.friction) force(pt(34, 24), pt(34 + 60, 24), 'friction', 'chalk');
  return s;
}

function triangle(b) {
  const s = canvas(560, 360, `Triangle with sides ${b.a}, ${b.b}, ${b.c}`), angle = (o, p, q) => Math.acos((p * p + q * q - o * o) / (2 * p * q));
  // Side c is the base from A to B. Side a is opposite A.
  const A = angle(b.a, b.b, b.c), B = angle(b.b, b.a, b.c), C = Math.PI - A - B, cx = b.b * Math.cos(A), cy = b.b * Math.sin(A);
  const lo = Math.min(0, cx), hi = Math.max(b.c, cx), k = Math.min(400 / (hi - lo), 240 / cy), X = x => 280 + (x - (lo + hi) / 2) * k, Y = y => 180 + (cy / 2 - y) * k;
  const P = [[X(0), Y(0)], [X(b.c), Y(0)], [X(cx), Y(cy)]], mid = P.reduce((m, p) => [m[0] + p[0] / 3, m[1] + p[1] / 3], [0, 0]);
  const away = (x, y, d) => { const l = Math.hypot(x - mid[0], y - mid[1]) || 1; return [x + (x - mid[0]) / l * d, y + (y - mid[1]) / l * d]; };
  [[1, 2, b.a, 0], [0, 2, b.b, 1], [0, 1, b.c, 2]].forEach(([i, j, v, t]) => inPart(s, g => {
    const m = [(P[i][0] + P[j][0]) / 2, (P[i][1] + P[j][1]) / 2], nx = P[j][1] - P[i][1], ny = P[i][0] - P[j][0], l = Math.hypot(nx, ny), sgn = Math.sign(nx * (m[0] - mid[0]) + ny * (m[1] - mid[1])) || 1;
    const lx = m[0] + nx / l * sgn * 16, text = b.labels[t] || pretty(v);
    g.append(stroke('path', { d: `M${P[i]}L${P[j]}` }, 'yellow'), label(lx, m[1] + ny / l * sgn * 18, text, { anchor: Math.abs(nx) < l * 0.3 ? 'middle' : nx * sgn > 0 ? 'start' : 'end' }));
  }));
  [[0, A, 'A'], [1, B, 'B'], [2, C, 'C']].forEach(([i, r, name]) => inPart(s, g => {
    const deg = r * 180 / Math.PI, [x, y] = P[i], to = Math.hypot(mid[0] - x, mid[1] - y) || 1, right = Math.abs(deg - 90) < 0.05;
    if (right) { const o = P.filter((_, j) => j !== i).map(p => { const d = Math.hypot(p[0] - x, p[1] - y); return [(p[0] - x) / d * 18, (p[1] - y) / d * 18]; }); g.append(stroke('path', { d: `M${x + o[0][0]} ${y + o[0][1]}l${o[1][0]} ${o[1][1]}l${-o[0][0]} ${-o[0][1]}` }, 'pink')); }
    g.append(label(x + (mid[0] - x) / to * 48, y + (mid[1] - y) / to * 48, `${pretty(Number(deg.toFixed(1)))}°`, { color: 'pink', size: 14 }), label(...away(x, y, 18), name));
  }));
  return s;
}

function chart(b) {
  const row = 38, W = 620, left = 170, s = canvas(W, b.bars.length * row + 16, `Bar chart: ${b.bars.map(x => `${x.label} ${x.value}`).join(', ')}`);
  const lo = Math.min(0, ...b.bars.map(x => x.value)), hi = Math.max(0, ...b.bars.map(x => x.value)), X = v => left + (v - lo) / (hi - lo || 1) * (W - left - 110);
  b.bars.forEach((x, i) => {
    const y = i * row + 12;
    s.append(label(left - 12, y + 13, x.label.length > 20 ? x.label.slice(0, 19) + '…' : x.label, { anchor: 'end', size: 15 }),
      svg('rect', { x: Math.min(X(0), X(x.value)), y, width: Math.max(2, Math.abs(X(x.value) - X(0))), height: 26, rx: 3, class: 'ink bar' }),
      label(Math.max(X(0), X(x.value)) + 8, y + 13, /^[$€£¥₹]$/.test(b.unit) ? `${x.value < 0 ? '−' : ''}${b.unit}${pretty(Math.abs(x.value))}` : `${pretty(x.value)} ${b.unit}`.trim(), { anchor: 'start', size: 14 }));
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
  const order = (p, q) => (p < q ? p + q : q + p); // capital letters sort first
  const dom = b.parent1[0].toUpperCase(), kids = [];
  const t = el('table', 'punnett'), head = t.createTHead().insertRow();
  head.append(el('th'), ...[...b.parent1].map(a => el('th', 'ink', a)));
  const body = t.createTBody();
  for (const q of b.parent2) {
    const tr = body.insertRow();
    tr.append(el('th', 'ink', q));
    for (const p of b.parent1) { const g = order(p, q); kids.push(g); tr.append(el('td', `ink ${g.includes(dom) ? 'dom' : 'rec'}`, g)); }
  }
  const n = kids.filter(g => g.includes(dom)).length, box = el('div', 'punnett-box'), note = el('p');
  rich(`${n * 25}% ${b.dominant || 'dominant trait'}, ${100 - n * 25}% ${b.recessive || 'recessive trait'}`, note);
  box.append(t, note);
  return box;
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
  const k = b.items.length, cell = Math.min(230, 700 / k), W = Math.max(420, cell * k), s = canvas(W, 200, b.items.map(i => i.label || i.icon).join(', ')), left = (W - cell * k) / 2;
  b.items.forEach((item, i) => inPart(s, g => {
    const cx = left + cell * (i + 0.5), color = COLORS[i % 4], room = Math.min(120, cell - (b.arrows ? 56 : 24)), cols = Math.ceil(Math.sqrt(item.n)), size = room / cols, rows = Math.ceil(item.n / cols), top = 74 - rows * size / 2;
    if (b.arrows && i) arrow(g, cx - cell / 2 - 18, 74, cx - cell / 2 + 18, 74);
    for (let j = 0; j < item.n; j++) {
      const x = cx - cols * size / 2 + (j % cols) * size, y = top + Math.floor(j / cols) * size, z = size * 0.94 / 24, h = svg('g', { transform: `translate(${x} ${y}) scale(${z})` });
      if (item.strokes.length) item.strokes.forEach(d => { const q = stroke('path', { d }, color); q.style.strokeWidth = 2.6 / z; h.append(q); });
      else { const q = stroke('circle', { cx: 12, cy: 12, r: 9 }, color); q.style.strokeWidth = 2.6 / z; h.append(q); }
      g.append(h);
    }
    g.append(...multiline(cx, 164, wrap(item.label || item.icon, Math.max(10, Math.floor(cell / 10))), { color, size: 17 }, 19));
  }));
  return s;
}

// Numbers as things you can see.
const brick = (x, y, w, h, color) => svg('rect', { x, y, width: w, height: h, class: `ink f-${color}`, 'fill-opacity': 0.85 });

// 3/10 is a bar cut into ten pieces with three coloured in, and a round one next to it when it stands alone.
function fraction(b) {
  const items = b.items, one = items.length === 1, row = one ? 190 : 92, s = canvas(640, items.length * row, items.map(f => `${f.n} of ${f.d} equal parts`).join(', '));
  items.forEach((f, i) => {
    const color = COLORS[i % 4], wholes = Math.max(1, Math.ceil(f.n / f.d)), x0 = one ? 210 : 110, W = 410, gap = 10, w = (W - gap * (wholes - 1)) / wholes, y = i * row + (one ? 66 : 18), h = 56, c = w / f.d;
    const round = one && wholes === 1, cx = 100, cy = 94, r = 74, at = k => { const a = -Math.PI / 2 + k / f.d * 2 * Math.PI; return `${(cx + r * Math.cos(a)).toFixed(1)} ${(cy + r * Math.sin(a)).toFixed(1)}`; };
    inPart(s, g => {
      for (let q = 0; q < wholes; q++) { const x = x0 + q * (w + gap); g.append(stroke('path', { d: `M${x} ${y}h${w}v${h}h${-w}Z` })); for (let k = 1; k < f.d; k++) g.append(stroke('path', { d: `M${x + k * c} ${y}v${h}` })); }
      if (round) { g.append(stroke('circle', { cx, cy, r })); if (f.d > 1) for (let k = 0; k < f.d; k++) g.append(stroke('path', { d: `M${cx} ${cy}L${at(k)}` })); }
    });
    inPart(s, g => {
      for (let k = 0; k < f.n; k++) { const q = Math.floor(k / f.d); g.append(brick(x0 + q * (w + gap) + (k % f.d) * c + 2, y + 2, Math.max(1, c - 4), h - 4, color)); }
      if (round) g.append(f.n === f.d ? svg('circle', { cx, cy, r: r - 2, class: `ink f-${color}`, 'fill-opacity': 0.85 }) : svg('path', { d: `M${cx} ${cy}L${at(0)}A${r} ${r} 0 ${f.n / f.d > 0.5 ? 1 : 0} 1 ${at(f.n)}Z`, class: `ink f-${color}`, 'fill-opacity': 0.85 }));
      const text = f.label || `${f.n} out of ${f.d} equal parts`;
      if (one) g.append(label(x0 + W / 2, y + h + 26, text, { color, size: 18 }));
      else g.append(label(98, y + h / 2, `${f.n}/${f.d}`, { anchor: 'end', color, size: 22 }), label(530, y + h / 2, f.label, { anchor: 'start', color, size: 15 }));
    });
  });
  return s;
}

function numberline(b) {
  const s = canvas(640, 190, `Number line from ${b.from} to ${b.to}`), X = v => 40 + (v - b.from) / (b.to - b.from) * 560, y = 130, span = b.to - b.from, step = span <= 1 && span > 0.5 ? 0.1 : span >= 3 && span <= 20 && Number.isInteger(b.from) ? 1 : niceStep(span);
  inPart(s, g => {
    arrow(g, 20, y, 625, y);
    for (const v of ticks(b.from, b.to, step)) g.append(stroke('path', { d: `M${X(v)} ${y - 7}v14` }), label(X(v), y + 24, pretty(v), { size: 14, color: 'dim' }));
  });
  b.jumps.forEach((j, i) => inPart(s, g => {
    const p = X(j.from), q = X(j.to), top = y - Math.min(90, 26 + Math.abs(q - p) * 0.35), c = COLORS[(i + 1) % 4], d = Math.sign(q - p) || 1;
    g.append(stroke('path', { d: `M${p} ${y - 8}Q${(p + q) / 2} ${2 * top - y + 8} ${q} ${y - 8}` }, c), stroke('path', { d: `M${q - 10 * d} ${y - 14}L${q} ${y - 8}L${q - 2 * d} ${y - 20}` }, c), label((p + q) / 2, top - 12, j.label || `${j.to >= j.from ? '+' : '−'}${pretty(Math.abs(j.to - j.from))}`, { color: c }));
  }));
  b.points.forEach(p => inPart(s, g => { g.append(svg('circle', { cx: X(p.x), cy: y, r: 8, class: 'ink dot' })); if (p.label) g.append(label(X(p.x), y + 46, p.label, { color: 'pink' })); }));
  return s;
}

// a + b, a - b, a × b and a ÷ b with dots.
function count({ a, op, b, what }) {
  const kind = { '+': 'plus', '-': 'minus', '*': 'times', '/': 'shared by' }[op], dot = (g, x, y, c, r = 11) => g.append(svg('circle', { cx: x, cy: y, r, class: `ink f-${c}`, 'fill-opacity': 0.9 }));
  if (op === '*' || op === '/') {
    // Groups in a row: b groups of a / b, or a rows of b.
    const groups = op === '/' ? b : a, each = op === '/' ? a / b : b, across = Math.min(groups, 5), cols = Math.ceil(Math.sqrt(each)), size = Math.max(74, cols * 27 + 18), tall = Math.max(1, Math.ceil(each / cols)) * 27 + 18, lines = Math.ceil(groups / across);
    const W = Math.max(420, across * (size + 16) + 16), s = canvas(W, lines * (tall + 34) + 40, `${a} ${kind} ${b}`), left = (W - across * (size + 16) + 16) / 2;
    for (let k = 0; k < groups; k++) inPart(s, g => {
      const x = left + (k % across) * (size + 16), y = 8 + Math.floor(k / across) * (tall + 34);
      g.append(stroke('path', { d: `M${x} ${y}h${size}v${tall}h${-size}Z` }));
      for (let i = 0; i < each; i++) dot(g, x + size / 2 + (i % cols - (cols - 1) / 2) * 27, y + 22 + Math.floor(i / cols) * 27, COLORS[k % 4]);
      g.append(label(x + size / 2, y + tall + 14, pretty(each), { size: 15, color: COLORS[k % 4] === 'chalk' ? 'dim' : COLORS[k % 4] }));
    });
    s.append(label(W / 2, lines * (tall + 34) + 26, op === '/' ? `${a}${what ? ` ${what}` : ''} in ${b} equal groups: ${pretty(each)} in each` : `${a} groups of ${b}${what ? ` ${what}` : ''}: ${a * b} in all`, { size: 17 }));
    return s;
  }
  const all = op === '+' ? a + b : a, s = canvas(620, Math.ceil(all / 10) * 34 + 50, `${a} ${kind} ${b}`), left = 310 - (Math.min(10, all) - 1) * 17;
  const spot = i => [left + (i % 10) * 34, 22 + Math.floor(i / 10) * 34], first = op === '+' ? a : a - b;
  inPart(s, g => { for (let i = 0; i < (op === '+' ? a : all); i++) dot(g, ...spot(i), 'yellow'); });
  inPart(s, g => { for (let i = first; i < all; i++) { const [x, y] = spot(i); if (op === '+') dot(g, x, y, 'blue'); else g.append(stroke('path', { d: `M${x - 13} ${y - 13}L${x + 13} ${y + 13}M${x + 13} ${y - 13}L${x - 13} ${y + 13}` }, 'pink')); } });
  s.append(label(310, Math.ceil(all / 10) * 34 + 28, op === '+' ? `${a} and ${b} more make ${a + b}` : `${a} take away ${b} leaves ${a - b}`, { size: 17 }));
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
  try { out = pretty(evaluate(b.expr)); } catch { out = null; }
  if (b.label) p.append(rich(`${b.label}:`), ' ');
  p.append(el('span', 'ink', powers(b.expr.replace(/\*\*/g, '^').replace(/\s*\*\s*/g, ' × '))));
  if (b.hide) p.append(el('span', 'ink result', ' = ?')); // homework: the student works it out
  else if (out) p.append(el('span', 'ink', ' = '), el('span', 'ink result', `${out}${b.unit ? ' ' + b.unit : ''}`));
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

async function molecule(b) {
  await script('/vendor/smiles/smiles-drawer.min.js');
  const box = el('figure', 'molecule'), s = svg('svg', { class: 'ink', role: 'img', 'aria-label': `Structure of ${b.name || b.smiles}` });
  box.append(s);
  const { SmilesDrawer } = window;
  await new Promise((ok, no) => SmilesDrawer.parse(b.smiles, tree => {
    try { new SmilesDrawer.SvgDrawer({ width: 340, height: 230, bondThickness: 1.4, explicitHydrogens: true, terminalCarbons: true }).draw(tree, s, 'dark'); ok(); } catch (e) { no(e); }
  }, no));
  if (b.name) box.append(rich(b.name, el('figcaption')));
  return box;
}

const ALIAS = {
  usa: 'united states of america', us: 'united states of america', 'united states': 'united states of america', uk: 'united kingdom', britain: 'united kingdom', 'great britain': 'united kingdom',
  england: 'united kingdom', 'czech republic': 'czechia', turkiye: 'turkey', 'türkiye': 'turkey', 'bosnia and herzegovina': 'bosnia and herz.', 'north macedonia': 'macedonia', holland: 'netherlands',
  'south sudan': 's. sudan', 'central african republic': 'central african rep.', 'democratic republic of the congo': 'dem. rep. congo', drc: 'dem. rep. congo', 'dominican republic': 'dominican rep.',
  'ivory coast': "côte d'ivoire", burma: 'myanmar', swaziland: 'eswatini', uae: 'united arab emirates', 'western sahara': 'w. sahara', 'equatorial guinea': 'eq. guinea', 'solomon islands': 'solomon is.', 'timor-leste': 'timor-leste', 'east timor': 'timor-leste',
};
let atlas;
async function map(b) {
  await script('/vendor/d3array/d3-array.min.js');
  await Promise.all([script('/vendor/d3geo/d3-geo.min.js'), script('/vendor/topojson/topojson-client.min.js')]);
  atlas ??= await (await fetch('/vendor/atlas/countries-110m.json')).json();
  const { d3, topojson } = window, all = topojson.feature(atlas, atlas.objects.countries).features;
  const missing = [], picked = b.groups.map(g => ({ ...g, shapes: g.countries.map(c => {
    const k = c.toLowerCase().trim(), f = all.find(x => x.properties.name.toLowerCase() === (ALIAS[k] ?? k));
    if (!f) missing.push(c);
    return f;
  }).filter(Boolean) }));
  const chosen = picked.flatMap(g => g.shapes);
  if (!chosen.length) return el('p', 'warn', `These places are not on the map: ${missing.join(', ')}`);
  const W = 640, H = 400, s = canvas(W, H, `Map: ${b.groups.map(g => `${g.label}: ${g.countries.join(', ')}`).join('; ')}`);
  // Frame each country by its largest piece, so overseas territories do not zoom the map out.
  const main = chosen.map(f => (f.geometry.type === 'MultiPolygon'
    ? { type: 'Polygon', coordinates: f.geometry.coordinates.reduce((a, c) => (d3.geoArea({ type: 'Polygon', coordinates: c }) > d3.geoArea({ type: 'Polygon', coordinates: a }) ? c : a)) } : f.geometry));
  // One giant such as Russia should not shrink everything else: let it run off the edge.
  const areas = main.map(g => d3.geoArea(g)), median = [...areas].sort((p, q) => p - q)[Math.floor(areas.length / 2)];
  const framed = main.filter((_, i) => areas.length < 3 || areas[i] < median * 12);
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
    let [x, y] = proj(d3.geoCentroid(main[i]));
    x = Math.min(W - 50, Math.max(50, x)); y = Math.min(H - 14, Math.max(14, y));
    while (placed.some(p => Math.abs(p[0] - x) < 70 && Math.abs(p[1] - y) < 15)) y += 15;
    placed.push([x, y]);
    s.append(label(x, y, f.properties.name, { size: 14 }));
  });
  key.append(el('span', 'ink note', `Present-day borders${missing.length ? `. Not found: ${missing.join(', ')}` : ''}`));
  box.append(s, key);
  return box;
}

const draw = {
  title: b => rich(b.text, el('h2')),
  text: b => rich(b.text, el('p')),
  key: b => rich(b.text, el('p', 'key')),
  math: b => { const d = el('div', 'maths'); b.lines.forEach(l => d.append(math(l, true))); return d; },
  list: b => { const u = el('ul'); b.items.forEach(i => u.append(rich(i, el('li')))); return u; },
  drawing, atom, wave, projectile, incline, triangle, table, graph, diagram, sketch, calc, chart, molecule, punnett, timeline, map, photo, icons, fraction, numberline, count, balance,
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
}

// The same for a detailed picture: it stays as it is, and the big lines of the new parts are traced over it.
function traceOver(board, before) {
  const now = board.parts.filter(p => p.name);
  // Parts that are only filled shapes are traced along their edge.
  const line = k => k.color || k.solid || k.wash, bright = c => (['grey', 'brown', 'dark'].includes(c) ? 'yellow' : c);
  return { ...board, still: board.parts.map(p => ({ ...p, name: before.get(p.was) ?? (p.name || p.was || ''), label: !p.name && before.has(p.was) ? p.label : null })).sort((p, q) => p.z - q.z),
    parts: now.map(p => ({ ...p, strokes: (p.strokes.some(k => k.color) ? p.strokes.filter(k => k.color) : p.strokes).toSorted((a, b) => b.d.length - a.d.length).slice(0, 7).map(k => ({ d: k.d, color: bright(line(k)), fill: false })) })) };
}

// The next picture in a row of steps: the same picture is continued instead of drawn again.
export async function follow(data, last) {
  const key = data.ready ?? data.key, same = !!key && last?.dataset.ready === key, before = new Map(same ? JSON.parse(last.dataset.names) : []); // the parts named so far, and what they are called on the board
  const block = await render(same ? (data.ready ? carryOn : traceOver)(data, before) : data);
  if (key) { block.dataset.ready = key; block.dataset.names = JSON.stringify([...before, ...data.parts.filter(p => p.name).map(p => [p.was ?? p.name, p.name])]); }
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

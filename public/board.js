// Draws one lesson step on the chalkboard. Every drawing is computed here from data, never from model-written markup.
import katex from '/vendor/katex/katex.mjs';
import { compile, evaluate, pretty } from './expr.js';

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
  for (const part of text.split(/(\$[^$]+\$)/)) {
    if (/^\$[^$]+\$$/.test(part)) target.append(math(part.slice(1, -1), false));
    else for (const w of part.split(/(\s+)/)) {
      if (!w) continue;
      const power = /^([(]?)([\w().+-]*\w?\^[\w{}().+-]+?)([,.;:)]?)$/.exec(w); // a bare x^2 the model forgot to mark as math
      if (power && !w.includes('$')) { target.append(power[1], math(power[2], false), power[3]); continue; }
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
const multiline = (x, y, lines, opts, lh = 18) => lines.map((l, i) => label(x, y + (i - (lines.length - 1) / 2) * lh, l, opts));

function arrow(s, x1, y1, x2, y2, color = 'chalk') {
  const a = Math.atan2(y2 - y1, x2 - x1), k = 10;
  s.append(stroke('line', { x1, y1, x2, y2 }, color),
    stroke('path', { d: `M${x2 - k * Math.cos(a - 0.45)} ${y2 - k * Math.sin(a - 0.45)}L${x2} ${y2}L${x2 - k * Math.cos(a + 0.45)} ${y2 - k * Math.sin(a + 0.45)}` }, color));
}

const niceStep = span => { const p = 10 ** Math.floor(Math.log10(span / 6)), r = span / 6 / p; return (r < 1.5 ? 1 : r < 3.5 ? 2 : r < 7.5 ? 5 : 10) * p; };

function graph(b) {
  const W = 620, H = 380, pad = { l: 46, r: 20, t: 24, b: 36 }, N = 480;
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
  const X = x => pad.l + (x - b.xmin) / (b.xmax - b.xmin) * (W - pad.l - pad.r);
  const Y = y => H - pad.b - (y - lo) / (hi - lo) * (H - pad.t - pad.b);
  const s = canvas(W, H, `Graph of ${b.functions.map(f => f.label || f.expr).join(', ') || 'points'}`);
  const sx = niceStep(b.xmax - b.xmin), sy = niceStep(hi - lo);
  const ax = Math.min(H - pad.b, Math.max(pad.t, Y(0))), ay = Math.min(W - pad.r, Math.max(pad.l, X(0)));
  for (let x = Math.ceil(b.xmin / sx) * sx; x <= b.xmax + 1e-9; x += sx) {
    s.append(svg('line', { x1: X(x), x2: X(x), y1: pad.t, y2: H - pad.b, class: 'grid' }));
    if (Math.abs(x) > sx / 1e3) s.append(label(X(x), ax + 14, pretty(Number(x.toFixed(9))), { size: 12, color: 'dim' }));
  }
  for (let y = Math.ceil(lo / sy) * sy; y <= hi + 1e-9; y += sy) {
    s.append(svg('line', { y1: Y(y), y2: Y(y), x1: pad.l, x2: W - pad.r, class: 'grid' }));
    if (Math.abs(y) > sy / 1e3) s.append(label(ay - 8, Y(y), pretty(Number(y.toFixed(9))), { anchor: 'end', size: 12, color: 'dim' }));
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
      if (!Number.isFinite(y) || Math.abs(y) > 1e9) { pen = false; continue; }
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
  if (b.layout === 'cycle') {
    H = Math.max(300, nodes.length * 62);
    nodes.forEach((n, i) => { const a = -Math.PI / 2 + i * 2 * Math.PI / nodes.length; n.x = W / 2 + Math.cos(a) * (W / 2 - 100); n.y = H / 2 + Math.sin(a) * (H / 2 - 40); });
  } else if (b.layout === 'tree') {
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
    arrow(s, x1 + ox, y1 + oy, x2 + ox, y2 + oy, 'blue');
    if (e.label) {
      const flat = Math.abs(q.y - p.y) < 30;
      s.append(...multiline((x1 + x2) / 2 + ox * 2 + (flat ? 0 : 8), (y1 + y2) / 2 + oy * 2 - (flat ? 16 : 0), wrap(e.label, 14), { size: 13, color: 'blue', anchor: flat ? 'middle' : 'start' }, 14));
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

function chart(b) {
  const row = 38, W = 620, left = 170, s = canvas(W, b.bars.length * row + 16, `Bar chart: ${b.bars.map(x => `${x.label} ${x.value}`).join(', ')}`);
  const lo = Math.min(0, ...b.bars.map(x => x.value)), hi = Math.max(0, ...b.bars.map(x => x.value)), X = v => left + (v - lo) / (hi - lo || 1) * (W - left - 110);
  b.bars.forEach((x, i) => {
    const y = i * row + 12;
    s.append(label(left - 12, y + 13, x.label.length > 20 ? x.label.slice(0, 19) + '…' : x.label, { anchor: 'end', size: 15 }),
      svg('rect', { x: Math.min(X(0), X(x.value)), y, width: Math.max(2, Math.abs(X(x.value) - X(0))), height: 26, rx: 3, class: 'ink bar' }),
      label(Math.max(X(0), X(x.value)) + 8, y + 13, `${pretty(x.value)} ${b.unit}`.trim(), { anchor: 'start', size: 14 }));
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

function calc(b) {
  const p = el('p', 'calc');
  let out;
  try { out = pretty(evaluate(b.expr)); } catch { out = null; }
  if (b.label) p.append(el('span', 'ink', `${b.label}:`), ' ');
  p.append(el('span', 'ink', b.expr.replace(/\*/g, ' × ')));
  if (out) p.append(el('span', 'ink', ' = '), el('span', 'ink result', `${out}${b.unit ? ' ' + b.unit : ''}`));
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
  table, graph, diagram, sketch, calc, chart, molecule, punnett, timeline, map,
};

export async function render(board) {
  const block = el('section', `block b-${board.type}`);
  try { block.append(await draw[board.type](board)); }
  catch (e) { console.error(e); block.append(el('p', 'warn', 'This drawing could not be made.')); }
  return block;
}

// Spread the writing over the given seconds: strokes draw themselves, words and shapes appear one after another.
export function animate(block, total) {
  const parts = [...block.querySelectorAll('.stroke, .ink')];
  const cost = p => (p.matches('.stroke, .math, .land') ? 4 : 1);
  const sum = parts.reduce((t, p) => t + cost(p), 0) || 1;
  let t = 0;
  for (const p of parts) {
    const d = total * cost(p) / sum;
    p.style.setProperty('--at', `${t.toFixed(3)}s`);
    p.style.setProperty('--for', `${Math.max(0.15, d).toFixed(3)}s`);
    t += d;
  }
  block.classList.add('writing');
}

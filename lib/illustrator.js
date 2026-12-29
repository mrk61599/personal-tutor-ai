// Turns an SVG picture, from a model or from the drawings folder, into plain strokes for the chalkboard.
// Nothing of the SVG itself reaches the page: only path numbers, colour names and part names.
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { apply, cleanMove, MOVES, readMove, times } from '../public/motion.js';

const NAMES = { white: 'chalk', chalk: 'chalk', yellow: 'yellow', gold: 'yellow', orange: 'orange', red: 'red', pink: 'pink', brown: 'brown', green: 'green', blue: 'blue', purple: 'purple', violet: 'purple', grey: 'grey', gray: 'grey', silver: 'grey', black: 'dark', dark: 'dark' };
const HEX = { chalk: [244, 241, 230], yellow: [255, 212, 121], orange: [242, 160, 80], red: [225, 90, 75], pink: [245, 160, 175], brown: [160, 110, 70], green: [130, 200, 120], blue: [130, 200, 235], purple: [180, 150, 225], grey: [148, 163, 171], dark: [25, 35, 42] };
function color(c) {
  c = (c ?? '').trim().toLowerCase();
  if (!c || c === 'none' || c === 'transparent') return '';
  if (NAMES[c]) return NAMES[c];
  const h = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(c)?.[1];
  if (!h) return NAMES[Object.keys(NAMES).find(n => c.includes(n))] ?? 'chalk';
  const rgb = (h.length === 3 ? [...h].map(x => x + x) : h.match(/../g)).map(x => parseInt(x, 16));
  return Object.entries(HEX).map(([k, v]) => [k, v.reduce((s, x, i) => s + (x - rgb[i]) ** 2, 0)]).sort((a, b) => a[1] - b[1])[0][0];
}

// ---- Geometry: every shape becomes a path in the coordinates of the board.
function matrix(text = '') {
  let m = [1, 0, 0, 1, 0, 0];
  for (const [, kind, list] of text.matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const v = (list.match(/-?[\d.]+(?:e-?\d+)?/gi) ?? []).map(Number), r = (v[0] ?? 0) * Math.PI / 180;
    if (kind === 'translate') m = times(m, [1, 0, 0, 1, v[0] ?? 0, v[1] ?? 0]);
    else if (kind === 'scale') m = times(m, [v[0] ?? 1, 0, 0, v[1] ?? v[0] ?? 1, 0, 0]);
    else if (kind === 'rotate') { const t = [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]; m = v.length > 2 ? times(times(times(m, [1, 0, 0, 1, v[1], v[2]]), t), [1, 0, 0, 1, -v[1], -v[2]]) : times(m, t); }
    else if (kind === 'skewX') m = times(m, [1, 0, Math.tan(r), 1, 0, 0]);
    else if (kind === 'skewY') m = times(m, [1, Math.tan(r), 0, 1, 0, 0]);
    else if (kind === 'matrix' && v.length === 6) m = times(m, v);
  }
  return m;
}
// An arc as Bézier curves, after the SVG specification, appendix F.6.
function arc(x1, y1, rx, ry, turn, large, sweep, x2, y2) {
  rx = Math.abs(rx); ry = Math.abs(ry);
  if (!rx || !ry || (x1 === x2 && y1 === y2)) return [[x1, y1, x2, y2, x2, y2]];
  const f = turn * Math.PI / 180, cos = Math.cos(f), sin = Math.sin(f), dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const p = cos * dx + sin * dy, q = -sin * dx + cos * dy, over = p * p / (rx * rx) + q * q / (ry * ry);
  if (over > 1) { rx *= Math.sqrt(over); ry *= Math.sqrt(over); }
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * q * q - ry * ry * p * p) / (rx * rx * q * q + ry * ry * p * p)));
  const u = k * rx * q / ry, v = -k * ry * p / rx, cx = cos * u - sin * v + (x1 + x2) / 2, cy = sin * u + cos * v + (y1 + y2) / 2;
  const from = Math.atan2((q - v) / ry, (p - u) / rx);
  let by = Math.atan2((-q - v) / ry, (-p - u) / rx) - from;
  if (sweep && by < 0) by += 2 * Math.PI; if (!sweep && by > 0) by -= 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(by) / (Math.PI / 2) - 1e-6)), t = 4 / 3 * Math.tan(by / n / 4), out = [];
  const at = (x, y) => [cos * rx * x - sin * ry * y + cx, sin * rx * x + cos * ry * y + cy];
  for (let i = 0; i < n; i++) {
    const a = from + by * i / n, b = a + by / n;
    out.push([...at(Math.cos(a) - t * Math.sin(a), Math.sin(a) + t * Math.cos(a)), ...at(Math.cos(b) + t * Math.sin(b), Math.sin(b) - t * Math.cos(b)), ...at(Math.cos(b), Math.sin(b))]);
  }
  return out;
}
// The numbers after a path letter. Arc flags may be written without spaces, as in "a5 5 0 0110 0".
const NUMBER = /[\s,]*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)/iy, FLAG = /[\s,]*([01])/y;
function numbers(text, isArc) {
  const out = [];
  for (let at = 0; ;) {
    const next = isArc && (out.length % 7 === 3 || out.length % 7 === 4) ? FLAG : NUMBER;
    next.lastIndex = at;
    const m = next.exec(text);
    if (!m) return out;
    out.push(Number(m[1])); at = next.lastIndex;
  }
}
const COUNT = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
// Rewrites any path with M, L, C and Z only, moved by the matrix. Also reports the box it fills.
export function flatten(d, m = [1, 0, 0, 1, 0, 0]) {
  let x = 0, y = 0, sx = 0, sy = 0, px = 0, py = 0, last = '', out = '';
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  const put = (cmd, ...v) => {
    out += cmd;
    for (let i = 0; i < v.length; i += 2) {
      const X = m[0] * v[i] + m[2] * v[i + 1] + m[4], Y = m[1] * v[i] + m[3] * v[i + 1] + m[5];
      if (!Number.isFinite(X) || !Number.isFinite(Y)) throw new Error('bad path');
      box[0] = Math.min(box[0], X); box[1] = Math.min(box[1], Y); box[2] = Math.max(box[2], X); box[3] = Math.max(box[3], Y);
      out += `${i ? ' ' : ''}${+X.toFixed(1)} ${+Y.toFixed(1)}`;
    }
  };
  for (const [, letter, rest] of d.matchAll(/([MLHVCSQTAZ])([^MLHVCSQTAZ]*)/gi)) {
    let cmd = letter.toUpperCase();
    const rel = letter !== cmd, need = COUNT[cmd];
    const v = numbers(rest, cmd === 'A');
    if (cmd === 'Z') { out += 'Z'; x = sx; y = sy; last = 'Z'; continue; }
    for (let i = 0; i + need <= v.length; i += need) {
      const a = v.slice(i, i + need), ox = rel ? x : 0, oy = rel ? y : 0;
      if (cmd === 'H') { x = a[0] + ox; put('L', x, y); }
      else if (cmd === 'V') { y = a[0] + oy; put('L', x, y); }
      else if (cmd === 'A') { const X = a[5] + ox, Y = a[6] + oy; for (const c of arc(x, y, a[0], a[1], a[2], a[3], a[4], X, Y)) put('C', ...c); x = X; y = Y; }
      else {
        const p = a.map((n, j) => n + (j % 2 ? oy : ox)), [X, Y] = p.slice(-2);
        if (cmd === 'M') { put('M', X, Y); sx = X; sy = Y; }
        else if (cmd === 'L') put('L', X, Y);
        else if (cmd === 'C') { put('C', ...p); [px, py] = [p[2], p[3]]; }
        else if (cmd === 'S') { const c = /[CS]/.test(last) ? [2 * x - px, 2 * y - py] : [x, y]; put('C', ...c, ...p); [px, py] = [p[0], p[1]]; }
        else { const c = cmd === 'Q' ? [p[0], p[1]] : /[QT]/.test(last) ? [2 * x - px, 2 * y - py] : [x, y]; put('C', x + 2 / 3 * (c[0] - x), y + 2 / 3 * (c[1] - y), X + 2 / 3 * (c[0] - X), Y + 2 / 3 * (c[1] - Y), X, Y); [px, py] = c; }
        x = X; y = Y;
      }
      last = cmd;
      if (cmd === 'M') cmd = 'L';
    }
  }
  return { d: out, box };
}

// A movement, carried along when the picture is moved, scaled or mirrored.
function carry(o, m) {
  const flat = v => [m[0] * v[0] + m[2] * v[1], m[1] * v[0] + m[3] * v[1]], det = m[0] * m[3] - m[1] * m[2], k = Math.sqrt(Math.abs(det)), out = { ...o };
  for (const f of ['at', 'pin', 'end']) if (o[f]) out[f] = apply(m, o[f]);
  if (o.line) out.line = flat(o.line);
  if (o.do === 'slide') out.by = flat(o.by);
  if (o.d) out.d = flatten(o.d, m).d;
  if (o.do === 'flow') { if (o.gap) out.gap = o.gap * k; if (o.long) out.long = o.long * k; }
  if (det < 0) { if (o.do === 'swing') out.by = -(o.by ?? 20); else if (['turn', 'rod', 'piston'].includes(o.do)) out.back = !o.back; }
  return out;
}

const num = (v, d = 0) => (Number.isFinite(parseFloat(v)) ? parseFloat(v) : d);
const share = (v, whole) => (/%\s*$/.test(v) ? num(v) * whole / 100 : num(v)); // width="100%"
const ring = (x, y, a, b) => `M${x - a} ${y}A${a} ${b} 0 1 1 ${x + a} ${y}A${a} ${b} 0 1 1 ${x - a} ${y}Z`;
const SHAPES = {
  path: a => a.d ?? '',
  circle: a => ring(num(a.cx), num(a.cy), num(a.r), num(a.r)),
  ellipse: a => ring(num(a.cx), num(a.cy), num(a.rx), num(a.ry)),
  line: a => `M${num(a.x1)} ${num(a.y1)}L${num(a.x2)} ${num(a.y2)}`,
  polyline: a => `M${a.points ?? ''}`, polygon: a => `M${a.points ?? ''}Z`,
  rect: a => {
    const x = share(a.x, 600), y = share(a.y, 400), w = share(a.width, 600), h = share(a.height, 400), r = Math.min(num(a.rx, num(a.ry)), w / 2, h / 2);
    return r > 0 ? `M${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h - r}Q${x + w} ${y + h} ${x + w - r} ${y + h}H${x + r}Q${x} ${y + h} ${x} ${y + h - r}V${y + r}Q${x} ${y} ${x + r} ${y}Z` : `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
  },
};
const attrs = t => Object.fromEntries([...t.matchAll(/([\w:-]{1,40})\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map(m => [m[1], m[2] ?? m[3]]));
const plain = s => (s ?? '').normalize('NFC').toLowerCase().replace(/[_-]/g, ' ').replace(/[^\p{L}\p{M}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();
const ENDS_IN_S = new Set(['lens', 'virus', 'sinus', 'octopus', 'cactus', 'walrus', 'bus', 'gas', 'canvas', 'axis', 'iris', 'pelvis', 'uterus', 'nucleus', 'thymus', 'hippopotamus', 'platypus', 'fungus']);
// American and British spelling are the same word.
const SPELL = { center: 'centre', color: 'colour', colors: 'colour', fiber: 'fibre', fibers: 'fibre', gray: 'grey', airplane: 'aeroplane', airplanes: 'aeroplane', tire: 'tyre', plow: 'plough', meter: 'metre', aluminum: 'aluminium', mold: 'mould', sulfur: 'sulphur' };
const one = w => {
  if (ENDS_IN_S.has(w)) return w;
  if (w.endsWith('es') && ENDS_IN_S.has(w.slice(0, -2))) return w.slice(0, -2);
  return (SPELL[w] ?? w).replace(/ies$/, 'y').replace(/(?<=\w{3})oes$/, 'o').replace(/(?<=ch|sh|x|ss)es$/, '').replace(/(kni|wi|li)ves$/, '$1fe').replace(/(hal|shel|lea|wol|cal|thie|loa|hoo)ves$/, '$1f').replace(/(?<=..)(?<!s)s$/, '');
};
const single = s => plain(s).split(' ').map(one).join(' ');

// A picture is a list of layers from back to front: { name, strokes, tip }. Surroundings have no name.
const LAYERS = 40, STROKES = 200; // as many as the board accepts
export function readSvg(source) {
  let text = '';
  for (let at = 0, s = String(source).slice(0, 300_000); at < s.length;) { // without comments
    const from = s.indexOf('<!--', at), to = from < 0 ? -1 : s.indexOf('-->', from);
    text += s.slice(at, from < 0 ? undefined : from);
    if (to < 0) break;
    at = to + 3;
  }
  const layers = [], tips = new Map(), stack = [{ m: [1, 0, 0, 1, 0, 0], css: {}, layer: null }], raw = [], faults = []; // what moves, and what could not be understood
  const root = attrs(/<svg\b[^<>]*>/i.exec(text)?.[0] ?? '');
  let hidden = 0, total = 0;
  for (const [, close, tag, rest, self] of text.matchAll(/<(\/?)([a-zA-Z]+)((?:"[^"]{0,20000}"|'[^']{0,20000}'|[^<>"'])*?)(\/?)>/g)) {
    const name = tag.toLowerCase();
    if (/^(defs|text|style|script|clippath|mask|pattern|lineargradient|radialgradient|foreignobject|symbol|title|desc)$/.test(name)) { if (!self) hidden += close ? -1 : 1; continue; }
    if (hidden > 0) continue;
    if (name === 'g') {
      if (close) { if (stack.length > 1) stack.pop(); continue; }
      const a = attrs(rest), up = stack.at(-1);
      let layer = up.layer;
      if (a.id && !layer?.name && layers.length < LAYERS) { layer = { ...(/^(ground|sky|base)$/i.test(a.id) && { maybe: a.id }), name: /^(scene|background|surroundings)\b|^(ground|sky|base)$/i.test(a.id) ? '' : a.id.normalize('NFC').replace(/_/g, ' ').replace(/ /.test(a.id) ? /$^/ : /(?<=\p{L}{2})-(?=\p{L}{2})/gu, ' ').trim().slice(0, 40).trim(), strokes: [], box: [Infinity, Infinity, -Infinity, -Infinity] }; layers.push(layer); }
      const m = times(up.m, matrix(a.transform)), own = layer && layer !== up.layer;
      let move = up.move;
      if (a['data-move'] && raw.length < MOVES) try {
        raw.push({ ...carry(readMove(a['data-move'], a['data-path'] && flatten(a['data-path']).d), m), ...(up.move !== undefined && { in: up.move }), box: [Infinity, Infinity, -Infinity, -Infinity] });
        move = raw.length - 1;
        if (own) layer.move = move; // the whole part moves, so its label may go with it
      } catch (e) { faults.push(e.message); }
      if (!self) stack.push({ m, css: { ...up.css, ...a }, layer, move });
      continue;
    }
    if (close || !SHAPES[name] || total >= 400) continue;
    const own = attrs(rest), up = stack.at(-1), a = { ...up.css, ...own };
    if (/\btip\b/.test(own.class ?? '')) { const [x, y] = [num(own.cx), num(own.cy)], t = times(up.m, matrix(own.transform)); tips.set(single(own.id ?? own['data-part'] ?? ''), { x: t[0] * x + t[2] * y + t[4], y: t[1] * x + t[3] * y + t[5] }); continue; }
    let shape;
    try { shape = flatten(SHAPES[name](a), times(up.m, matrix(own.transform))); } catch { continue; }
    if (!/^M.*[LC]/.test(shape.d) || shape.d.length > 6000) continue;
    const open = name === 'line' || name === 'polyline', faint = num(a['fill-opacity'], 1) * num(a.opacity, 1) < 0.5, line = color(a.stroke), fill = open && !own.fill ? '' : color(a.fill ?? 'none');
    if (fill && shape.box[0] <= 15 && shape.box[1] <= 15 && shape.box[2] >= 585 && shape.box[3] >= 385) continue; // a painted background: the board is the background
    let layer = up.layer;
    if (!layer) { layer = layers.at(-1); if (!layer || layer.name) layers.push(layer = { name: '', strokes: [], box: [Infinity, Infinity, -Infinity, -Infinity] }); }
    if ((!line && !fill) || layer.strokes.length >= STROKES) continue;
    const scale = Math.sqrt(Math.abs(up.m[0] * up.m[3] - up.m[1] * up.m[2])) || 1, w = Math.min(14, Math.max(1, num(a['stroke-width'], 2) * scale));
    layer.strokes.push({ d: shape.d, color: line, ...(fill && { [faint ? 'wash' : 'solid']: fill }), ...(line && w !== 2 && { w: +w.toFixed(1) }), ...(up.move !== undefined && { m: up.move }) });
    for (let o = raw[up.move]; o; o = raw[o.in]) for (let i = 0; i < 4; i++) o.box[i] = (i < 2 ? Math.min : Math.max)(o.box[i], shape.box[i]);
    for (let i = 0; i < 4; i++) layer.box[i] = (i < 2 ? Math.min : Math.max)(layer.box[i], shape.box[i]);
    total++;
  }
  const seen = layers.filter(l => l.strokes.length), had = new Set();
  for (const l of seen) { if (l.maybe && tips.has(single(l.maybe))) l.name = l.maybe.toLowerCase(); delete l.maybe; } // the base of a transistor is a part, the base under a statue is not
  for (const l of seen) if (had.has(l.name)) l.name = ''; else had.add(l.name); // a part that comes back is scenery the second time
  for (const l of seen) { const t = tips.get(single(l.name)); if (l.name) l.tip = t ?? { x: (l.box[0] + l.box[2]) / 2, y: (l.box[1] + l.box[3]) / 2 }; }
  // The label goes along with the moving lines it points at.
  for (const l of seen) if (l.move === undefined && l.tip) l.move = l.strokes.findLast(s => { const b = s.m !== undefined && flatten(s.d).box; return b && l.tip.x >= b[0] - 2 && l.tip.x <= b[2] + 2 && l.tip.y >= b[1] - 2 && l.tip.y <= b[3] + 2; })?.m;
  fit(seen, raw);
  // Without a point of its own, a part beats around its middle, and joins its path where its middle is.
  const moves = raw.map(({ box, ...o }, i) => {
    const mid = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2], ok = cleanMove({ ...o, at: o.at ?? mid }, i);
    if (!ok) faults.push(`${o.do}: cannot move like this (numbers out of range, no path, or a rod too short for its crank)`);
    return ok;
  });
  for (const { tip } of seen) if (tip) { tip.x = Math.min(600, Math.max(0, tip.x)); tip.y = Math.min(400, Math.max(0, tip.y)); }
  return { view: root['data-view'] ?? '', note: root['data-note'] ?? '', title: root['data-title'] ?? '', points: num(root['data-points']), also: (root['data-also'] ?? '').split(',').map(s => s.trim()).filter(Boolean), layers: seen, total, ...(moves.some(Boolean) && { moves }), faults };
}
// A picture that runs into the strips for the labels, or off the board, is made smaller.
function fit(layers, moves) {
  const side = (i, f) => f(...layers.map(l => l.box[i])), [x0, y0, x1, y1] = [side(0, Math.min), side(1, Math.min), side(2, Math.max), side(3, Math.max)];
  if (!layers.length || (x0 >= 95 && x1 <= 505 && y0 >= 0 && y1 <= 400)) return;
  const k = Math.min(1, 390 / (x1 - x0), 384 / (y1 - y0)), m = [k, 0, 0, k, 300 - k * (x0 + x1) / 2, 200 - k * (y0 + y1) / 2];
  for (const l of layers) {
    for (const s of l.strokes) s.d = flatten(s.d, m).d;
    if (l.tip) l.tip = { x: m[0] * l.tip.x + m[4], y: m[3] * l.tip.y + m[5] };
  }
  moves.forEach((o, i) => { moves[i] = { ...carry(o, m), box: [...apply(m, o.box.slice(0, 2)), ...apply(m, o.box.slice(2))] }; });
}
export const partNames = art => [...new Set(art.layers.map(l => l.name).filter(Boolean))];

// How well a wanted part name fits a part of the picture: the same words, or the same thing named more or less exactly.
// "Inlet valve" is a valve, but a cylinder is not a cylinder head, and an inner ear is not an ear canal.
const GENERIC = new Set(['the', 'of', 'a', 'an', 'and', 'in', 'main', 'big', 'small', 'inner', 'outer', 'middle', 'left', 'right', 'upper', 'lower', 'first', 'second', 'front', 'back', 'rear']);
const turned = s => s.replace(/^(.+?) (?:of|in) (?:the |an? )?(.+)$/, '$2 $1'); // "wall of the heart": the heart wall
const SHORT = { acl: 'anterior cruciate ligament', pcl: 'posterior cruciate ligament', mcl: 'medial collateral ligament', lcl: 'lateral collateral ligament', dct: 'distal convoluted tubule', pct: 'proximal convoluted tubule', atp: 'ATP synthase' };
function find(names, wanted) {
  const w = turned(single(SHORT[String(wanted).toLowerCase().trim()] ?? wanted)), exact = names.find(n => turned(single(n)) === w);
  if (exact || !w) return exact;
  const own = s => s.split(' ').filter(x => !GENERIC.has(x)), side = s => s.split(' ').find(x => GENERIC.has(x)), ws = own(w);
  return names.find(n => {
    const m = turned(single(n)), ns = own(m);
    if (!ws.length || !ns.length || (side(w) && side(m) && side(w) !== side(m))) return false;
    return (ws.at(-1) === ns.at(-1) && ws.every(x => ns.includes(x))) || (ws.length === 1 && ns.length === 2 && ns[0] === ws[0] && /^(gas|bubbles?|ions?|cells?)$/.test(ns[1])) || ns.every(x => ws.includes(x));
  });
}

// The board step for a picture. The wanted parts are drawn as they are spoken of; everything else is there without a label.
// `said` holds the names to write on the board when the lesson is in another language.
export function toBoard(art, wanted, extra = {}, said = {}) {
  const names = partNames(art), picked = [], shown = new Map();
  for (const w of wanted) { const n = find(names, w); if (n && !picked.includes(n)) { picked.push(n); if (said[w]) shown.set(n, said[w]); } }
  const show = picked.length || wanted.length ? picked : names.slice(0, 12), side = new Map(), count = [0, 0];
  // Labels go to the nearer side. Those in the middle even things out.
  const tips = art.layers.filter(l => l.name).map(l => [l.name, l.tip.x]).sort((a, b) => (show.includes(b[0]) - show.includes(a[0])) || Math.abs(b[1] - 300) - Math.abs(a[1] - 300));
  for (const [n, x] of tips) { const right = Math.abs(x - 300) < 25 && count[0] !== count[1] ? count[1] < count[0] : x >= 300; count[+right]++; side.set(n, right ? 540 : 60); }
  const layer = (l, z) => ({ strokes: l.strokes, z });
  const goes = l => l.move !== undefined && { m: l.move }; // the label goes along
  const parts = show.map(n => {
    const z = art.layers.findIndex(l => l.name === n), t = art.layers[z].tip;
    return { name: shown.get(n) ?? n, ...(shown.has(n) && { was: n }), ...layer(art.layers[z], z), label: { x: side.get(n), y: t.y, tx: t.x, ty: t.y, ...goes(art.layers[z]) } };
  });
  const rest = art.layers.map((l, z) => ({ l, z })).filter(({ l }) => !show.includes(l.name)).map(({ l, z }) => ({ name: '', ...layer(l, z), ...(l.name && { was: l.name, label: { x: side.get(l.name), y: l.tip.y, tx: l.tip.x, ty: l.tip.y, ...goes(l) } }) }));
  return { type: 'drawing', ...extra, ...(art.moves && { moves: art.moves }), parts: [...parts, ...rest] };
}

// ---- The collection: checked drawings that come with the app, and those made on this computer.
const HERE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const FOLDERS = { drawings: path.join(HERE, 'drawings'), saved: path.join(HERE, '.drawings') };
// Words that say how a thing is shown, not which thing it is.
const VIEW = new Set('human interior internal cut open half cutaway view side front top back seen from viewed section cross vertical horizontal visible showing with and in its it part main typical basic whole full detailed labelled how work working structure simple adult'.split(' '));
// These ask for what lies within, which a picture of the outside does not show.
const WITHIN = /\b(inside|anatomy|interior|internal|cut open|cutaway|cross section)\b/i;
const bare = s => { const t = single(s).replace(/\b(cross section|cutaway)\b/g, ' ').split(' ').filter(w => w && !/^(the|an?|of|labelled|labeled|diagram|picture|photo|image|drawing|illustration|structure|anatomy|inside|simple)$/.test(w)).join(' '); return t || single(s); };
export class Collection {
  items = new Map();
  constructor(folders = FOLDERS) {
    this.folders = folders;
    for (const dir of [folders.saved, folders.drawings]) { // the checked ones win over the ones made here
      let files = [];
      try { files = readdirSync(dir).filter(f => f.endsWith('.svg')); } catch { continue; }
      for (const f of files) try { this.add(f.slice(0, -4), readFileSync(path.join(dir, f), 'utf8'), dir === folders.drawings); } catch (e) { console.error(`The drawing ${f} could not be read: ${e.message}`); }
    }
  }
  add(key, text, checked = false) {
    const art = readSvg(text), title = art.title.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
    if (!partNames(art).length) return null;
    const item = { ...art, points: art.points || 7, key, checked, title: title || key.replace(/-/g, ' '), names: [...new Set([key, title, ...art.also].map(bare).filter(Boolean))] };
    item.words = new Set([...item.names, ...partNames(art)].flatMap(n => single(n).split(' ')));
    this.items.set(key, item);
    return item;
  }
  // The full subject and the points are kept inside the file, so that they are still known after a restart.
  save(subject, text, points = 7) {
    const name = plain(subject), key = name.replace(/ /g, '-').slice(0, 60) + (name.length > 60 ? `-${createHash('sha256').update(name).digest('hex').slice(0, 6)}` : '');
    const old = this.items.get(key);
    if (!name || old?.checked || (old?.points ?? 0) > points) return null; // the better one stays
    const title = String(subject).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, ' ');
    const file = text.replace(/<svg\b[^<>]*>/i, tag => tag.replace(/\sdata-(title|also|points)\s*=\s*("[^"]*"|'[^']*')/gi, '').replace(/^<svg/i, `<svg data-title="${title}" data-points="${points}"`));
    const item = this.add(key, file);
    if (!item) return null;
    try { mkdirSync(this.folders.saved, { recursive: true }); writeFileSync(path.join(this.folders.saved, `${key}.svg`), file); } catch { /* it is still there until the app stops */ }
    return item;
  }
  list() { return [...this.items.values()].filter(i => i.checked).map(i => `${i.key}: ${partNames(i).join(', ')}`); }
  // In how many of the pictures there is a part of this name.
  sharing(name) { const n = single(name); let k = 0; for (const i of this.items.values()) if (partNames(i).some(p => single(p) === n)) k++; return k; }
  // The picture of a subject. Every word of its name must be asked for, and nothing else that would make it another thing:
  // the human heart is a heart, but the heart of a frog is not, and a beaver dam is no power station.
  match(subject, wanted = [], strict = false) {
    const asked = bare(subject), have = asked.split(' ');
    let best = null;
    const within = WITHIN.test(String(subject));
    for (const i of this.items.values()) for (const n of i.names) {
      if (within && i.view === 'outside' && !WITHIN.test([i.title, ...i.also].join(' '))) continue;
      const words = n.split(' '), same = n === asked || words.toSorted().join() === have.toSorted().join();
      if (!same && (strict || !words.every(w => have.includes(w)) || !have.every(w => words.includes(w) || VIEW.has(w) || (wanted.length && i.words.has(w))))) continue;
      const score = (same ? 100 : 0) + words.length + (i.checked ? 0.5 : 0);
      if (best && best.score >= score) continue;
      const hits = wanted.filter(w => find(partNames(i), w)).length;
      if (!wanted.length || hits >= wanted.length / 2) best = { i, score };
    }
    if (best || strict || wanted.length < 3 || / (of|in) (a|an|the) /i.test(String(subject))) return best?.i ?? null;
    // "Nephron filtration unit with blood vessels": the name comes first, and every wanted part is there.
    return [...this.items.values()].find(i => i.names.some(n => `${asked} `.startsWith(`${n} `)) && wanted.every(w => find(partNames(i), w))) ?? null;
  }
}

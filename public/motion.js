// How the parts of a picture move. Only numbers and one moment in time go in, and only a place, a turn and a strength come out,
// so the live board, a replay and a video show exactly the same movement. Nothing here touches the page.
// Moment 0 is always the picture as it was drawn.
export const times = ([a, b, c, d, e, f], [g, h, i, j, k, l]) => [a * g + c * h, b * g + d * h, a * i + c * j, b * i + d * j, a * k + c * l + e, b * k + d * l + f];
export const apply = (m, [x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const REST = [1, 0, 0, 1, 0, 0], shift = (x, y) => [1, 0, 0, 1, x, y];
const around = ([x, y], m) => times(times(shift(x, y), m), shift(-x, -y));
const spin = (at, r) => around(at, [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]);
const between = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// ---- What may be written in data-move. The numbers that must follow each kind of movement:
const KINDS = { turn: 2, swing: 2, slide: 2, pulse: 1, grow: 1, along: 0, flow: 0, show: 2, rod: 6, piston: 6 };
const WORDS = { every: 1, phase: 1, at: 2, by: 1, along: 2, during: 2, gap: 1, long: 1 };
export const MOVES = 24; // in one picture
const FASTEST = { turn: 2, swing: 1, slide: 1, pulse: 0.8, grow: 1.5, along: 2, show: 2, rod: 2, piston: 2, flow: 0.2 }; // seconds: calm, and never a flicker

// "turn 300 200 every 8" as data. Throws with the reason when it cannot be understood.
export function readMove(text, d) {
  const [kind, ...rest] = String(text).slice(0, 200).trim().split(/[\s,]+/), out = { do: kind };
  if (!Object.hasOwn(KINDS, kind)) throw new Error(`"${kind.slice(0, 20)}" is not a movement`);
  const take = n => { const v = rest.splice(0, n).map(x => (x === '' ? NaN : Number(x))); if (v.length < n || !v.every(Number.isFinite)) throw new Error(`${kind}: a number is missing`); return v; };
  const v = take(KINDS[kind]);
  if (kind === 'turn' || kind === 'swing') out.at = v;
  else if (kind === 'slide') out.by = v;
  else if (kind === 'pulse' || kind === 'grow') out.by = v[0];
  else if (kind === 'show') out.during = v;
  else if (kind === 'along') out.d = d;
  else if (v.length === 6) { out.at = v.slice(0, 2); out.pin = v.slice(2, 4); out.end = v.slice(4); }
  while (rest.length) {
    const w = rest.shift();
    if (w === 'back' || w === 'stay') out[w] = true;
    else if (w === 'link') out.link = rest.shift();
    else if (Object.hasOwn(WORDS, w)) { const n = take(WORDS[w]); out[w === 'along' ? 'line' : w] = n.length > 1 ? n : n[0]; }
    else throw new Error(`${kind}: "${w.slice(0, 20)}" is not known`);
  }
  if (kind === 'turn' && out.by !== undefined) throw new Error('turn goes all the way round; use swing for a part of it');
  return out;
}

// Only known fields with sensible numbers come through, whoever wrote them. Anything else gives null, and that part stays still.
const PATH = /^M[-\d. MLCZ]+$/;
export function cleanMove(raw, i = MOVES) {
  if (!raw || typeof raw !== 'object' || !Object.hasOwn(KINDS, raw.do)) return null;
  const kind = raw.do, num = v => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 3000 ? +v.toFixed(3) : null), point = v => (Array.isArray(v) && v.length === 2 && v.every(x => num(x) !== null) ? v.map(num) : null);
  const m = { do: kind };
  if (kind === 'flow') { m.gap = between(num(raw.gap) ?? 16, 6, 200); m.long = between(num(raw.long) ?? 0, 0, m.gap * 0.8); }
  m.every = +between(typeof raw.every === 'number' && Number.isFinite(raw.every) ? raw.every : kind === 'flow' ? 0.8 : 6, kind === 'flow' ? Math.max(FASTEST.flow, m.gap / 60) : FASTEST[kind], 3600).toFixed(3);
  if (['turn', 'swing', 'pulse', 'grow', 'along', 'rod', 'piston'].includes(kind) && !(m.at = point(raw.at))) return null;
  if (kind === 'slide' && !(m.by = point(raw.by))) return null;
  if (kind === 'swing') m.by = between(num(raw.by) ?? 20, -180, 180);
  if (kind === 'pulse') m.by = between(num(raw.by) ?? 1.06, 0.5, 1.6);
  if (kind === 'grow') m.by = between(num(raw.by) ?? 2, 0.05, 8);
  if (kind === 'along') { if (typeof raw.d !== 'string' || raw.d.length > 6000 || !PATH.test(raw.d)) return null; m.d = raw.d; if (!(measure(m.d).length > 1)) return null; }
  if (kind === 'rod' || kind === 'piston') {
    if (!(m.pin = point(raw.pin)) || !(m.end = point(raw.end))) return null;
    m.line = point(raw.line) ?? [m.end[0] - m.at[0], m.end[1] - m.at[1]];
    if (!linkage(m)) return null;
  }
  if (kind === 'show' || raw.during !== undefined) { const w = point(raw.during); if (!w || w[0] < 0 || w[1] > 1 || w[1] - w[0] < 0.05) return null; m.during = w; }
  if (raw.phase !== undefined) m.phase = (((num(raw.phase) ?? 0) % 1) + 1) % 1;
  if (raw.back === true) m.back = true;
  if (raw.stay === true) m.stay = true;
  if (typeof raw.link === 'string' && /^[\w-]{1,30}$/.test(raw.link)) m.link = raw.link;
  if (Number.isInteger(raw.in) && raw.in >= 0 && raw.in < i) m.in = raw.in; // only an earlier one, so there are no circles
  return m;
}
export const cleanMoves = list => (Array.isArray(list) ? list.slice(0, MOVES).map(cleanMove) : []);

// ---- Paths of M, L, C and Z as short straight pieces.
const known = new Map();
export function measure(d) {
  if (known.has(d)) return known.get(d);
  const pts = []; // x, y, way so far
  let x = 0, y = 0, sx = 0, sy = 0, way = 0, closed = false;
  const to = (X, Y, jump) => { if (!jump) way += Math.hypot(X - x, Y - y); x = X; y = Y; pts.push([x, y, way]); };
  for (const [, c, list] of String(d).matchAll(/([MLCZ])([^MLCZ]*)/g)) {
    const v = (list.match(/-?[\d.]+/g) ?? []).map(Number);
    if (pts.length > 4000) break;
    if (c === 'M') { to(v[0], v[1], true); sx = x; sy = y; closed = false; }
    else if (c === 'L') to(v[0], v[1]);
    else if (c === 'C') { const [a, b] = [x, y]; for (let i = 1; i <= 16; i++) { const t = i / 16, u = 1 - t; to(u ** 3 * a + 3 * u * u * t * v[0] + 3 * u * t * t * v[2] + t ** 3 * v[4], u ** 3 * b + 3 * u * u * t * v[1] + 3 * u * t * t * v[3] + t ** 3 * v[5]); } }
    else { to(sx, sy); closed = true; }
  }
  if (pts.length > 1 && Math.hypot(x - sx, y - sy) < 0.6) closed = true;
  const out = { pts, length: pts.every(p => p.every(Number.isFinite)) ? way : 0, closed };
  if (known.size > 200) known.clear();
  known.set(d, out);
  return out;
}
export function pointAt({ pts }, s) {
  let lo = 0, hi = pts.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (pts[mid][2] <= s) lo = mid; else hi = mid; }
  const [p, q] = [pts[lo], pts[hi]], k = q[2] > p[2] ? between((s - p[2]) / (q[2] - p[2]), 0, 1) : 0;
  return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
}
function nearest({ pts }, [x, y]) {
  let best = 0, least = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [p, q] = [pts[i - 1], pts[i]], l = q[2] - p[2];
    if (!(l > 0)) continue;
    const k = between(((x - p[0]) * (q[0] - p[0]) + (y - p[1]) * (q[1] - p[1])) / (l * l), 0, 1), far = Math.hypot(p[0] + (q[0] - p[0]) * k - x, p[1] + (q[1] - p[1]) * k - y);
    if (far < least) { least = far; best = p[2] + k * l; }
  }
  return best;
}

// ---- Crank, rod and piston. The crank pin goes round, the far end of the rod is held on a straight line, and the rod keeps its length.
// So the three stay joined at every moment, not only about. Gives null when such an engine could not turn.
function linkage({ at: [cx, cy], pin: [px, py], end: [wx, wy], line }) {
  const long = Math.hypot(...line), r = Math.hypot(px - cx, py - cy), L = Math.hypot(wx - px, wy - py);
  if (!(long > 0.01) || r < 1 || L < 1) return null;
  const ux = line[0] / long, uy = line[1] / long, off = Math.abs((cx - wx) * -uy + (cy - wy) * ux), from = Math.atan2(py - cy, px - cx), tilt = Math.atan2(wy - py, wx - px);
  if (off + r > L * 0.98) return null; // the rod is too short to let the crank past
  const side = (px - wx) * ux + (py - wy) * uy > 0 ? -1 : 1;
  return turn => {
    const X = cx + r * Math.cos(from + turn), Y = cy + r * Math.sin(from + turn), way = (X - wx) * ux + (Y - wy) * uy, away = (X - wx) * -uy + (Y - wy) * ux, s = way + side * Math.sqrt(L * L - away * away);
    return { pin: [X, Y], end: [wx + s * ux, wy + s * uy], s, ux, uy, tilt: Math.atan2(wy + s * uy - Y, wx + s * ux - X) - tilt };
  };
}

// ---- From data to movement: for each part a function from seconds to { m: matrix, a: strength }.
const part = x => x - Math.floor(x);
const wave = (u, [a, b] = [0, 1]) => { const x = part(u); return x <= a || x >= b ? 0 : (1 - Math.cos((x - a) / (b - a) * 2 * Math.PI)) / 2; }; // out and back, soft at both ends
const FAINT = 0.12; // what is hidden leaves a trace of chalk, so that a label never points at nothing
function mover(o) {
  const way = o.back ? -1 : 1, start = o.phase ?? 0, u = t => t / o.every;
  // As drawn at first, then slowly over to what the cycle asks for.
  const gently = (t, a) => Math.max(a, 1 - t / 0.6);
  const swell = t => wave(u(t) + start, o.during) - wave(start, o.during);
  if (o.do === 'turn') return t => ({ m: spin(o.at, way * 2 * Math.PI * u(t)), a: 1 });
  if (o.do === 'swing') return t => ({ m: spin(o.at, o.by * Math.PI / 180 * swell(t)), a: 1 });
  if (o.do === 'slide') return t => ({ m: shift(o.by[0] * swell(t), o.by[1] * swell(t)), a: 1 });
  if (o.do === 'pulse') return t => { const k = 1 + (o.by - 1) * swell(t); return { m: around(o.at, [k, 0, 0, k, 0, 0]), a: 1 }; };
  if (o.do === 'grow') return t => { const x = part(u(t) + start), k = (1 + (o.by - 1) * x) / (1 + (o.by - 1) * start); return { m: around(o.at, [k, 0, 0, k, 0, 0]), a: between(gently(t, Math.min(x / 0.1, (1 - x) / 0.4)), 0, 1) }; };
  if (o.do === 'along') {
    const p = measure(o.d), s0 = nearest(p, o.at), [x0, y0] = pointAt(p, s0);
    return t => { const x = part(s0 / p.length + way * u(t)), [X, Y] = pointAt(p, x * p.length); return { m: shift(X - x0, Y - y0), a: p.closed ? 1 : between(gently(t, Math.min(x, 1 - x) / 0.08), 0, 1) }; }; // an open path fades out at its end and begins again
  }
  if (o.do === 'show') { const [a, b] = o.during, soft = 0.05; return t => { const x = part(u(t) + start), into = Math.min((a <= 0 && b >= 1 ? 1 : part(x - a)) / soft, part(b - x) / soft); return { m: REST, a: between(gently(t, x > a && x < b ? into : 0), FAINT, 1) }; }; }
  if (o.do === 'rod' || o.do === 'piston') {
    const at = linkage(o);
    return t => { const g = at(way * 2 * Math.PI * u(t)); return { m: o.do === 'rod' ? times(shift(g.end[0] - o.end[0], g.end[1] - o.end[1]), spin(o.end, g.tilt)) : shift(g.s * g.ux, g.s * g.uy), a: 1 }; };
  }
  return () => ({ m: REST, a: 1 }); // a flow stays where it is: its dots run
}

// All movements of a picture. Parts that share `link`, or else the same time `every`, start together and so stay in step.
const LARGEST = 8; // growing things inside growing things do not fill the board
const NAMES = 1000; // from this number on it is a name that travels, not a movement
export function motion(moves) {
  const size = [], names = [];
  const list = moves.map((o, i) => { if (!o) return o; size[i] = (size[o.in] ?? 1) * (['grow', 'pulse'].includes(o.do) ? Math.max(1, o.by) : 1); return { ...o, set: o.link ?? `every ${o.every}`, pose: size[i] > LARGEST ? () => ({ m: REST, a: 1 }) : mover(o) }; });
  const chain = i => { const out = []; for (let o = list[i]; o; o = list[o.in]) out.unshift(o); return out; };
  // `clock(set)` gives the seconds this set has been moving for.
  const poseOf = (i, clock) => chain(i).reduce((s, o) => { const p = o.pose(clock(o.set)); return { m: times(s.m, p.m), a: s.a * p.a }; }, { m: REST, a: 1 });
  const gone = (n, clock) => { const { m, a } = poseOf(n.m, clock), [x, y] = apply(m, n.at); return { x: x - n.at[0], y: y - n.at[1], a }; };
  // A name goes along with its part, but is never turned. Where two names meet, the one that was written first fades until they have passed.
  const nameAt = (k, clock) => {
    const me = gone(names[k], clock), [x0, y0, x1, y1] = names[k].box;
    let clear = 1;
    for (const n of names.slice(k + 1)) {
      const on = Math.min(1, clock(list[n.m].set)); // not before it is written
      if (!on) continue;
      const o = gone(n, clock), wide = Math.min(x1 + me.x, n.box[2] + o.x) - Math.max(x0 + me.x, n.box[0] + o.x), high = Math.min(y1 + me.y, n.box[3] + o.y) - Math.max(y0 + me.y, n.box[1] + o.y);
      clear = Math.min(clear, 1 - on * o.a * between(Math.min((wide - 2) / 6, (high - 2) / 3), 0, 1));
    }
    return { m: shift(me.x, me.y), a: me.a * clear };
  };
  return {
    list, chain,
    pose: (i, clock) => (i >= NAMES ? nameAt(i - NAMES, clock) : poseOf(i, clock)),
    run: (i, clock, gap) => { const o = list[i]; return -(o.back ? -1 : 1) * part(clock(o.set) / o.every) * gap; }, // for the dots of a flow
    // A name written beside the part that movement m carries. `at` is the point it belongs to, `box` the room it takes, both as drawn.
    // Gives a number for `pose`. The order in which they come is the order in which they are written.
    name: (m, at, box) => NAMES - 1 + names.push({ m, at, box }),
  };
}

// ---- Names that travel. A long line from the edge to a part that goes round and round sweeps over the whole picture, and several cross each other.
// Such a part carries its name beside it instead. That holds for what goes along a path or circles about a point outside itself, not for
// what turns on the spot, goes to and fro, or fades away at the end of its path: there the name keeps still, and only the end of the line moves.
const FAR = 75;
export function travels(moves, m, at, box) {
  const way = moves.list[m] ? moves.chain(m) : [];
  if (!carries(way.at(-1)) || !way.some(o => o.do === 'along' || (o.do === 'turn' && (o.at[0] < box[0] || o.at[0] > box[2] || o.at[1] < box[1] || o.at[1] > box[3])))) return false;
  const long = Math.max(...way.map(o => o.every)), seen = [Infinity, Infinity, -Infinity, -Infinity];
  for (let k = 0; k < 48; k++) {
    const p = moves.pose(m, () => long * k / 48), [x, y] = apply(p.m, at);
    if (p.a < 0.5) return false;
    seen[0] = Math.min(seen[0], x); seen[1] = Math.min(seen[1], y); seen[2] = Math.max(seen[2], x); seen[3] = Math.max(seen[3], y);
  }
  return Math.hypot(seen[2] - seen[0], seen[3] - seen[1]) > FAR;
}
// The place beside each part where its name is least in the way over the first minutes: of other names, of other parts, and of the edge.
// It keeps that place, so the eye always finds it. `list`: { m, at, box: the part, w, h: the name }. `fixed`: boxes of things that stand still.
export function beside(moves, list, fixed = [], [W, H] = [600, 400]) {
  const when = Array.from({ length: 80 }, (_, k) => k * 2.3), over = (a, b) => { const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]); return w > 0 && h > 0 ? w * h : 0; };
  const go = list.map(o => when.map(t => { const [x, y] = apply(moves.pose(o.m, () => t).m, o.at); return [x - o.at[0], y - o.at[1]]; })), put = (b, [x, y]) => [b[0] + x, b[1] + y, b[2] + x, b[3] + y], done = [];
  for (const [i, { box: [x0, y0, x1, y1], w, h }] of list.entries()) {
    const x = (x0 + x1) / 2, y = (y0 + y1) / 2, a = (x1 - x0) / 2, b = (y1 - y0) / 2, dx = a * 0.75 + w / 2 + 1, dy = b * 0.75 + h / 2;
    const places = [[0, b + h / 2 + 1], [0, -b - h / 2 - 1], [a + w / 2 + 3, 0], [-a - w / 2 - 3, 0], [dx, dy], [-dx, dy], [dx, -dy], [-dx, -dy]].map(([p, q]) => [x + p - w / 2, y + q - h / 2, x + p + w / 2, y + q + h / 2]);
    let best = null, least = Infinity;
    for (const [n, place] of places.entries()) {
      let cost = n; // below is best, if nothing speaks against it
      for (let k = 0; k < when.length && cost < least; k++) {
        const here = put(place, go[i][k]), out = w * h - over(here, [0, 0, W, H]);
        let c = out * 6;
        for (const f of fixed) c += over(here, f);
        list.forEach((o, j) => { if (j !== i) c += over(here, put(o.box, go[j][k])); if (done[j]) c += 3 * over(here, put(done[j], go[j][k])); });
        cost += k ? c : c * 20; // prints show the picture at rest
      }
      if (cost < least) { least = cost; best = place; }
    }
    done.push(best);
  }
  return done;
}
// The box around the points of a path.
export function boxOf(paths) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const d of paths) for (const [x, y] of measure(d).pts) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); }
  return b;
}
// A closed round takes a whole number of dots, or there would be a gap at the seam.
// A line that goes on and on gets fewer dots, or painting them would never end. `most` is how many.
export const spacing = (o, d, most = 400) => { const p = measure(d), gap = Math.max(o.gap, p.length / Math.max(1, most)); return p.closed && p.length > gap ? p.length / Math.round(p.length / gap) : gap; };
// The label of a part that travels goes with it. What only beats, flows or fades stays where its label points.
export const carries = o => !!o && !o.stay && ['turn', 'swing', 'slide', 'along', 'rod', 'piston'].includes(o.do);
// Machines do not start with a jerk.
const EASE = 1.2;
export const ease = t => (t <= 0 ? 0 : t < EASE ? t * t / (2 * EASE) : t - EASE / 2);

// The movements in space and of the pendulum, checked against the facts and not only against the drawing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { apply, measure, motion } from '../public/motion.js';
import { Collection } from '../lib/illustrator.js';

const items = new Collection({ drawings: new URL('../drawings', import.meta.url).pathname, saved: '/nowhere' }).items;
const near = (a, b, by, why = '') => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) <= by, `${why} ${a} is not ${b}`);
const minus = (a, b) => [a[0] - b[0], a[1] - b[1]], long = v => Math.hypot(...v), RAD = Math.PI / 180;
const angle = v => (Math.atan2(-v[1], v[0]) / RAD + 360) % 360; // anticlockwise from the right, as on a map seen from the north
const apart = (a, b) => Math.abs((a - b + 540) % 360 - 180);
// A drawing with all its parts at one moment. `at` gives the points of a line as they lie then.
function open(key) {
  const art = items.get(key), m = motion(art.moves), layer = n => art.layers.find(l => l.name === n);
  const pose = (i, t) => (i === undefined ? [1, 0, 0, 1, 0, 0] : m.pose(i, () => t).m);
  const at = (s, t) => measure(s.d).pts.map(p => apply(pose(s.m, t), p));
  return { art, layer, pose, at, tip: (n, t) => apply(pose(layer(n).move, t), [layer(n).tip.x, layer(n).tip.y]) };
}
const middle = pts => [0, 1].map(i => (Math.min(...pts.map(p => p[i])) + Math.max(...pts.map(p => p[i]))) / 2);
const area = pts => Math.abs(pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;

test('the Moon goes anticlockwise, lit towards the Sun, and the ring is on what we see from Earth', () => {
  const { art, layer, at } = open('moon-phases'), every = 24, E = [272, 202], [disc, lit] = layer('Moon').strokes;
  const ring = art.layers.filter(l => !l.name).flatMap(l => l.strokes).find(s => s.m !== undefined && art.moves[s.m].do === 'along');
  const line = art.layers.filter(l => !l.name).flatMap(l => l.strokes).find(s => s.m !== undefined && art.moves[s.m].do === 'turn');
  assert.deepEqual([...new Set(art.moves.map(m => m.every))], [every]); // one month for all, so they stay in step
  for (let t = 0; t < every; t += 0.5) {
    const moon = middle(at(disc, t)), a = 360 * t / every;
    assert.ok(apart(angle(minus(moon, E)), a) < 0.6, `Moon at ${t} s`);
    assert.ok(Math.abs(long(minus(moon, E)) - 92) < 0.5);
    const sun = middle(at(lit, t)); // the light comes from the right
    assert.ok(sun[0] - moon[0] > 5 && Math.abs(sun[1] - moon[1]) < 0.2, `lit half at ${t} s`);
    assert.ok(apart(angle(minus(middle(at(ring, t)), E)), a) < 0.6, `ring at ${t} s`);
    assert.ok(apart(angle(minus(at(line, t).at(-1), E)), a) < 0.6, `line of sight at ${t} s`);
  }
  const names = ['new moon', 'waxing crescent', 'first quarter', 'waxing gibbous', 'full moon', 'waning gibbous', 'last quarter', 'waning crescent'];
  names.forEach((n, i) => {
    const t = every * i / 8, seen = layer(n).strokes, whole = seen[0], C = middle(at(whole, 0)), a = 45 * i * RAD;
    near(middle(at(ring, t)), C, 0.6, n);
    // The share of the disc that is lit is (1 - cos) / 2 of the angle from the Sun; in the north it grows from the right.
    const light = i === 4 ? whole : seen[1], share = i ? area(at(light, 0)) / area(at(whole, 0)) : 0;
    assert.ok(Math.abs(share - (1 - Math.cos(a)) / 2) < 0.01, `${n}: ${share}`);
    if (i % 4) assert.equal(Math.sign(middle(at(light, 0))[0] - C[0]), Math.sign(Math.sin(a)), n);
  });
});

test('the pendulum keeps the pace of a real one and its string', () => {
  const { layer, at, pose, tip } = open('simple-pendulum'), P = [262, 52], L = 226, T = 5, ball = layer('bob').strokes[0], cord = layer('string').strokes[0];
  const swing = t => { const v = minus(middle(at(ball, t)), P); return Math.atan2(v[0], v[1]); };
  // The real thing: angle'' = -(g/L) sin(angle), let go at 30 degrees and followed in small steps for one whole swing.
  const real = [], h = 1e-4;
  let a = 30 * RAD, w = 0;
  for (let i = 0, was = 0; ; i++) { real.push(a); was = w; w -= Math.sin(a) * h; a += w * h; if (was > 0 && w <= 0) break; }
  let quickest = [0, 0];
  for (let t = 0; t < T; t += 0.05) {
    const now = swing(t);
    assert.ok(Math.abs(now - real[Math.round(t / T * (real.length - 1))]) < 0.15 * RAD, `at ${t} s`);
    assert.ok(Math.abs(swing(T / 2 - t) + now) < 1e-3 && Math.abs(swing(T - t) - now) < 1e-3); // as far to the left as to the right, there as back
    const bob = middle(at(ball, t)), ends = at(cord, t);
    near(ends[0], P, 0.01, 'held'); near(ends.at(-1), bob, 0.1, 'joined');
    assert.ok(Math.abs(long(minus(bob, P)) - L) < 0.2);
    const speed = Math.abs(swing(t + 0.01) - swing(t - 0.01));
    if (speed > quickest[0]) quickest = [speed, now];
  }
  assert.ok(Math.abs(quickest[1]) < 1.5 * RAD); // quickest at the bottom
  assert.ok(Math.abs(swing(0.01) - swing(-0.01)) < quickest[0] / 100 && Math.abs(swing(T / 2 + 0.01) - swing(T / 2 - 0.01)) < quickest[0] / 100); // at rest at both ends
});

test('the forces on the bob are right at every moment', () => {
  const { layer, at, tip } = open('simple-pendulum'), P = [262, 52], ball = layer('bob').strokes[0], R = 22, up = layer('tension').strokes[0], down = layer('weight').strokes[0];
  const first = long(minus(at(up, 0).at(-1), at(up, 0)[0]));
  for (let t = 0; t < 5; t += 0.1) {
    const bob = middle(at(ball, t)), v = minus(bob, P), a = Math.atan2(v[0], v[1]), weight = at(down, t), pull = at(up, t);
    near(weight[0], bob, 0.1); near(pull[0], bob, 0.1);
    assert.ok(Math.abs(weight[1][0] - weight[0][0]) < 0.05 && weight[1][1] - weight[0][1] > 100); // straight down, always the same
    const p = minus(pull.at(-1), pull[0]);
    assert.ok(Math.abs(p[0] * v[1] - p[1] * v[0]) / long(p) / long(v) < 1e-3 && p[1] < 0); // along the string
    const real = (3 * Math.cos(a) - 2 * Math.cos(30 * RAD)) / Math.cos(30 * RAD); // tension = m g (3 cos a - 2 cos 30), against that at the end
    assert.ok(Math.abs(long(p) / first - real) < 0.01, `tension at ${t} s`);
    // What sticks out from behind the bob is the restoring force: on the side of the rest position, longest at the ends.
    const along = [-Math.cos(a), Math.sin(a)], out = at(layer('restoring force').strokes[1], t).map(q => minus(q, bob)), far = out.map(q => q[0] * along[0] + q[1] * along[1]);
    const side = Math.sign(a), ahead = Math.max(...far.map(x => x * side)) - R, behind = Math.max(...far.map(x => -x * side)) - R;
    const share = Math.sin(a) * side / 0.5;
    if (share > 0.05) { assert.ok(behind < 0.1, `nothing on the wrong side at ${t} s`); assert.ok(Math.abs(ahead - 33 * share) < 2.5, `force at ${t} s: ${ahead}`); }
    else assert.ok(ahead < 2 && behind < 2);
    near(tip('bob', t), bob, R);
  }
});

test('the Earth goes round with its axis always the same way, and the north has the right season', () => {
  const { layer, at, art, tip } = open('why-the-earth-has-seasons'), S = [300, 200], every = 32, [globe, night, arctic] = layer('Earth').strokes, [stick, pole] = layer('axis').strokes;
  assert.deepEqual([...new Set(art.moves.map(m => m.every))], [every]);
  // The height of the Sun over the north, from the picture: where the pole lies, towards the Sun or away from it.
  const lean = t => { const E = middle(at(globe, t)), n = minus(middle(at(pole, t)), E), s = minus(S, E); return (n[0] * s[0] + n[1] * s[1]) / long(s) / 26; };
  for (let t = 0; t < every; t += 0.5) {
    const E = middle(at(globe, t)), a = 180 + 360 * t / every;
    assert.ok(apart(angle(minus(E, S)), a) < 0.6 && Math.abs(long(minus(E, S)) - 108) < 0.5, `Earth at ${t} s`); // anticlockwise
    const s = at(stick, t), d = minus(s.at(-1), s[0]);
    assert.ok(apart(angle(d), 0) < 0.01); // the axis never turns
    assert.ok(apart(angle(minus(middle(at(pole, t)), E)), 0) < 0.6 && Math.abs(long(minus(middle(at(pole, t)), E)) / 26 - Math.sin(23.4 * RAD)) < 0.01);
    // The middle of the straight edge of the night is the middle of the Earth, and the night lies away from the Sun.
    const dark = at(night, t), [p, q] = [dark[0], dark.at(-2)], mean = dark.reduce((o, x) => [o[0] + x[0] / dark.length, o[1] + x[1] / dark.length], [0, 0]);
    near([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], E, 0.6, 'edge of the night'); assert.ok(apart(angle(minus(mean, E)), a) < 4, `night at ${t} s`);
  }
  for (const [n, k, high] of [['northern summer', 0, 0.397], ['northern autumn', 1, 0], ['northern winter', 2, -0.397], ['northern spring', 3, 0]]) { // sin 23.4 = 0.397
    const t = every * k / 4;
    assert.ok(Math.abs(lean(t) - high) < 0.01, n);
    assert.ok(apart(angle(minus(tip(n, 0), S)), angle(minus(middle(at(globe, t)), S))) < 10, `${n} is where the Earth is then`);
  }
  // Midsummer: the whole Arctic Circle has the Sun, and at midwinter none of it.
  for (const [t, sign] of [[0, 1], [every / 2, -1]]) { const E = middle(at(globe, t)); assert.ok(at(arctic, t).every(q => (q[0] - E[0]) * Math.sign(S[0] - E[0]) * sign > -0.3)); }
});

test('the orbit is found by its names, and the tree keeps its own', () => {
  const c = new Collection({ drawings: new URL('../drawings', import.meta.url).pathname, saved: '/nowhere' });
  for (const n of ['why the Earth has seasons', 'reason for the seasons', "Earth's axial tilt", "Earth's orbit around the Sun"]) assert.equal(c.match(n)?.key, 'why-the-earth-has-seasons', n);
  for (const n of ['seasons', 'four seasons', 'tree in four seasons']) assert.equal(c.match(n)?.key, 'four-seasons', n);
  assert.equal(c.match('moon phases', ['full moon', 'Moon'])?.key, 'moon-phases'); assert.equal(c.match('solar system')?.key, 'solar-system');
});

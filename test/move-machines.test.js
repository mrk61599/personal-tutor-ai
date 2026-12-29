import test from 'node:test';
import assert from 'node:assert/strict';
import { apply, measure, motion } from '../public/motion.js';
import { Collection, partNames } from '../lib/illustrator.js';

// The machines must move as real ones do. These tests read the drawings themselves, so a later change to one is checked too.
const collection = new Collection({ drawings: new URL('../drawings', import.meta.url).pathname, saved: '/nowhere' });
const near = (a, b, by, why) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) <= by, `${why}: ${a} is not ${b}`);
function machine(key) {
  const art = collection.items.get(key), m = motion(art.moves), part = n => art.layers.find(l => l.name === n), kind = (n, k) => part(n).strokes.filter(s => art.moves[s.m]?.do === k);
  return { art, m, part, kind, tip: n => [part(n).tip.x, part(n).tip.y], at: (i, t) => m.pose(i, () => t), ends: s => { const p = measure(s.d).pts; return [p[0].slice(0, 2), p.at(-1).slice(0, 2)]; } };
}
const middle = s => { const p = measure(s.d).pts, side = i => (Math.min(...p.map(q => q[i])) + Math.max(...p.map(q => q[i]))) / 2; return [side(0), side(1)]; };
// How far something has turned, in degrees, clockwise on the board.
const turned = ({ m }) => Math.atan2(m[1], m[0]) * 180 / Math.PI;

test('the parts keep their names', () => {
  for (const [k, names] of Object.entries({
    'electric-motor': ['magnets', 'magnetic field', 'axle', 'coil', 'current', 'turning force', 'commutator', 'brushes', 'battery'],
    'four-stroke-engine': ['intake port', 'intake valve', 'fuel and air', 'cylinder head', 'spark plug', 'exhaust valve', 'exhaust port', 'piston', 'connecting rod', 'crankshaft'],
    'wind-turbine': ['blades', 'hub', 'main shaft', 'gearbox', 'brake', 'generator', 'nacelle', 'tower'],
  })) { const a = collection.items.get(k); assert.deepEqual(a.faults, [], k); assert.ok(a.moves.every(Boolean), k); for (const n of names) assert.ok(partNames(a).includes(n), `${k}: ${n}`); }
});

test('motor: the coil turns the way the left-hand rule says', () => {
  const { art, part, kind, at, ends } = machine('electric-motor');
  // Right, up and towards us. Depth is drawn as a step up and a little to the right.
  const cross = ([a, b, c], [d, e, f]) => [b * f - c * e, c * d - a * f, a * e - b * d];
  const [n, s] = ['red', 'blue'].map(c => middle(part('magnets').strokes.find(k => k.solid === c))), field = [Math.sign(s[0] - n[0]), 0, 0];
  assert.equal(field[0], 1); // from north to south
  for (const a of part('magnetic field').strokes) { const [from, to] = measure(a.d).pts; assert.ok(to[0] > from[0]); }
  const sides = kind('current', 'flow').filter(k => art.moves[art.moves[k.m].in]?.do === 'along');
  assert.equal(sides.length, 2);
  const mid = (middle(sides[0])[0] + middle(sides[1])[0]) / 2;
  for (const w of sides) {
    const [from, to] = ends(w), away = to[1] < from[1], force = cross([0, 0, away ? -1 : 1], field), left = middle(w)[0] < mid;
    assert.equal(away, left); assert.equal(Math.sign(force[1]), left ? -1 : 1);
    for (let t = 0; t < 16; t += 0.1) assert.ok((mid - apply(at(w.m, t).m, middle(w))[0]) * (left ? 1 : -1) > -0.5); // the current never runs the other way on this side
    const wire = kind('coil', 'along').find(k => Math.abs(middle(k)[0] - middle(w)[0]) < 1), y = t => apply(at(wire.m, t).m, middle(wire))[1];
    assert.equal(y(0.3) > y(0), force[1] < 0); // it goes where it is pushed
  }
  for (const n of ['coil', 'commutator']) for (const k of kind(n, 'turn')) assert.ok(Math.abs(turned(at(k.m, 1)) + 45) < 0.01); // anticlockwise, together
  for (const n of ['brushes', 'magnets', 'battery', 'magnetic field']) assert.ok(part(n).strokes.every(k => k.m === undefined), n);
  // The current leaves the battery at plus, on the left, and comes back to minus.
  const wire = kind('current', 'flow').find(k => art.moves[k.m].in === undefined), [first] = ends(wire), battery = part('battery').strokes, plus = middle(battery.find(k => k.solid === 'orange'));
  assert.ok(Math.abs(first[0] - plus[0]) < 20 && Math.abs(first[1] - plus[1]) < 20);
});

test('motor: the coil stays in one piece, and the current changes over when it stands upright', () => {
  const { art, kind, at, ends } = machine('electric-motor'), bars = kind('coil', 'turn'), sides = kind('coil', 'along');
  for (let t = 0; t < 8; t += 0.25) {
    const corners = bars.flatMap(b => ends(b).map(p => apply(at(b.m, t).m, p)));
    for (const s of sides) for (const p of ends(s)) { const q = apply(at(s.m, t).m, p); assert.ok(corners.some(c => Math.hypot(c[0] - q[0], c[1] - q[1]) < 1), `open corner at ${t} s`); }
  }
  for (const k of kind('current', 'flow').filter(k => art.moves[k.m].in !== undefined)) {
    assert.ok(at(k.m, 1.99).a <= 0.13 && at(k.m, 2.01).a <= 0.13);
    if (art.moves[art.moves[k.m].in].do === 'along') assert.ok(at(k.m, 4).a > 0.99);
  }
});

// The share of the whole cycle: intake from 0, compression from 0.25, power from 0.5, exhaust from 0.75.
function engine() {
  const e = machine('four-stroke-engine'), crank = e.art.moves.find(o => o.do === 'turn' && Math.abs(o.at[0] - 300) < 1), rod = e.art.moves.findIndex(o => o.do === 'rod'), piston = e.art.moves.findIndex(o => o.do === 'piston'), { pin, end, at } = e.art.moves[rod];
  const cycle = 2 * crank.every, start = ((Math.atan2(pin[0] - at[0], at[1] - pin[1]) * 180 / Math.PI + 360) % 360) / 720;
  return { ...e, crank, rod, piston, pin, end, centre: at, cycle, when: c => (((c - start) % 1) + 1) % 1 * cycle };
}
// How far a valve is off its seat. The stem with the head on it is the filled part.
const lift = (e, n, c) => { const s = e.part(n).strokes.findLast(k => k.solid), o = e.art.moves[s.m], down = t => e.at(s.m, t).m[5], all = Array.from({ length: 200 }, (_, i) => down(i / 200 * e.cycle)); return Math.hypot(...o.by) * (down(e.when(c)) - Math.min(...all)) / o.by[1]; };

test('engine: piston, rod and crank stay joined, and the piston goes up and down twice', () => {
  const e = engine(), i = e.art.moves.indexOf(e.crank), high = c => apply(e.at(e.piston, e.when(c)).m, e.end)[1];
  for (let c = 0; c < 1; c += 0.02) { const t = e.when(c), p = apply(e.at(i, t).m, e.pin), r = e.at(e.rod, t).m; near(apply(r, e.pin), p, 0.05, 'pin'); near(apply(r, e.end), apply(e.at(e.piston, t).m, e.end), 0.05, 'piston'); }
  assert.equal(e.crank.back, undefined); // clockwise, as its arrow shows
  assert.ok(high(0.24) > high(0.01) && high(0.26) > high(0.49) && high(0.74) > high(0.51) && high(0.76) > high(0.99)); // down, up, down, up
  assert.ok(Math.abs(high(0) - high(0.5)) < 0.1 && Math.abs(high(0.25) - high(0) - 72) < 0.5);
});

test('engine: the valves open in their own strokes and never touch the piston', () => {
  const e = engine(), low = n => { const s = e.part(n).strokes.findLast(k => k.solid && measure(k.d).pts.length > 5); return t => Math.max(...measure(s.d).pts.map(p => apply(e.at(s.m, t).m, p)[1])); };
  assert.ok(lift(e, 'intake valve', 0.13) > 9 && lift(e, 'exhaust valve', 0.87) > 9);
  for (let c = 0.28; c < 0.99; c += 0.02) assert.ok(lift(e, 'intake valve', c) < 0.1, `intake at ${c}`);
  for (let c = 0.01; c < 0.72; c += 0.02) assert.ok(lift(e, 'exhaust valve', c) < 0.1, `exhaust at ${c}`);
  const crown = Math.min(...e.part('piston').strokes.filter(k => k.solid === 'yellow').flatMap(k => measure(k.d).pts.map(p => p[1])));
  for (let c = 0; c < 1; c += 0.01) { const t = e.when(c), top = crown + e.at(e.piston, t).m[5]; for (const n of ['intake valve', 'exhaust valve']) assert.ok(low(n)(t) < top - 0.5, `${n} hits the piston at ${c}`); }
});

test('engine: the camshaft turns at half the speed, and each cam stays on its valve', () => {
  const e = engine(), cams = e.part('camshaft').strokes.filter(k => k.solid === 'purple');
  assert.equal(cams.length, 2);
  for (const [i, n] of ['intake valve', 'exhaust valve'].entries()) {
    const o = e.art.moves[cams[i].m], stem = e.part(n).strokes.findLast(k => k.solid && measure(k.d).pts.length <= 6), tops = measure(stem.d).pts, top = tops.reduce((a, b) => (Math.hypot(a[0] - o.at[0], a[1] - o.at[1]) < Math.hypot(b[0] - o.at[0], b[1] - o.at[1]) ? a : b)).slice(0, 2);
    assert.equal(o.every, 2 * e.crank.every); assert.equal(o.back, undefined); assert.equal(o.link, e.crank.link);
    for (let c = 0; c < 1; c += 0.02) {
      const t = e.when(c), p = apply(e.at(stem.m, t).m, top), a = Math.atan2(p[1] - o.at[1], p[0] - o.at[0]), rim = measure(cams[i].d).pts.map(q => apply(e.at(cams[i].m, t).m, q)).map(q => [Math.hypot(q[0] - o.at[0], q[1] - o.at[1]), Math.abs(((Math.atan2(q[1] - o.at[1], q[0] - o.at[0]) - a + 9 * Math.PI) % (2 * Math.PI)) - Math.PI)]).sort((x, y) => x[1] - y[1])[0][0];
      assert.ok(Math.abs(rim - Math.hypot(p[0] - o.at[0], p[1] - o.at[1])) < 1.2, `${n} at ${c}: a gap below the cam`);
    }
  }
});

test('engine: one spark in each cycle, just before the top of the compression stroke', () => {
  const e = engine(), star = e.kind('spark plug', 'slide')[0], out = c => apply(e.at(star.m, e.when(c)).m, middle(star))[1], all = Array.from({ length: 200 }, (_, i) => i / 200), rest = middle(star)[1];
  const best = all.reduce((a, b) => (out(b) > out(a) ? b : a));
  assert.ok(best > 0.47 && best <= 0.5, `spark at ${best}`);
  for (const c of all) if (c < 0.44 || c > 0.55) assert.ok(Math.abs(out(c) - rest) < 0.1);
  // What burns is there in the power stroke, fresh mixture before it.
  const gas = c => e.part('fuel and air').strokes.find(k => k.solid === c).m, strong = (c, k) => e.at(gas(c), e.when(k)).a;
  for (const k of [0.15, 0.3, 0.4]) assert.ok(strong('blue', k) > 0.9 && strong('orange', k) < 0.2);
  assert.ok(strong('orange', 0.6) > 0.9 && strong('blue', 0.6) < 0.2 && strong('grey', 0.85) > 0.9 && strong('orange', 0.85) < 0.2);
});

test('wind turbine: the gears mesh, and the generator turns faster by the count of the teeth', () => {
  const { art, part, kind, at, m } = machine('wind-turbine'), [big, small] = ['orange', 'yellow'].map(c => part('gearbox').strokes.find(k => k.solid === c)), move = k => art.moves[k.m];
  const teeth = k => { const [x, y] = move(k).at, r = measure(k.d).pts.map(p => Math.hypot(p[0] - x, p[1] - y)), mid = (Math.min(...r) + Math.max(...r)) / 2; return r.filter((v, i) => i && v > mid && r[i - 1] < mid).length; };
  const ratio = move(big).every / move(small).every;
  assert.equal(teeth(big) / teeth(small), ratio); assert.ok(ratio > 1);
  assert.ok(!move(big).back && move(small).back); // two wheels that touch turn opposite ways
  assert.equal(new Set(m.list.map(o => o.set)).size, 1);
  for (const n of ['blades', 'hub']) assert.ok(kind(n, 'turn').every(k => move(k).every === move(big).every && !move(k).back), n); // clockwise, seen from the wind
  for (const n of ['brake', 'generator']) assert.ok(kind(n, 'turn').every(k => move(k).every === move(small).every && move(k).back), n);
  // Where the wheels touch, a tooth of one is never inside a tooth of the other.
  const [a, b] = [move(big).at, move(small).at], way = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI, step = k => 360 / teeth(k);
  for (let t = 0; t < 12; t += 0.17) {
    const one = (((way - turned(at(big.m, t))) / step(big)) % 1 + 1) % 1, two = (((way + 180 - turned(at(small.m, t))) / step(small)) % 1 + 1) % 1; // 0: a tooth, 0.5: a gap
    const off = (((one + two - 0.5) % 1) + 1) % 1;
    assert.ok(Math.min(off, 1 - off) < 0.03, `out of mesh at ${t} s`);
  }
});

test('wind turbine: electricity runs from the generator down the tower', () => {
  const { art, kind, tip, ends } = machine('wind-turbine'), line = kind('cable', 'flow')[0], [from, to] = ends(line);
  assert.equal(art.moves[line.m].back, undefined);
  assert.ok(Math.abs(from[0] - tip('generator')[0]) < 40 && to[1] - from[1] > 150);
  for (const w of kind('wind', 'flow')) { const p = measure(w.d).pts; assert.ok(p[1][0] > p[0][0]); } // the wind meets the rotor first
});

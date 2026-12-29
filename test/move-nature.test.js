import test from 'node:test';
import assert from 'node:assert/strict';
import { apply, measure, motion, pointAt, spacing } from '../public/motion.js';
import { Collection, partNames } from '../lib/illustrator.js';

// The facts behind the water cycle, the dam and the bicycle, read from the drawings themselves.
const collection = new Collection({ drawings: new URL('../drawings', import.meta.url).pathname, saved: '/nowhere' });
const load = key => {
  const art = collection.items.get(key), moves = motion(art.moves), layer = n => art.layers.find(l => l.name === n);
  const flows = n => layer(n).strokes.filter(s => art.moves[s.m]?.do === 'flow').flatMap(s => s.d.match(/M[^M]+/g).map(d => ({ m: s.m, d }))).map(s => { const o = art.moves[s.m], gap = spacing(o, s.d), way = measure(s.d); return { ...o, gap, way, from: way.pts[0], to: way.pts.at(-1), speed: gap / o.every }; });
  return { art, moves, layer, flows, of: (n, kind) => layer(n).strokes.map(s => s.m).filter((m, i, all) => art.moves[m]?.do === kind && all.indexOf(m) === i), pose: (m, t) => moves.pose(m, () => t) };
};
const about = (a, b, by, why) => assert.ok(Math.abs(a - b) <= by, `${why ?? ''}: ${a} is not ${b}`);

test('every part that lessons ask for is still there, and every movement is understood', () => {
  const parts = {
    'water-cycle': ['Sun', 'mountains', 'river', 'trees', 'ocean', 'evaporation', 'condensation', 'wind', 'rain and snow', 'groundwater'],
    'hydroelectric-dam': ['reservoir', 'dam wall', 'penstock', 'power house', 'turbine', 'shaft', 'generator', 'river', 'power lines'],
    bicycle: ['wheels', 'frame', 'front fork', 'saddle', 'handlebars', 'rear gears', 'chainring', 'chain', 'pedals', 'brakes'],
  };
  for (const [key, names] of Object.entries(parts)) {
    const { art } = load(key);
    assert.deepEqual(partNames(art).sort(), names.sort()); assert.deepEqual(art.faults, []); assert.ok(art.moves.every(Boolean));
  }
});

test('water cycle: up from the sea, over to the land, down, and back to the sea', () => {
  const { art, flows, of, pose } = load('water-cycle');
  for (const f of flows('evaporation')) { assert.ok(!f.back); assert.ok(f.to[1] < f.from[1] - 50); }
  for (const m of of('condensation', 'along')) { // clouds go one way, from the sea to the land
    const o = art.moves[m], { pts } = measure(o.d);
    assert.ok(!o.back); assert.ok(pts[0][0] < 260 && pts.at(-1)[0] > 380);
  }
  const rain = flows('rain and snow'), [river] = flows('river'), ground = flows('groundwater');
  assert.ok(rain.length > 3 && rain.every(f => !f.back && f.to[1] > f.from[1] + 30));
  const [soak, under] = [ground.filter(f => f.from[0] - f.to[0] < 10), ground.find(f => f.from[0] - f.to[0] > 100)];
  assert.ok(soak.length === 2 && soak.every(f => f.to[1] > f.from[1])); // it sinks into the ground
  for (const f of [river, under]) { assert.ok(!f.back); assert.ok(f.to[0] < 275 && f.to[0] < f.from[0]); assert.ok(f.to[1] > f.from[1]); }
  const snow = of('rain and snow', 'along').map(m => { const o = art.moves[m], a = apply(pose(m, 0.5).m, o.at); assert.ok(a[1] > o.at[1]); return measure(o.d).length / o.every; });
  assert.ok(rain[0].speed > river.speed && river.speed > 3 * under.speed); // under the ground is by far the slowest
  assert.ok(Math.max(...snow) < rain[0].speed / 3);
});

test('dam: water runs down through the turbine and out below, and slower than it came', () => {
  const { flows, layer } = load('hydroelectric-dam'), [pipe] = flows('penstock'), [out] = flows('river'), into = flows('turbine'), axis = layer('shaft').tip.x;
  assert.ok(pipe.from[0] < 200 && pipe.to[0] > 300 && pipe.to[1] > pipe.from[1] + 50 && !pipe.back);
  for (const f of into) assert.ok(Math.abs(f.to[0] - axis) < Math.abs(f.from[0] - axis)); // into the wheel from around it
  assert.ok(Math.abs(out.from[0] - axis) < 15 && out.from[1] > into[0].from[1] && out.to[0] > 450 && !out.back); // and out from under it
  assert.ok(out.speed < pipe.speed);
  assert.equal(into[0].speed, pipe.speed);
  const [power] = flows('power lines');
  assert.ok(power.from[0] < 430 && power.to[0] > 480 && !power.back); // from the generator, away
});

test('dam: turbine and generator turn as one piece, the way the arrow shows', () => {
  const { art, of, pose, layer } = load('hydroelectric-dam');
  // Each blade and pole goes round an upright shaft: seen from the side, across in front and back behind, as a cosine.
  const places = (n, t) => { const l = layer(n); return l.strokes.filter(s => art.moves[s.m]?.do === 'show').map(s => { const { m, a } = pose(s.m, t), b = s.d.match(/-?[\d.]+/g).map(Number), xs = b.filter((_, i) => !(i % 2)); return { x: apply(m, [(Math.min(...xs) + Math.max(...xs)) / 2, 0])[0] - 366, a }; }); };
  const wide = n => Math.abs(art.moves[of(n, 'show')[0]] && art.moves[art.moves[of(n, 'show')[0]].in].by[0]) / 2;
  const [T, G] = [wide('turbine'), wide('generator')];
  for (let t = 0; t < 8; t += 0.37) {
    const a = places('turbine', t), b = places('generator', t);
    assert.equal(a.length, 4); assert.equal(b.length, 4);
    a.forEach((p, i) => about(p.x / T, b[i].x / G, 0.02, 'one angle'));
    const sum = a.reduce((s, p) => s + p.x, 0); about(sum, 0, 0.6, 'evenly round the shaft');
    if (t < 1) continue;
    const later = places('turbine', t + 0.05);
    a.forEach((p, i) => { if (p.a > 0.9) assert.ok(later[i].x > p.x, 'in front it goes to the right'); });
    assert.ok(a.filter(p => p.a > 0.9).length <= 2); // what is behind the shaft is faint
  }
});

test('bicycle: the wheels turn twice for each turn of the pedals, forward and alike', () => {
  const { art, of, pose, layer } = load('bicycle'), turn = n => of(n, 'turn').map(m => art.moves[m]);
  const [rear, front] = turn('wheels'), [ring] = turn('chainring'), [cog] = turn('rear gears');
  assert.deepEqual([rear.at, front.at].map(p => p[0]), [188, 412]);
  assert.equal(rear.every, front.every); assert.equal(cog.every, rear.every);
  for (const o of [rear, front, ring, cog]) assert.ok(!o.back); // the handlebars are on the right, so forward is clockwise
  const teeth = n => Math.max(...layer(n).strokes.map(s => (s.d.match(/M/g) ?? []).length));
  assert.deepEqual([teeth('chainring'), teeth('rear gears')], [28, 14]);
  about(ring.every / cog.every, teeth('chainring') / teeth('rear gears'), 1e-9, 'the gear ratio');
  const rect = of('pedals', 'turn').find(m => art.moves[m].back), at = art.moves[rect].at;
  for (const t of [1, 3.3, 7]) { // pedals stay level and go round with the chainring
    const { m } = pose(rect, t), p = apply(m, at), q = apply(m, [at[0] + 10, at[1]]), c = apply(pose(of('chainring', 'turn')[0], t).m, at);
    about(q[1], p[1], 0.01, 'level'); about(p[0], c[0], 0.01); about(p[1], c[1], 0.01);
  }
  const all = new Set(art.moves.map(o => o.link)); assert.deepEqual([...all], ['ride']); // all start together
});

test('bicycle: the chain keeps pace with both gears, and the road with the wheels', () => {
  const { art, flows, of, pose, layer } = load('bicycle'), [chain] = flows('chain'), [ring] = of('chainring', 'turn').map(m => art.moves[m]);
  about(chain.way.length / chain.gap, 48, 0.01, 'whole links');
  about(chain.gap / chain.every * ring.every, 28 * chain.gap, 0.01, 'one link for each tooth');
  assert.ok(!chain.back);
  const x = s => pointAt(chain.way, s); // the upper run is pulled towards the pedals
  assert.ok(x(30)[0] > x(0)[0] && x(0)[1] < 280);
  assert.ok(x(chain.gap * 28)[1] > 280 && x(chain.gap * 28 + 5)[0] < x(chain.gap * 28)[0]);
  // The bicycle stays in its place: only the marks of the road pass, as fast as the rims go round.
  const road = art.layers[0].strokes.filter(s => art.moves[s.m]?.do === 'along').map(s => s.m), rim = 2 * Math.PI * 79.5 / art.moves[of('wheels', 'turn')[0]].every;
  assert.equal(road.length, 4);
  for (const m of road) { const o = art.moves[m]; about(measure(o.d).length / o.every, rim, 0.2, 'no slip'); const { pts } = measure(o.d); assert.ok(pts[0][0] > pts.at(-1)[0]); }
  for (const n of ['frame', 'saddle', 'handlebars', 'front fork', 'brakes']) assert.ok(layer(n).strokes.every(s => s.m === undefined), n);
  assert.ok(pose(road[0], 0.5).m[4] < 0);
});

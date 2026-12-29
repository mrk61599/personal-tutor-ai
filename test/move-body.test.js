import test from 'node:test';
import assert from 'node:assert/strict';
import { apply, measure, motion } from '../public/motion.js';
import { Collection } from '../lib/illustrator.js';

const collection = new Collection({ drawings: new URL('../drawings', import.meta.url).pathname, saved: '/nowhere' });
const read = key => {
  const art = collection.items.get(key), moves = motion(art.moves), layer = n => art.layers.find(l => l.name === n);
  return { art, moves, layer, pose: (i, t) => moves.pose(i, () => t), size: (n, t) => moves.pose(layer(n).move, () => t).m[0] };
};
const ends = s => { const p = measure(s.d).pts; return [p[0], p.at(-1)]; };
const chain = (art, i) => { const out = []; for (let o = art.moves[i]; o; o = art.moves[o.in]) out.push(o); return out; };
// Seconds at which something is so, in one later cycle, when the first fading-in is over.
const when = (every, is) => Array.from({ length: 200 }, (_, i) => every * (1 + i / 200)).filter(is).map(t => t - every);

const heart = () => {
  const h = read('heart'), leaves = h.layer('valves').strokes.filter(s => s.m !== undefined).map(s => ({ ...s, ends: ends(s) }));
  // How far apart the two free ends of a valve are at moment t.
  const gap = ([a, b]) => t => { const [p, q] = [a, b].map(s => apply(h.pose(s.m, t).m, s.ends[1])); return Math.hypot(p[0] - q[0], p[1] - q[1]); };
  const flows = h.art.layers.flatMap(l => l.strokes).filter(s => h.art.moves[s.m]?.do === 'flow'), gated = flows.filter(s => chain(h.art, s.m).some(o => o.do === 'show'));
  // Blood that starts above the valves fills, blood that starts below them leaves.
  return { ...h, leaves, inflow: [gap(leaves.slice(0, 2)), gap(leaves.slice(2, 4))], outflow: [gap(leaves.slice(4, 6)), gap(leaves.slice(6, 8))], flows, fills: gated.find(s => ends(s)[0][1] < 215 && ends(s)[0][1] > 200), leaving: gated.find(s => ends(s)[0][1] > 280) };
};

test('heart: the atria squeeze first, then the ventricles, left and right together', () => {
  const h = heart(), least = n => when(3, () => true).reduce((a, t) => (h.size(n, t) < h.size(n, a) ? t : a));
  assert.ok(least('right atrium') < least('right ventricle') - 0.8);
  for (const [a, b] of [['right atrium', 'left atrium'], ['right ventricle', 'left ventricle']]) for (let t = 0; t < 3; t += 0.1) assert.ok(Math.abs(h.size(a, t) - h.size(b, t)) < 1e-6);
  for (const n of ['right atrium', 'left atrium', 'right ventricle', 'left ventricle']) assert.ok(h.size(n, least(n)) < 0.88, n); // easy to see
  for (let t = 0; t < 3; t += 0.05) assert.ok(h.size('right atrium', t) > 0.99 || h.size('right ventricle', t) > 0.99, 'never both at once');
});

test('heart: the valves let the blood through one way only', () => {
  const h = heart();
  assert.equal(h.leaves.length, 8);
  const squeezes = t => h.size('right ventricle', t + 0.03) < h.size('right ventricle', t - 0.03) - 0.004;
  const relaxes = t => h.size('right ventricle', t - 0.03) < h.size('right ventricle', t + 0.03) - 0.004;
  for (const t of when(3, squeezes)) for (const g of h.inflow) assert.ok(g(t) < 7, `inflow valve shut at ${t}: ${g(t)}`);
  for (const t of when(3, relaxes)) for (const g of h.outflow) assert.ok(g(t) < 7, `outflow valve shut at ${t}: ${g(t)}`);
  for (let t = 0; t < 3; t += 0.02) assert.ok(Math.max(...h.inflow.map(g => g(t))) < 9 || Math.max(...h.outflow.map(g => g(t))) < 4, `both open at ${t}`);
  for (const g of h.inflow) { assert.ok(g(0.36) > 20); assert.ok(g(2.6) > 20); } // open while the atria squeeze and while the ventricles fill
  for (const g of h.outflow) assert.ok(g(1.2) > 14);
});

test('heart: blood runs only through an open valve, from the atria down and out by the arteries', () => {
  const h = heart(), seen = (s, t) => h.pose(s.m, t).a > 0.5;
  assert.ok(ends(h.fills)[1][1] > 270); // down into the ventricle
  assert.ok(ends(h.leaving)[1][1] < 200); // and up out of it
  for (const t of when(3, x => seen(h.fills, x))) assert.ok(h.inflow[0](t) > 6, `filling at ${t}`);
  for (const t of when(3, x => seen(h.leaving, x))) assert.ok(h.outflow[0](t) > 3 && h.inflow[0](t) < 7, `leaving at ${t}`);
  assert.ok(h.flows.every(s => !h.art.moves[s.m].back));
});

test('lungs: they grow while the diaphragm goes down and air comes in, then all of it the other way', () => {
  const l = read('lungs'), half = l.layer('diaphragm').strokes.filter(s => s.color), air = l.layer('air').strokes;
  const middle = (s, t) => { const p = ends(s)[0]; return apply(l.pose(s.m, t).m, p); }; // the two halves meet here
  const inward = air.filter(s => l.art.moves[s.m].do === 'flow' && !l.art.moves[s.m].back), outward = air.filter(s => l.art.moves[s.m].do === 'flow' && l.art.moves[s.m].back);
  assert.equal(half.length, 2); assert.ok(inward.length && inward.length === outward.length);
  for (const s of [...inward, ...outward]) assert.ok(ends(s)[0][1] < ends(s)[1][1]); // drawn from the mouth down
  for (let t = 5.1; t < 10; t += 0.1) {
    const more = l.size('left lung', t + 0.02) - l.size('left lung', t - 0.02), down = middle(half[0], t + 0.02)[1] - middle(half[0], t - 0.02)[1];
    for (const n of ['right lung', 'bronchi', 'bronchioles', 'alveoli']) assert.ok(Math.abs(l.size(n, t) - l.size('left lung', t)) < 1e-6, n);
    assert.ok(Math.hypot(middle(half[0], t)[0] - middle(half[1], t)[0], middle(half[0], t)[1] - middle(half[1], t)[1]) < 6); // still one muscle
    if (Math.abs(more) < 1e-4) continue;
    assert.equal(more > 0, down > 0, `at ${t}`);
    for (const s of more > 0 ? outward : inward) assert.ok(l.pose(s.m, t).a < 0.2);
  }
  assert.ok(l.pose(inward[0].m, 6.25).a > 0.9); assert.ok(l.pose(outward[0].m, 8.75).a > 0.9);
  assert.ok(middle(half[0], 2.5)[1] - middle(half[0], 0)[1] > 15); assert.ok(l.size('left lung', 2.5) > 1.07);
});

test('neuron: the signal goes from the dendrites to the endings, and from gap to gap', () => {
  const n = read('neuron'), mid = s => { const p = measure(s.d).pts; return [Math.min(...p.map(q => q[0])), Math.max(...p.map(q => q[0]))].reduce((a, b) => (a + b) / 2); };
  // Each stage: the middle of its time, and where on the drawing it is.
  const stages = new Map();
  for (const s of n.layer('signal').strokes) {
    const [top] = chain(n.art, s.m).slice(-1), k = n.art.moves.indexOf(top), at = stages.get(k) ?? { time: (top.during[0] + top.during[1]) / 2, xs: [], solid: false };
    at.xs.push(mid(s)); at.solid ||= s.solid === 'orange'; stages.set(k, at);
    assert.equal(top.do, 'show');
  }
  const order = [...stages.values()].sort((a, b) => a.time - b.time).map(s => ({ ...s, x: s.xs.reduce((a, b) => a + b) / s.xs.length }));
  order.reduce((a, b) => { assert.ok(b.x > a.x - 1, `${a.x} then ${b.x}`); return b; });
  const gaps = order.filter(s => s.solid), sheath = n.layer('myelin sheath').strokes.filter(s => s.solid).map(s => { const p = measure(s.d).pts.map(q => q[0]); return [Math.min(...p), Math.max(...p)]; });
  assert.equal(gaps.length, 5); assert.equal(sheath.length, 4);
  for (const g of gaps) assert.ok(sheath.every(([a, b]) => g.xs[0] < a || g.xs[0] > b), 'only in a gap, never under the sheath');
  // In the dendrites the dots come from the tips to the cell body; in the endings they go away from the axon.
  const flows = n.layer('signal').strokes.filter(s => n.art.moves[s.m].do === 'flow'), body = n.layer('cell body').tip;
  const goes = s => { const [a, b] = ends(s); return n.art.moves[s.m].back ? [b, a] : [a, b]; }, far = p => Math.hypot(p[0] - 206, p[1] - 194);
  assert.ok(body);
  for (const s of flows) { const [a, b] = goes(s); if (mid(s) > 400) assert.ok(far(b) > far(a)); else if (far(ends(s)[1]) > 65) assert.ok(far(b) < far(a)); else assert.ok(b[0] > a[0]); }
});

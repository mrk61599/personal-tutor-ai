import test from 'node:test';
import assert from 'node:assert/strict';
import { apply, beside, boxOf, cleanMoves, measure, motion, MOVES, spacing, travels } from '../public/motion.js';
import { Collection, readSvg, toBoard, partNames } from '../lib/illustrator.js';
import { cleanStep } from '../public/parse.js';

const at = t => () => t, ring = (x, y, r) => `M${x + r} ${y}L${x} ${y + r}L${x - r} ${y}L${x} ${y - r}Z`;
const collection = new Collection({ drawings: new URL('../drawings', import.meta.url).pathname, saved: '/nowhere' });

test('only what goes far round and round carries its name along', () => {
  const m = motion(cleanMoves([
    { do: 'along', at: [200, 100], d: ring(100, 100, 100), every: 9 }, { do: 'along', at: [5, 0], d: 'M0 0L300 0', every: 9 }, // round; open, so it fades at the end
    { do: 'turn', at: [100, 100] }, { do: 'slide', by: [200, 0] }, { do: 'along', at: [110, 100], d: ring(100, 100, 10) }, { do: 'turn', at: [100, 100], stay: true }]));
  const small = [190, 90, 210, 110];
  assert.equal(travels(m, 0, [200, 100], small), true);
  assert.equal(travels(m, 1, [5, 0], [0, -5, 10, 5]), false);
  assert.equal(travels(m, 2, [200, 100], small), true); // a moon
  assert.equal(travels(m, 2, [200, 100], [95, 95, 210, 105]), false); // a blade, fixed at its middle
  assert.equal(travels(m, 3, [200, 100], small), false);
  assert.equal(travels(m, 4, [110, 100], [105, 95, 115, 105]), false); // hardly goes anywhere
  assert.equal(travels(m, 5, [200, 100], small), false);
  assert.equal(travels(m, undefined, [0, 0], small), false); assert.equal(travels(m, 99, [0, 0], small), false);
});

test('a name goes with its part, is never turned, and gives way where two meet', () => {
  const m = motion(cleanMoves([{ do: 'turn', at: [300, 200], every: 8 }, { do: 'turn', at: [300, 200], every: 4 }]));
  const a = m.name(0, [400, 200], [380, 210, 420, 226]), b = m.name(1, [400, 200], [380, 210, 420, 226]);
  const p = m.pose(a, at(2)); // a quarter of the way
  assert.deepEqual(p.m.slice(0, 4), [1, 0, 0, 1]); assert.ok(Math.hypot(p.m[4] + 100, p.m[5] - 100) < 1e-6); assert.equal(p.a, 1);
  assert.equal(m.pose(a, at(0)).a, 1); // both at rest: the newer one may not be there yet
  assert.equal(m.pose(a, at(8)).a, 0); assert.equal(m.pose(b, at(8)).a, 1); // together again: the newer name stays
  assert.equal(m.pose(a, set => (set === 'every 8' ? 8 : 0)).a, 1); // the other one is not written yet
});

test('names of the planets keep out of each other’s way at rest and nearly always later', () => {
  const art = collection.items.get('solar-system'), m = motion(art.moves), list = art.layers.filter(l => l.move !== undefined).map(l => ({ m: l.move, at: [l.tip.x, l.tip.y], box: boxOf(l.strokes.map(s => s.d)), w: l.name.length * 8, h: 17 }));
  assert.equal(list.length, 8); assert.ok(list.every(o => travels(m, o.m, o.at, o.box)));
  const places = beside(m, list), meet = (a, b) => Math.min(a[2], b[2]) > Math.max(a[0], b[0]) && Math.min(a[3], b[3]) > Math.max(a[1], b[1]);
  places.forEach((p, i) => { assert.ok(p[0] >= 0 && p[1] >= 0 && p[2] <= 600 && p[3] <= 400); places.slice(i + 1).forEach(q => assert.ok(!meet(p, q))); });
  assert.deepEqual(beside(m, list), places); // the same place every time
  const ids = list.map((o, i) => m.name(o.m, o.at, places[i]));
  let faint = 0, all = 0;
  for (let t = 1; t < 180; t++) for (const i of ids) { all++; if (m.pose(i, at(t)).a < 0.5) faint++; }
  assert.ok(faint / all < 0.06, `${faint} of ${all}`);
});

test('things inside things stay within bounds, and endless lines get fewer dots', () => {
  const nested = cleanMoves(Array.from({ length: MOVES }, (_, i) => ({ do: 'grow', at: [300, 200], by: 8, every: 2, ...(i && { in: i - 1 }) }))), m = motion(nested);
  for (let t = 0; t < 4; t += 0.13) assert.ok(Math.abs(m.pose(MOVES - 1, at(t)).m[0]) <= 8);
  const zig = 'M0 0' + Array.from({ length: 300 }, (_, i) => `L${i % 2 * 2900} ${i}`).join('');
  assert.ok(measure(zig).length / spacing({ gap: 6 }, zig) <= 401);
  assert.equal(spacing({ gap: 16 }, 'M0 0L900 0'), 16); assert.ok(Number.isFinite(spacing({ gap: 6 }, zig, -5)));
});

test('a picture full of odd movements is read quickly and safely', () => {
  const g = (more, i) => `<g id="p${i}" ${more}><circle cx="300" cy="200" r="9" fill="red"/></g>`;
  const svg = `<svg>${['transform="scale(0)" data-move="turn 1 1"', 'transform="matrix(1e9 0 0 1e9 0 0)" data-move="slide 5 5"', 'transform="rotate(NaN) skewX(90)" data-move="swing 1 2 by 1e99"', 'data-move="along" data-path="M0 0L1e308 1e308"', 'data-move="along" data-path="M5 5A1e308 1 0 0 0 9 9Z"', 'data-move="turn 300 200 link __proto__"', 'data-move="turn 300 200 link &quot;&gt;&lt;img/onerror=alert(1)&gt;"', `data-move="along" data-path="M${'1 '.repeat(9900)}"`].map(g).join('')}`;
  const t = performance.now(), art = readSvg(svg), board = cleanStep({ say: 'x', board: toBoard(art, partNames(art), { subject: 'x', key: 'x' }) }).board;
  assert.ok(performance.now() - t < 500); assert.equal(partNames(art).length, 8);
  assert.ok(!JSON.stringify(board.moves).includes('img'));
  const m = motion(board.moves);
  board.moves.forEach((o, i) => { if (o) for (const s of [0, 1.7, 1e6]) { const p = m.pose(i, at(s)); assert.ok(apply(p.m, [300, 200]).every(Number.isFinite)); assert.ok(p.a >= 0 && p.a <= 1); } });
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { apply, carries, cleanMove, cleanMoves, ease, measure, motion, MOVES, pointAt, readMove, spacing } from '../public/motion.js';
import { Collection, partNames, readSvg, toBoard } from '../lib/illustrator.js';
import { cleanLesson, cleanStep, slim } from '../public/parse.js';

const near = (a, b, by = 0.05) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) <= by, `${a} is not ${b}`);
const at = t => () => t;
const inSvg = (g, more = '') => `<svg viewBox="0 0 600 400">${g}<rect x="100" y="0" width="400" height="390" fill="none" stroke="grey"/>${more}</svg>`;
const collection = new Collection({ drawings: new URL('../drawings', import.meta.url).pathname, saved: '/nowhere' });

test('every movement begins with the picture as it was drawn', () => {
  const d = measure('M100 100L200 100L200 200L100 200Z').length && 'M100 100L200 100L200 200L100 200Z';
  const all = cleanMoves([{ do: 'turn', at: [1, 2] }, { do: 'swing', at: [3, 4], phase: 0.3 }, { do: 'slide', by: [5, 6], phase: 0.4 }, { do: 'slide', by: [5, 6], phase: 0.4, during: [0.3, 0.8] }, { do: 'pulse', at: [1, 1], by: 1.2, phase: 0.2 },
    { do: 'grow', at: [9, 9], by: 3, phase: 0.5 }, { do: 'along', at: [150, 90], d }, { do: 'show', during: [0.5, 0.7] }, { do: 'rod', at: [100, 100], pin: [90, 80], end: [20, 100] }, { do: 'piston', at: [100, 100], pin: [90, 80], end: [20, 100] }, { do: 'flow' }]);
  assert.ok(all.every(Boolean));
  const m = motion(all);
  all.forEach((o, i) => { const p = m.pose(i, at(0)); near(apply(p.m, [37, 41]), [37, 41], 1e-6); assert.equal(p.a, 1, o.do); });
});

test('crank, rod and piston stay joined at every moment', () => {
  const link = 'rod 432 233.5 420.5 217.1 367 233.5 along 1 0 every 8', C = [432, 233.5], P = [420.5, 217.1], W = [367, 233.5], L = Math.hypot(P[0] - W[0], P[1] - W[1]);
  for (const back of ['', ' back']) {
    const m = motion([cleanMove(readMove('turn 432 233.5 every 8' + back)), cleanMove(readMove(link + back)), cleanMove(readMove(link.replace('rod', 'piston') + back))]), ways = [];
    for (let t = 0; t < 8; t += 0.1) {
      const pin = apply(m.pose(0, at(t)).m, P), rod = m.pose(1, at(t)).m, end = apply(rod, W);
      near(apply(rod, P), pin, 0.01); // on the crank
      near(apply(m.pose(2, at(t)).m, W), end, 0.01); // on the piston
      assert.ok(Math.abs(end[1] - W[1]) < 0.01); // straight on
      assert.ok(Math.abs(Math.hypot(pin[0] - end[0], pin[1] - end[1]) - L) < 0.01);
      near(apply(m.pose(0, at(t)).m, C), C, 0.01);
      ways.push(end[0]);
    }
    assert.ok(Math.abs(Math.max(...ways) - Math.min(...ways) - 2 * Math.hypot(11.5, 16.4)) < 0.2); // the stroke is twice the crank
  }
  assert.equal(cleanMove({ do: 'rod', at: [0, 0], pin: [50, 0], end: [80, 0], line: [1, 0] }), null); // a rod too short to get past
});

test('turning, paths and dots go the way they are told', () => {
  const m = motion(cleanMoves([{ do: 'turn', at: [0, 0], every: 8 }, { do: 'turn', at: [0, 0], every: 8, back: true }, { do: 'along', at: [0, 0], d: 'M0 0L100 0L100 100L0 100Z', every: 4 }, { do: 'flow', gap: 20, every: 1 }]));
  near(apply(m.pose(0, at(2)).m, [10, 0]), [0, 10]); // clockwise on the board
  near(apply(m.pose(1, at(2)).m, [10, 0]), [0, -10]);
  near(apply(m.pose(2, at(1)).m, [0, 0]), [100, 0]); near(apply(m.pose(2, at(4)).m, [0, 0]), [0, 0]);
  assert.equal(m.run(3, at(0.25), 20), -5); // the dash pattern moves forward along the line
  const loop = 'M0 0L100 0L100 100L0 100Z', gap = spacing({ gap: 33 }, loop);
  assert.ok(Math.abs(400 / gap - Math.round(400 / gap)) < 1e-9); // no seam
  near(pointAt(measure(loop), 150), [100, 50]);
  assert.equal(ease(-1), 0); assert.ok(ease(0.1) < 0.01); assert.ok(Math.abs(ease(10) - ease(9) - 1) < 1e-9);
});

test('parts with the same time or link are one set', () => {
  const m = motion(cleanMoves([{ do: 'turn', at: [0, 0], every: 8 }, { do: 'slide', by: [1, 1], every: 8 }, { do: 'slide', by: [1, 1], every: 16, link: 'engine' }]));
  assert.equal(m.list[0].set, m.list[1].set); assert.equal(m.list[2].set, 'engine');
});

test('bad and hostile movement leaves the part still, and never throws or slows', () => {
  for (const bad of ['spin 1 2', 'turn 1', 'turn a b', 'turn 1 2 every', 'turn 1 2 every Infinity', 'slide 1 2 wobble', 'constructor 1 2', '__proto__', '', 'rod 1 2 3']) assert.throws(() => readMove(bad), Error, bad);
  for (const bad of [null, 5, 'turn', {}, { do: 'constructor' }, { do: 'turn' }, { do: 'turn', at: [1, NaN] }, { do: 'turn', at: [1e9, 1] }, { do: 'turn', at: ['1', '2'] }, { do: 'slide', by: 'x' }, { do: 'along', at: [0, 0], d: 'M0 0' }, { do: 'along', at: [0, 0], d: 'url(javascript:1)' },
    { do: 'along', at: [0, 0], d: 'M0 0L' + '1 '.repeat(9000) }, { do: 'show', during: [0.9, 0.1] }, { do: 'rod', at: [0, 0], pin: [0, 0], end: [5, 5] }]) assert.equal(cleanMove(bad), null, JSON.stringify(bad)?.slice(0, 80));
  const fast = cleanMove({ do: 'turn', at: [1, 1], every: 0.0001, onload: 'x' });
  assert.equal(fast.every, 2); assert.equal(fast.onload, undefined);
  assert.equal(cleanMoves(Array(500).fill({ do: 'turn', at: [1, 1] })).length, MOVES);
  assert.equal(cleanMove({ do: 'turn', at: [1, 1], in: 5 }, 5).in, undefined); // never inside itself
  const svg = inSvg('<g id="wheel" data-move="turn 200 200 every 5 &lt;script&gt;"><circle cx="200" cy="200" r="40" stroke="white"/></g><g id="gear" data-move="turn 9e99 1"><circle cx="300" cy="200" r="40" stroke="white"/></g>');
  const art = readSvg(svg);
  assert.equal(art.moves, undefined); assert.equal(art.faults.length, 2); assert.deepEqual(partNames(art), ['wheel', 'gear']);
  const many = inSvg(Array.from({ length: 60 }, (_, i) => `<g data-move="turn 200 200"><circle cx="200" cy="200" r="${i + 5}" stroke="white"/></g>`).join(''));
  assert.equal(readSvg(many).moves.length, MOVES);
});

test('movement keeps its place when a picture is moved, mirrored or made smaller', () => {
  const art = readSvg(inSvg('<g id="wheel" transform="translate(300 100) scale(-1 1)"><g data-move="turn 50 0 every 8"><circle cx="50" cy="0" r="20" stroke="white"/></g></g>'));
  assert.deepEqual(art.moves[0].at, [250, 100]); assert.equal(art.moves[0].back, true); // clockwise in a mirror
  const wide = readSvg('<svg><g id="wheel" data-move="turn 500 200 every 8"><circle cx="500" cy="200" r="100" stroke="white"/></g><g id="box"><rect x="0" y="100" width="100" height="100" stroke="white"/></g></svg>');
  const { box } = { box: wide.layers[0].strokes[0].d.match(/-?[\d.]+/g).map(Number) }, xs = box.filter((_, i) => !(i % 2));
  assert.ok(Math.abs((Math.min(...xs) + Math.max(...xs)) / 2 - wide.moves[0].at[0]) < 0.2);
});

test('movement reaches the board, and only what passes the checks', () => {
  const art = collection.items.get('steam-engine'), board = toBoard(art, ['piston', 'flywheel'], { subject: 'x', key: 'steam-engine' }), clean = cleanStep({ say: 'x', board }).board;
  assert.deepEqual(clean.moves, board.moves);
  assert.ok(clean.parts[0].strokes.every(s => clean.moves[s.m].do === 'piston'));
  assert.equal(clean.moves[clean.parts[0].label.m].do, 'piston'); assert.ok(carries(clean.moves[clean.parts[0].label.m]));
  assert.equal(carries(clean.moves[clean.parts[1].label.m]), false); // the wheel turns under its label
  assert.equal(slim(clean).moves, undefined);
  const l = cleanLesson({ topic: 't', history: [{ role: 'tutor', steps: [{ say: 'x', board: { ...board, moves: [{ do: 'turn', at: ['<img>', 1] }] } }] }] }).history[0].steps[0].board;
  assert.equal(l.moves, undefined); assert.ok(l.parts.every(p => p.strokes.every(s => s.m === undefined)));
});

test('all movements in the drawings folder are understood', () => {
  for (const i of collection.items.values()) assert.deepEqual(i.faults, [], i.key);
  for (const k of ['steam-engine', 'heart', 'solar-system', 'battery-switch-lamp-circuit']) assert.ok(collection.items.get(k).moves, k);
});

test('the planets keep their true pace and all go the same way', () => {
  const art = collection.items.get('solar-system'), years = { Mercury: 0.241, Venus: 0.615, Earth: 1, Mars: 1.881, Jupiter: 11.86, Saturn: 29.46, Uranus: 84.01, Neptune: 164.8 }, moves = motion(art.moves);
  const of = n => art.layers.find(l => l.name === n).strokes[0].m, earth = art.moves[of('Earth')].every;
  for (const [n, y] of Object.entries(years)) {
    const o = art.moves[of(n)], p = apply(moves.pose(of(n), at(o.every / 50)).m, o.at);
    assert.ok(Math.abs(o.every / earth / y - 1) < 0.02, n);
    assert.ok((o.at[0] - 300) * (p[1] - 200) - (o.at[1] - 200) * (p[0] - 300) < 0, `${n} goes anticlockwise`);
  }
});

test('current leaves the positive terminal and electrons go against it', () => {
  const art = collection.items.get('battery-switch-lamp-circuit'), tip = n => art.layers.find(l => l.name === n).tip, moves = motion(art.moves);
  const line = art.layers.find(l => l.name === 'current').strokes.find(s => art.moves[s.m]?.do === 'flow'), way = measure(line.d).pts;
  assert.ok(Math.hypot(way[0][0] - tip('positive terminal').x, way[0][1] - tip('positive terminal').y) < 15);
  assert.ok(Math.hypot(way.at(-1)[0] - tip('negative terminal').x, way.at(-1)[1] - tip('negative terminal').y) < 15);
  assert.equal(art.moves[line.m].back, undefined);
  art.moves.forEach((o, i) => { if (o.do !== 'along') return; const [x, y] = o.at, up = apply(moves.pose(i, at(0.5)).m, o.at)[1] < y; assert.equal(up, x > 300); }); // up on the side where the current comes down
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanLesson, cleanRecap, cleanStep, firstObject, ObjectStream } from '../public/parse.js';
import { compile, evaluate, pretty } from '../public/expr.js';
import { htmlToText, isPrivate, pickRelevant } from '../lib/source.js';

test('formulas follow the usual rules', () => {
  const at = (s, x) => compile(s)(x);
  assert.equal(at('2x^2 - 3x + 1', 2), 3);
  assert.equal(at('-x^2', 3), -9);
  assert.equal(at('2^3^2', 0), 512);
  assert.equal(at('2^-1', 0), 0.5);
  assert.equal(at('3(x+1)(x-1)', 2), 9);
  assert.equal(at('|x|', -4), 4);
  assert.equal(at('y = x² + 1', 2), 5);
  assert.equal(at('6/2*3', 0), 9);
  assert.ok(Math.abs(at('sin(pi/2) + ln(e)', 0) - 2) < 1e-12);
  assert.ok(Math.abs(at('e^x', 1) - Math.E) < 1e-12);
  assert.ok(Math.abs(at('2 exp(x)', 0) - 2) < 1e-12);
  assert.ok(Math.abs(at('x sin(x)', 2) - 2 * Math.sin(2)) < 1e-12);
  assert.equal(pretty(evaluate('(9-1)/(3-1)')), '4');
  assert.equal(pretty(evaluate('0.1+0.2')), '0.3');
  for (const bad of ['alert(1)', '2 +', '(x', 'x)', '', 'constructor']) assert.throws(() => compile(bad), bad);
  assert.throws(() => evaluate('2x'));
});

test('steps are found in messy streams, split anywhere', () => {
  const text = 'Sure!\n```json\n{"say":"a } brace","board":{"type":"text","text":"x"}}\n{"say":"two",}\n```';
  for (const size of [1, 3, 1000]) {
    const p = new ObjectStream(), out = [];
    for (let i = 0; i < text.length; i += size) out.push(...p.push(text.slice(i, i + size)));
    assert.deepEqual(out.map(o => o.say), ['a } brace', 'two']);
  }
});

test('single LaTeX backslashes survive', () => {
  const o = firstObject(String.raw`{"lines":["\frac{1}{2}","\times \theta","\neq \beta","\\sqrt{2}","\rightarrow","\left( \{"],"t":"a\nThen"}`);
  assert.deepEqual(o.lines, ['\\frac{1}{2}', '\\times \\theta', '\\neq \\beta', '\\sqrt{2}', '\\rightarrow', '\\left( \\{']);
  assert.equal(o.t, 'a\nThen');
});

test('bad board data is dropped or bounded', () => {
  assert.equal(cleanStep(null), null);
  assert.equal(cleanStep({ say: '' }), null);
  assert.equal(cleanStep({ say: 'hi', board: { type: 'constructor' } }).board, undefined);
  assert.equal(cleanStep({ say: 'hi', board: { type: 'graph', functions: [] } }).board, undefined);
  const g = cleanStep({ board: { type: 'graph', functions: ['x^2'], xmin: 9, xmax: 1 } }).board;
  assert.deepEqual([g.xmin, g.xmax], [-5, 5]);
  const d = cleanStep({ board: { type: 'diagram', nodes: ['A', 'B'], edges: [{ from: 'A', to: 'B' }, { from: 'A', to: 'Z' }] } }).board;
  assert.equal(d.edges.length, 1);
  assert.equal(cleanStep({ say: 'x', board: { type: 'punnett', parent1: 'Bb', parent2: 'Tt' } }).board, undefined);
  assert.ok(cleanStep({ board: { type: 'molecule', smiles: 'CC(=O)Oc1ccccc1C(=O)O' } }).board);
  assert.equal(cleanStep({ say: 'x', board: { type: 'molecule', smiles: '<svg>' } }).board, undefined);
});

test('quiz questions need a valid answer', () => {
  const q = a => ({ question: 'q', options: ['a', 'b'], answer: a, why: '' });
  assert.equal(cleanRecap({ notes: ['n'], quiz: [q(0), q(2), q(-1), q(null)] }).quiz.length, 1);
  assert.equal(cleanRecap({}), null);
});

test('shared lesson files are filtered', () => {
  assert.equal(cleanLesson({}), null);
  const l = cleanLesson({ topic: 't', mode: 'x', evil: 1, history: [{ role: 'tutor', steps: [{ say: 'a', evil: 1 }] }, null] });
  assert.deepEqual(l.history[0].steps, [{ say: 'a' }]);
  assert.equal(l.mode, 'topic');
  assert.equal(l.evil, undefined);
});

test('private addresses are refused', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.1.1', '169.254.169.254', '172.20.0.1', '0.0.0.0', '::1', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '2002:7f00:1::', 'nonsense']) assert.equal(isPrivate(ip), true, ip);
  for (const ip of ['8.8.8.8', '172.32.0.1', '2606:4700::1111']) assert.equal(isPrivate(ip), false, ip);
});

test('long material keeps the relevant part and fits', () => {
  const text = 'filler words here. '.repeat(800) + 'Photosynthesis happens in chloroplasts. ' + 'other stuff again. '.repeat(800);
  const out = pickRelevant(text, 'explain photosynthesis', 4000);
  assert.ok(out.length <= 4000 && out.includes('chloroplasts'));
});

test('html becomes text', () => {
  const r = htmlToText('<title>A &amp; B</title><nav>menu</nav><p>One&nbsp;&#50;</p><script>bad()</script><p>&lt;b&gt;</p>');
  assert.equal(r.title, 'A & B');
  assert.match(r.text, /One 2\n<b>/);
  assert.doesNotMatch(r.text, /bad|menu/);
});

test('steps inside a wrapper arrive one by one', () => {
  const p = new ObjectStream();
  assert.deepEqual(p.push('{ "steps": [ {"say":"a","board":{"type":"list","items":["x"]}}, {"say"').map(o => o.say), ['a']);
  assert.deepEqual(p.push(':"b"} ] }').map(o => o.say), ['b']);
});

test('drawing follows the marks in the speech', async () => {
  const { schedule, unmark, pauses } = await import('../public/timing.js');
  assert.equal(unmark('Draw the wall {1}, then the core {2} inside.'), 'Draw the wall, then the core inside.');
  const p = schedule('{1}One two three. {3}Four five six.', 4, 10, []);
  assert.equal(p[0].at, 0);
  assert.ok(p[1].at > 0 && p[1].at < p[2].at && Math.abs(p[2].at - 5) < 0.6 && p[3].at > p[2].at && p[3].at < 10);
  // A real pause at 6 to 7 seconds pulls the second sentence to 7.
  assert.ok(Math.abs(schedule('{1}One two three. {2}Four five six.', 2, 10, [[6, 7]])[1].at - 7) < 0.4);
  const a = new Float32Array(24000).fill(0.5); a.fill(0, 9600, 14400);
  const q = pauses(a, 24000);
  assert.equal(q.length, 1);
  assert.ok(Math.abs(q[0][0] - 0.4) < 0.02 && Math.abs(q[0][1] - 0.6) < 0.02);
});

test('freehand paths cannot carry markup', () => {
  const b = cleanStep({ board: { type: 'drawing', subject: 'x', parts: ['core', { name: 'wall', strokes: [{ d: 'M0 0 C1 2 3 4 5 6Z', color: 'red' }, { d: 'M0 0"><script>' }, { d: 'url(#x)' }], label: { x: 9999, y: 5 } }] } }).board;
  assert.deepEqual(b.parts[0], { name: 'core', strokes: [] });
  assert.equal(b.parts[1].strokes.length, 1);
  assert.equal(b.parts[1].strokes[0].color, 'chalk');
  assert.equal(b.parts[1].label.x, 600);
  assert.equal(cleanStep({ say: 'x', board: { type: 'triangle', a: 1, b: 2, c: 9 } }).board, undefined);
});

test('ready pictures keep the order the tutor asked for, and hold only plain paths', async () => {
  const { ART, fromSet } = await import('../public/art.js');
  for (const k of Object.keys(ART)) for (const p of fromSet(k).parts) for (const s of p.strokes) assert.match(s.d, /^[Mm][\d\s.,+\-eMmLlHhVvCcSsQqTtAaZz]+$/, `${k}: ${p.name}`);
  const b = cleanStep({ board: { type: 'drawing', ready: 'heart', parts: ['Left ventricle', 'aorta'] } }).board;
  assert.deepEqual(b.parts.map(p => p.name), ['left ventricle', 'aorta']);
  assert.equal(b.parts.flatMap(p => p.strokes).length, fromSet('heart').parts.flatMap(p => p.strokes).length);
  assert.equal(cleanStep({ board: { type: 'drawing', subject: 'a volcano cross-section', parts: ['magma chamber', 'vent'] } }).board.ready, 'volcano');
  assert.equal(cleanStep({ board: { type: 'drawing', subject: 'a steam engine', parts: ['boiler', 'piston'] } }).board.ready, undefined);
});

test('Explain it is a lecture; homework stops to ask', async () => {
  const { turnPrompt } = await import('../lib/prompts.js');
  const make = (mode, titled) => turnPrompt({ mode, topic: 'x', level: 'y', language: 'English', notes: '', source: '', history: [], titled })[0].content;
  assert.match(make('topic'), /keeps going by itself/);
  assert.doesNotMatch(make('topic'), /stop with a real question/);
  assert.match(make('homework'), /stop with a real question/);
  assert.match(make('topic', false), /no title is on the board yet/);
});

test('a note with bare LaTeX gets its dollar signs', () => {
  assert.equal(cleanStep({ board: { type: 'text', text: 'Efficiency = \\frac{a}{b}' } }).board.text, 'Efficiency = $\\frac{a}{b}$');
  assert.equal(cleanStep({ board: { type: 'text', text: 'Plain $x$ note' } }).board.text, 'Plain $x$ note');
});

test('LaTeX never reaches the voice or plain labels', () => {
  assert.equal(cleanStep({ say: 'Current is $I = Q / t$, in amperes.' }).say, 'Current is I equals Q over t, in amperes.');
  assert.equal(cleanStep({ say: 'Now {1} it is \\frac{a}{b} of 6 \\Omega.' }).say, 'Now {1} it is a over b of 6 ohms.');
  assert.equal(cleanStep({ say: 'Nothing to change {1} here.' }).say, 'Nothing to change {1} here.');
  assert.equal(cleanStep({ board: { type: 'calc', expr: '4+2', unit: '\\Omega' } }).board.unit, 'Ω');
  assert.equal(cleanStep({ board: { type: 'key', text: 'V = \\mathcal{E} - Ir accounts for energy lost.' } }).board.text, 'V = $\\mathcal{E}$ - Ir accounts for energy lost.');
});

test('numbers become pictures', () => {
  const seen = b => cleanStep({ board: b }).board.seen?.map(f => `${f.n}/${f.d}`);
  assert.deepEqual(seen({ type: 'text', text: 'One slice is 1/10' }), ['1/10']);
  assert.deepEqual(seen({ type: 'math', lines: ['\\frac{1}{2} + \\frac{1}{4}'] }), ['1/2', '1/4']);
  assert.equal(seen({ type: 'text', text: 'On 12/10/2020, at 60 km/h, x1/2' }), undefined);
  assert.equal(cleanStep({ say: 'x', board: { type: 'count', a: 10, op: '/', b: 3 } }).board, undefined);
  assert.equal(cleanStep({ board: { type: 'count', a: 12, op: '÷', b: 3 } }).board.op, '/');
  assert.deepEqual(cleanStep({ board: { type: 'balance', left: ['x', 3], right: ['7'] } }).board.left, ['x', '3']);
  assert.equal(cleanStep({ board: { type: 'fraction', items: [{ n: 1, d: 10 }], note: '\\frac{1}{10}' } }).board.note, '$\\frac{1}{10}$');
});

test('icons are found by name, never by a loose tag', async () => {
  const { chooseIcon, findIcon, iconPaths } = await import('../lib/icons.js');
  assert.equal(chooseIcon('The First Estate (Clergy)|crown'), 'crown');
  assert.equal(chooseIcon('Right: To Lungs|cloud'), 'lungs');
  for (const w of ['factory', 'trucks', 'water', 'king', 'tree', 'crowd', 'pizza', 'battery', 'money', 'elephant', 'cow', 'bird']) assert.ok(iconPaths(findIcon(w)).length, w);
  assert.equal(findIcon('qwxyz'), null);
  assert.doesNotMatch(findIcon('pipe') ?? '', /bong/);
  assert.doesNotMatch(findIcon('bar') ?? '', /chart/);
  assert.equal(findIcon('To Body'), 'man');
  assert.equal(findIcon('honey stomach (nectar)'), 'stomach');
});

test('pictures: only safe data is kept, and the model gets no pixels', async () => {
  const { slim } = await import('../public/parse.js');
  const ok = cleanStep({ board: { type: 'photo', search: 'Waterfall', img: 'data:image/jpeg;base64,AAAA', credit: 'A, CC BY', page: 'https://commons.wikimedia.org/wiki/File:X' } }).board;
  assert.equal(ok.img, 'data:image/jpeg;base64,AAAA');
  assert.equal(slim(ok).img, undefined);
  const bad = cleanStep({ board: { type: 'photo', search: 'x', img: 'https://evil.example/a.png', page: 'javascript:alert(1)' } }).board;
  assert.equal(bad.img, undefined);
  assert.equal(cleanStep({ board: { type: 'icons', items: [{ icon: 'car', strokes: ['<script>', 'M0 0L1 1'] }] } }).board.items[0].strokes.length, 1);
});

test('a picture must match what was asked for', async () => {
  const { match } = await import('../public/pictures.js');
  assert.equal(match('steam engine', 'Steam engine'), 1);
  assert.equal(match('waterfall', 'Milk'), 0);
  assert.equal(match('honey bee anatomy', 'File:HoneyBeeAnatomy.svg'), 1);
  assert.ok(match('digestive system diagram', 'File:Digestive system diagram en.svg') === 1);
});

test('pictures of people are left out, body and machine diagrams are not', async () => {
  const { showsPeople } = await import('../public/pictures.js');
  assert.ok(showsPeople('File:Portrait of a king.jpg'));
  assert.ok(showsPeople('File:Trench 1914.svg', 'Riflemen|World War I'));
  assert.ok(showsPeople('File:Gandhi.jpg', '1869 births'));
  assert.ok(!showsPeople('File:Digestive system diagram en.svg', 'Human anatomy|Diagrams'));
  assert.ok(!showsPeople('File:Engine watt.svg', 'Images by a woman|Watt engines'));
});

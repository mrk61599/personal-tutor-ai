import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanLesson, cleanRecap, cleanStep, firstObject, mathLine, ObjectStream, plainMath, spoken } from '../public/parse.js';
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
  const b = cleanStep({ board: { type: 'drawing', subject: 'x', parts: ['core', { name: 'wall', strokes: [{ d: 'M0 0 C1 2 3 4 5 6Z', color: 'url(#x)' }, { d: 'M0 0"><script>' }, { d: 'url(#x)' }], label: { x: 9999, y: 5 } }] } }).board;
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
  assert.equal(cleanStep({ say: 'x', board: { type: 'count', a: 10, op: '/', b: 3 } }).board.type, 'count'); // one is left over
  assert.equal(cleanStep({ say: 'x', board: { type: 'count', a: 3, op: '-', b: 10 } }).board.type, 'calc');
  assert.equal(cleanStep({ board: { type: 'count', a: 12, op: '÷', b: 3 } }).board.op, '/');
  assert.deepEqual(cleanStep({ board: { type: 'balance', left: ['x', 3], right: ['7'] } }).board.left, ['x', '3']);
  assert.equal(cleanStep({ board: { type: 'fraction', items: [{ n: 1, d: 10 }], note: '\\frac{1}{10}' } }).board.note, '$\\frac{1}{10}$');
});

test('icons are found by name, never by a loose tag', async () => {
  const { chooseIcon, findIcon, iconPaths } = await import('../lib/icons.js');
  assert.equal(chooseIcon('The First Estate (Clergy)|crown'), 'crown');
  assert.equal(chooseIcon('Seen by the human eye|telescope'), 'telescope'); // the tutor's own choice comes first
  assert.equal(chooseIcon('Right: To Lungs|qwxyz'), 'lungs');
  assert.notEqual(findIcon('slack'), 'slack');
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

test('an SVG picture becomes plain strokes in named layers', async () => {
  const { readSvg, partNames, toBoard } = await import('../lib/illustrator.js');
  const art = readSvg(`<svg viewBox="0 0 600 400" onload="x()"><style>a{}</style><script>alert(1)</script><rect width="600" height="400" fill="black"/>
    <g id="scene"><rect x="200" y="200" width="100" height="50" fill="brown" stroke="white"/></g>
    <g id="wheel" transform="translate(300 200) scale(2)"><circle cx="0" cy="0" r="10" fill="#ff0000" stroke="url(#evil)"/><path d="M0 0a5 5 0 0110 0" stroke="yellow" onclick="x()"/></g>
    <g id="axle"><line x1="300" y1="200" x2="300" y2="300" stroke="white"/><text>no</text></g><circle id="wheel" class="tip" cx="310" cy="190" r="1"/></svg>`);
  assert.deepEqual(partNames(art), ['wheel', 'axle']);
  assert.equal(art.total, 4);
  const b = cleanStep({ board: toBoard(art, ['axle', 'Wheels'], { subject: 'cart', key: 'cart' }) }).board;
  assert.deepEqual(b.parts.map(p => p.name), ['axle', 'wheel', '']);
  assert.deepEqual(b.parts.map(p => p.z), [2, 1, 0]);
  assert.match(b.parts[1].strokes[0].d, /^M280 200C/);
  assert.equal(b.parts[1].strokes[0].solid, 'red');
  assert.doesNotMatch(JSON.stringify(b), /[<>]|script|url|onclick/);
});

test('every drawing in the collection is complete and found by its everyday names', async () => {
  const { Collection, partNames } = await import('../lib/illustrator.js');
  const c = new Collection({ drawings: new URL('../drawings', import.meta.url).pathname, saved: '/nowhere' });
  assert.ok(c.items.size >= 40);
  for (const i of c.items.values()) {
    assert.ok(partNames(i).length >= 4, i.key);
    for (const l of i.layers) if (l.name) assert.ok(l.tip.x > 90 && l.tip.x < 510 && l.tip.y > 0 && l.tip.y < 400, `${i.key}: ${l.name}`);
  }
  for (const [asked, key] of [['WWI trench', 'first-world-war-trench'], ['honey bee anatomy', 'honey-bee'], ['water cycle diagram', 'water-cycle'], ['Kidneys', 'kidney'], ['steam engine', 'steam-engine'], ['steam locomotive', undefined], ['battery cell', undefined]]) assert.equal(c.match(asked, [], true)?.key, key, asked);
  assert.equal(c.match('the human heart, cut open', ['aorta', 'left ventricle']).key, 'heart');
  assert.equal(c.match('heart of a frog', ['three chambers', 'skin']), null);
});

test('the Statue of Liberty and a king penguin are not people', async () => {
  const { showsPeople } = await import('../public/pictures.js');
  assert.ok(!showsPeople('File:Statue of Liberty 7.jpg', 'Statues in New York', 'Statue of Liberty'));
  assert.ok(!showsPeople('File:King penguin.jpg', '', 'king penguin'));
  assert.ok(showsPeople('File:King Charles.jpg', '', 'crown'));
  assert.ok(showsPeople('File:King and soldiers.jpg', '', 'king'));
});

test('only world-famous people count as famous', async () => {
  const { isFamous } = await import('../public/pictures.js');
  const e = (kind, n) => ({ claims: { P31: [{ mainsnak: { datavalue: { value: { id: kind } } } }] }, sitelinks: Object.fromEntries(Array.from({ length: n }, (_, i) => [`${String.fromCharCode(97 + i % 26, 97 + Math.floor(i / 26))}wiki`, {}])) });
  assert.ok(isFamous(e('Q5', 60)));
  assert.ok(!isFamous(e('Q5', 6)));
  assert.ok(!isFamous(e('Q515', 200)));
  assert.ok(!isFamous(undefined));
  assert.equal(cleanStep({ board: { type: 'photo', search: 'Marie Curie', kind: 'person' } }).board.kind, 'person');
});

test('only the thing itself is found in the collection, whatever the wording', async () => {
  const { Collection, readSvg, toBoard } = await import('../lib/illustrator.js');
  const c = new Collection({ drawings: new URL('../drawings', import.meta.url).pathname, saved: '/nowhere' });
  for (const [s, w] of [['beaver dam', ['dam wall', 'river']], ['frog heart', ['valves', 'aorta']], ['Mariana trench', []], ['gear tooth', []], ['rocket stove', []], ['red blood cell', ['cell membrane', 'cytoplasm']]]) assert.equal(c.match(s, w), null, s);
  for (const [s, key] of [['volcanoes', 'volcano'], ['the layers of Earth', 'earth-layers'], ['bicycle parts', 'bicycle'], ['The storming of the Bastille', 'bastille'], ['cross-section of a leaf, seen from the side', 'leaf']]) assert.equal(c.match(s)?.key, key, s);
  const shown = (key, ...w) => toBoard(c.items.get(key), w).parts.filter(p => p.name).map(p => p.name);
  assert.deepEqual(shown('ear', 'middle ear', 'inner ear', 'eardrum'), ['eardrum']);
  assert.deepEqual(shown('four-stroke-engine', 'cylinder', 'inlet valve', 'intake valves'), ['intake valve']);
  assert.deepEqual(toBoard(c.items.get('heart'), ['aorta'], {}, { aorta: 'aorte' }).parts[0].name, 'aorte');
  // Saved drawings: any script, long names, points kept, and nothing without parts.
  const svg = '<svg viewBox="0 0 600 400"><g id="wheel"><path d="M200 200a5,5 0 0,1 10-5" stroke="red"/></g></svg>';
  assert.equal(c.save('हृदय', svg, 8).key !== c.save('हृदया', svg, 8).key, true);
  const long = 'a very long subject that goes on and on until the name of the file is cut short somewhere';
  c.save(long, svg, 9);
  assert.equal(c.match(long).points, 9);
  assert.equal(c.save(long, svg, 7), null);
  assert.equal(c.save('nothing', '<svg></svg>'), null);
  assert.equal(readSvg('<svg data-title="x" data-points="8"></svg>').points, 8);
  const t = Date.now(); for (const junk of ['<g "', '<!--', '<svg', "<a b='"]) readSvg(junk.repeat(80_000)); assert.ok(Date.now() - t < 3000);
});

test('sums and axes keep their real values', async () => {
  const { evaluate, pretty, ticks } = await import('../public/expr.js');
  for (const [e, v] of [['sin(30°)', 0.5], ['1,000*3', 3000], ['5!', 120], ['log2(8)', 3], ['log_2(8)', 3], ['sin^2(1)+cos^2(1)', 1], ['2**10', 1024]]) assert.ok(Math.abs(evaluate(e) - v) < 1e-9, e);
  assert.equal(pretty(1234567), '1234567');
  assert.equal(pretty(1234567.891), '1234567.891');
  assert.equal(pretty(0.1 + 0.2), '0.3');
  for (const [a, b, s] of [[1e17, 1e17 + 10, 2], [0, 1e-12, 2e-13], [0, 1e300, 2e299], [0, 1, 0]]) assert.ok(ticks(a, b, s).length <= 40);
  assert.deepEqual(ticks(0, 1, 0.2), [0, 0.2, 0.4, 0.6, 0.8, 1]);
  const b = x => cleanStep({ say: 'x', board: x }).board;
  assert.equal(b({ type: 'wave', amplitude: 500, wavelength: 5000 }).wavelength, 5000);
  assert.equal(b({ type: 'incline', angle: 75, mass: 5 }).angle, 75);
  assert.equal(b({ type: 'projectile', speed: 10, angle: 0, height: 0 }), undefined);
  assert.deepEqual(b({ type: 'balance', left: ['x', 'x', ...Array(11).fill('1')], right: ['25'] }).left, ['2x', '11']);
  assert.equal(b({ type: 'atom', protons: 1 }).neutrons, 0);
  assert.equal(b({ type: 'icons', items: [{ icon: 'x', strokes: ['M10', 'M10L5 5', 'M1 1L2 2'] }] }).items[0].strokes.length, 1);
  assert.equal(b({ type: 'chart', bars: [{ label: 'a', value: 1 }, { label: 'b', value: 2 }], unit: '$' }).unit, '$');
  assert.equal(cleanStep({ say: 'It costs $5 today and $10 tomorrow, so $x^2$ is not money.' }).say, 'It costs $5 today and $10 tomorrow, so x squared is not money.');
});

test('sentences do not end inside numbers or after titles', async () => {
  const { sentences } = await import('../public/timing.js');
  assert.deepEqual(sentences('Pi is 3.14 or so. Dr. Curie knew it! 水は冷たい。氷は軽い。'), ['Pi is 3.14 or so.', 'Dr. Curie knew it!', '水は冷たい。', '氷は軽い。']);
});

test('a line that the voice says twice is heard once', async () => {
  const { sayOnce } = await import('../lib/speech.js');
  // s = seconds of speech, negative = silence
  const sound = (...parts) => Buffer.concat(parts.map(s => { const a = new Int16Array(Math.abs(s) * 24000); if (s > 0) for (let i = 0; i < a.length; i++) a[i] = 5000 * Math.sin(i / 9); return Buffer.from(a.buffer); }));
  const hear = (text, pcm) => { let n = 0, cut = false; const o = sayOnce(text, b => { n += b.length; }); for (let i = 0; i < pcm.length && !cut; i += 7001) cut = o.push(pcm.subarray(i, i + 7001)); if (!cut) o.end(); return +(n / 48000).toFixed(1); };
  const one = "Let's start by picturing our equation as a balanced scale.", two = 'To isolate x, first remove four from both sides. What is nineteen minus four?';
  assert.ok(hear(one, sound(4.5, -0.7, 4.5, -0.3)) < 5.4);
  assert.ok(hear(one, sound(4.5, -0.5, 4.5, -0.5, 4.5)) < 5.4);
  assert.equal(hear(one, sound(4.5, -0.3)), 4.8);
  assert.equal(hear(one, sound(2, -0.5, 2.5, -0.3)), 5.3); // a pause in the middle
  assert.equal(hear(two, sound(4.2, -0.5, 2.4, -0.3)), 7.4);
  assert.equal(hear(two, sound(2.4, -0.6, 4.6, -0.3)), 7.9);
  assert.ok(hear(two, sound(4.2, -0.5, 2.4, -0.7, 4.2, -0.5, 2.4)) < 8);
});

test('sums are read the way people write them', async () => {
  const { compile, curve, evaluate, pretty } = await import('../public/expr.js');
  for (const [sum, want] of [['3 1/2 + 1', '4.5'], ['tan(90°)', 'undefined'], ['sin(pi)', '0'], ['15% * 80', '12'], ['5% of 200', '10'], ['$2000*1.05', '2100'], ['1,00,000*2', '200000'], ['10 000*2', '20000'], ['5 x 3', '15'], ['[2+3]*4', '20'], ['½+¼', '0.75'], ['3⁴', '81'], ['\\frac{1}{2}+1', '1.5'], ['3\\times4', '12'], ['max(1,200)', '200'], ['8/2(2+2)', '16']]) assert.equal(pretty(evaluate(sum)), want, sum);
  assert.equal(compile('sin 2x')(1), Math.sin(2));
  assert.equal(compile('x^(1/3)')(-8), -2);
  assert.equal(compile('2|x|')(-3), 6);
  assert.equal(curve('2x+3y=6').fn(0), 2);
  assert.equal(curve('x = 3').at, 3);
  assert.throws(() => curve('x^2 + y^2 = 1'));
});

test('new boards keep only what can be drawn', () => {
  const board = b => cleanStep({ say: 'a', board: b })?.board;
  assert.equal(board({ type: 'calc', expr: '4+2' }).expr, '4+2');
  assert.equal(board({ type: 'calc', expr: '3' }), undefined);
  assert.equal(board({ type: 'calc', expr: 'a+b' }).type, 'math');
  assert.equal(board({ type: 'code', text: 'for i in x:\n    y = i**2' }).text, 'for i in x:\n    y = i**2');
  assert.equal(board({ type: 'text', text: '```js\nlet a\n```' }).type, 'code');
  assert.equal(board({ type: 'circuit', source: '9 V', parts: [{ kind: 'bomb' }] }), undefined);
  assert.equal(board({ type: 'circuit', parts: [{ kind: 'resistor' }, [{ kind: 'bulb' }, { kind: 'motor' }]] }).parts[1][0].kind, 'lamp');
  assert.equal(board({ type: 'punnett', parent1: 'RrYy', parent2: 'RrYy' }).parent1, 'RrYy');
  assert.equal(board({ type: 'fraction', n: 1.5, d: 4 }), undefined);
  assert.equal(board({ type: 'atom', protons: 2, charge: 3 }), undefined);
  assert.equal(board({ type: 'math', lines: ['5% of $2000'] }).lines[0], '5\\%\\text{ of }\\$2000');
});

test('answers stay hidden in homework, and a lesson part gets one new drawing', async () => {
  const { fits, oneNew } = await import('../server.js');
  for (const b of [{ type: 'calc', expr: '2*3' }, { type: 'count', a: 6, op: '/', b: 2 }, { type: 'projectile', speed: 9, angle: 40 }, { type: 'punnett', parent1: 'Bb', parent2: 'bb' }]) {
    assert.equal(fits(cleanStep({ say: 'a', board: b }), { mode: 'homework', topic: 'x' }).board.hide, true);
    assert.equal(fits(cleanStep({ say: 'a', board: b }), { mode: 'topic', topic: 'x' }).board.hide, undefined);
  }
  const limit = oneNew(true), step = subject => limit(cleanStep({ say: 'a', board: { type: 'drawing', subject, parts: ['one', 'two'] } })).board.type;
  assert.deepEqual([step('windmill'), step('windmill'), step('oil rig, side view')], ['drawing', 'drawing', 'photo']);
});

test('only the drawings that suit a lesson are listed with their parts', async () => {
  const { readyList } = await import('../lib/prompts.js');
  const list = readyList(['heart: right atrium, aorta', 'bicycle: chain, pedal'], 'how the heart pumps blood');
  assert.match(list, /heart: right atrium/);
  assert.doesNotMatch(list, /bicycle: chain/);
  assert.match(list, /Others.*bicycle/);
});

test('a turn that stops too early is noticed', async () => {
  const { cutShort } = await import('../server.js');
  const s = (say, more = {}) => ({ say, ...more });
  assert.equal(cutShort([s('Here is the circuit.', { ask: true })], 'homework'), true);
  assert.equal(cutShort([s('Here it is.'), s('What is the total?')], 'homework'), false);
  assert.equal(cutShort([s('a'), s('b')], 'topic'), true);
  assert.equal(cutShort([s('a', { done: true })], 'topic'), false);
  assert.equal(cutShort([], 'topic'), false);
});

test('sums are read the way people write them', () => {
  const v = (e, how) => Number(evaluate(e, how).toFixed(4));
  for (const [e, want] of [['$50 - 20%', 40], ['200+10%', 220], ['\\sqrt[3]{27} + 1', 4], ['3\\frac{1}{2} + 1', 4.5], ['max(1,000, 5)', 1000], ['17 % 5', 2], ['7 // 2', 3], ['5C2', 10], ['1/4 of 20', 5], ['1.5 lakh * 8%', 12000], ['5/2.2k', 0.0023]]) assert.equal(v(e), want, e);
  assert.equal(v('90 - atan(3/4)', { degrees: true }), 53.1301);
  const board = b => cleanStep({ say: 'x', board: b }).board;
  assert.equal(board({ type: 'calc', expr: '(210-200)/200*100%', unit: '%' }).expr, '(210-200)/200 * 100');
  assert.equal(board({ type: 'calc', expr: '200*1.05 = 210 dollars' }).expr, '200*1.05'); // the answer is not written twice, nor given away
  assert.equal(board({ type: 'calc', expr: '$150/$10' }).unit, '');
  assert.equal(board({ type: 'calc', expr: '180° - 60° - 70°', unit: '°' }).expr, '180 - 60 - 70');
  assert.deepEqual(board({ type: 'calc', expr: '3 + ? = 8' }).lines, ['3 + ? = 8']);
});

test('formulas are said and labelled in words and signs', () => {
  for (const [s, want] of [['$\\frac{\\sqrt{3}}{2}$', 'the square root of 3 over 2'], ['$Na^+$', 'Na plus'], ['\\sum_{i=1}^{n} i', 'the sum from i equals 1 to n of i'], ['It costs 40$.', 'It costs 40 dollars.'], ['$^{14}_{6}C$', 'C 14']]) assert.equal(spoken(s), want);
  for (const [s, want] of [['$\\frac{V_{out}}{V_{in}}$', 'V_out/V_in'], ['\\frac{x+1}{x-1}', '(x+1)/(x-1)'], ['CuSO_4', 'CuSO₄'], ['mol/dm^3', 'mol/dm³'], ['**bold** x', 'bold x'], ['2**3', '2**3']]) assert.equal(plainMath(s), want);
  assert.equal(mathLine('Fe + O2 -> Fe2O3'), '\\ce{Fe + O2 -> Fe2O3}');
});

test('a board that would show something else is refused', () => {
  const board = b => cleanStep({ say: 'x', board: b }).board;
  assert.equal(board({ type: 'circuit', parts: [{ kind: 'resistor' }, { kind: 'transistor' }] }), undefined);
  assert.equal(board({ type: 'beam', length: 6, supports: [{ x: 0 }, { x: 6 }], loads: [{ x: 8, size: 3 }] }), undefined);
  assert.deepEqual(board({ type: 'beam', length: 6, supports: [{ x: 0 }, { x: 6 }], loads: [{ from: 6, to: 0, size: '2 kN' }] }).loads, [{ size: 2, x: 0, to: 6 }]);
  assert.equal(board({ type: 'punnett', parent1: ['X^H', 'X^h'], parent2: 'X^HY' }).parent2.join(), 'X^H,Y');
});

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createServer } from '../server.js';
import { cleanStep } from '../public/parse.js';
import { cleanPlan, progress } from '../public/plan.js';
import { alike, check, question } from '../lib/check.js';
import { leaksIn, secretsOf } from '../lib/answers.js';

let llm, base, local, replies = [], asked = [];
const servers = [], listen = s => new Promise(ok => { servers.push(s); s.listen(0, '127.0.0.1', () => ok(`http://127.0.0.1:${s.address().port}`)); });
before(async () => {
  // A stand-in model for both ways of asking.
  llm = http.createServer(async (req, res) => {
    let b = ''; for await (const c of req) b += c;
    asked.push({ url: req.url, ...JSON.parse(b) });
    const text = [replies.shift() ?? ''].flat().map(o => (typeof o === 'string' ? o : JSON.stringify(o))).join('\n'), ollama = req.url === '/api/chat';
    for (const part of text.match(/[\s\S]{1,9}/g) ?? []) res.write(ollama ? `${JSON.stringify({ message: { content: part } })}\n` : `data: ${JSON.stringify({ choices: [{ delta: { content: part } }] })}\n\n`);
    res.end(ollama ? '{"done":true}\n' : 'data: [DONE]\n\n');
  });
  const cfg = { model: 'm', apiKey: 'k', numCtx: 4096, sourceChars: 1000, baseUrl: await listen(llm) };
  base = await listen(createServer({ ...cfg, provider: 'openai' }));
  local = await listen(createServer({ ...cfg, provider: 'ollama' }));
});
after(() => servers.forEach(s => { s.close(); s.closeAllConnections(); }));
const send = (path, body, from = base) => fetch(from + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
async function turn(body, answers, from) {
  replies = answers; asked = [];
  const lines = (await (await send('/api/turn', body, from)).text()).trim().split('\n').map(l => JSON.parse(l));
  return { lines, plan: lines.find(l => l.plan)?.plan, steps: lines.filter(l => !l.plan) };
}
const LADDER = 'A 5 m ladder has its foot 3 m from the wall. How high does it reach, and at what angle?';
const secrets = (topic, answers, language = 'English', history = []) => secretsOf({ topic, language, notes: `x\nANSWERS: ${answers}`, history });

// question, answers, what gives them away, what does not
const CASES = [
  [LADDER, '4 m | 53.13°', ['It reaches four metres up.', 'The answer is {1} four.', '400 cm', '$4\\,\\text{m}$', '$h = \\mathbf{4}$', 'about 53.1°', 'sin⁻¹(4/5)', 'a three four five triangle'], ['There are 4 steps to this.', 'Look at part 4 of the drawing.', 'We take 4 minutes for it.', 'Four sides make a square.', '$5^2 = 3^2 + h^2$', 'So we get 4 equal parts.']],
  ['Solve 2x + 3 = 13', 'x = 5', ['x is just five', '5 = x', '2(5) + 3 = 13', 'Put five in for x.'], ['2x = 10', '13 - 3', 'There are five blocks.', 'It takes 5 minutes.']],
  ['x + 5 = 10. Find x.', 'x = 5', ['x = 5', 'The answer is 5.'], ['x + 5 = 10', 'Take 5 away from both sides.', '10 - 5']], // the answer is in the question
  ['Exercise 4: A square has an area of 16 cm². How long is a side?', '4 cm', ['The side is 4 cm.'], ['A square has 4 sides.', 'The area is 16.']],
  ['What is 3/8 + 1/4?', '5/8', ['\\frac{5}{8}', 'five eighths', '0.625'], ['3/8', '\\frac{2}{8}', '15/8']],
  ['Tom has 3/4 of a pizza and eats 1/4. How much is left?', '1/2', ['one half is left', '\\frac{1}{2}', '50% of it'], ['3/4 - 1/4', 'Cut it in half first.', 'It is half past three.']],
  ['A shirt costs $80 and is 25% off. What do you pay?', '$60', ['sixty dollars', '80 - 20 = 60'], ['One hour is 60 minutes.', '25 percent of 80']],
  ['A train leaves at 9:40 and takes 85 minutes. When does it arrive?', '11:05', ['It arrives at 11:05.', 'five past eleven', 'eleven oh five'], ['It leaves at 9:40.', 'at 11 o’clock it is still moving']],
  ['When did World War II end in Europe?', '8 May 1945', ['May 8, 1945', 'It ended in 1945.', 'nineteen forty-five', 'the 8th of May'], ['It began in 1939.', 'In May the flowers bloom.']],
  ['Balance H2 + O2 -> H2O', '2H2 + O2 -> 2H2O', ['$2H_2 + O_2 \\rightarrow 2H_2O$', '2 H₂ + O₂ → 2 H₂O'], ['H2 + O2 → H2O', 'O2 has two atoms.']],
  ['What gas do plants take in?', 'carbon dioxide (CO2)', ['$CO_2$', 'Carbon-dioxide'], ['Carbon is an element.', 'O2']],
  ['Find the force on 1200 kg at 2 m/s²', '2400 N', ['2.4 kN', '2 400 N', 'two thousand four hundred newtons', '2.4 \\times 10^3 N'], ['1200 kg', '24 hours']],
  ['Differentiate x^3', '3x^2', ['$3x^{2}$', 'three x squared'], ['x^3', 'n x^{n-1}']],
  ['Roots of x² - 5x + 6 = 0', '2 and 3', ['x = 3', '(x-2)(x-3)', 'two and three'], ['There are two roots.', 'Which 2 numbers add to 5?']],
  ['How many protons does oxygen have?', '8', ['It has 8 protons.', 'Z = 8'], ['Light takes 8 minutes from the sun.']],
  ['Convert 0.5 to percent', '50%', ['fifty percent'], ['0.5', '100%']],
  ['A car goes 150 km in 2.5 h, how fast?', '60 km/h', ['16.7 m/s', 'v = 60'], ['150/2.5', '60 minutes in an hour']],
  ['Mean speed for 240 km in 3.5 h?', '480/7 km/h | 68.57 km/h', ['68.6 km/h', '480/7'], ['240 km', '240/3.5']],
];
test('an answer is found in every way of writing it, and nothing else is', () => {
  for (const [topic, answers, leaks, fine] of CASES) {
    const s = secrets(topic, answers);
    for (const t of leaks) assert.ok(leaksIn(t, s).length, `${answers} should be found in: ${t}`);
    for (const t of fine) assert.equal(leaksIn(t, s).length, 0, `${answers} should not be found in: ${t}`);
  }
});

test('the same holds in other languages', () => {
  for (const [topic, answers, language, leaks, fine] of [
    ['Una escalera de 5 m está a 3 m de la pared. ¿Qué altura alcanza?', '4 m (cuatro metros)', 'Spanish', ['La altura es cuatro metros.', 'mide 4 metros', 'La altura es {1} cuatro.'], ['Son 4 pasos.', 'Hay cuatro pasos.', 'La escalera mide 5 metros.']],
    ['Wie schnell nach 3 s?', '29,4 m/s', 'German', ['29,4 m/s', '29.4'], ['9,8 m/s']],
    ['2x + 3 = 13 में x क्या है?', 'x = 5 (पाँच)', 'Hindi', ['x = ५', 'x पाँच है', 'x का मान 5 है।'], ['यहाँ पाँच सेब हैं', 'दोनों तरफ से 3 घटाओ।']],
    ['حل المعادلة 2x + 3 = 13', 'x = 5 (خمسة)', 'Arabic', ['x = ٥', 'x يساوي خمسة', 'الإجابة هي ٥'], ['اطرح ٣ من الطرفين', '2x = ١٠']],
  ]) {
    const s = secrets(topic, answers, language);
    for (const t of leaks) assert.ok(leaksIn(t, s).length, `${answers} should be found in: ${t}`);
    for (const t of fine) assert.equal(leaksIn(t, s).length, 0, `${answers} should not be found in: ${t}`);
  }
});

test('only an answer the student really gave may be said', () => {
  const left = (text, answers = '4 m', topic = LADDER) => secrets(topic, answers, 'English', [{ role: 'student', text }]).length;
  for (const t of ['is it 4 m?', 'four', '400 cm', 'I got 5² − 3² = 16, so 4']) assert.equal(left(t), 0, t);
  for (const t of ['I have 4 minutes', '1 2 3 4 5 6', 'is it 3 or 4 m?', 'step 4 please', '40 m']) assert.equal(left(t), 1, t);
  assert.equal(left('75%', '3/4', 'x'), 0);
  assert.equal(left('35', '53.13°', 'x'), 1);
});

const run = (step, lesson, more = {}) => check(cleanStep(step), { lesson: { mode: 'homework', history: [], ...lesson }, ...more }).step;
test('the board does not work out the answer either', () => {
  const at = (topic, answers, board, more) => run({ say: 'Look at this picture with me.', board, ...more }, { topic, notes: `ANSWERS: ${answers}` })?.board;
  const share = 'Tom has 12 apples for 3 friends. How many apples does each get?';
  assert.equal(at(share, '4 apples', { type: 'count', a: 12, op: '/', b: 3, what: 'apples' }).hide, true);
  assert.equal(at(share, '4 apples', { type: 'chart', bars: [{ label: 'each', value: 4 }, { label: 'all', value: 12 }] }), undefined);
  assert.equal(at('What is 3/8 + 1/4?', '5/8', { type: 'fraction', items: [{ n: 5, d: 8 }] }), undefined);
  assert.ok(at('What is 3/8 + 1/4?', '5/8', { type: 'fraction', items: [{ n: 3, d: 8 }, { n: 1, d: 4 }] }));
  assert.equal(at('Differentiate x^3', '3x^2', { type: 'graph', functions: [{ expr: '3x^2', label: 'slope' }], xmin: 0, xmax: 3 }), undefined);
  assert.deepEqual(at('What is 3/8 + 1/4?', '5/8', { type: 'math', lines: ['\\frac{3}{8} + \\frac{2}{8} = \\frac{5}{8}'] }).lines, ['\\frac{3}{8} + \\frac{2}{8} = ?']); // no half formulas
  // In a table of values only the column of x tells x.
  assert.deepEqual(at('Solve 2x+3=13', 'x = 5', { type: 'table', headers: ['x', '2x + 3'], rows: [['1', '5'], ['5', '13']] }).rows, [['1', '5'], ['?', '13']]);
  const line = at('A train goes 150 km, then 90 km, in 3.5 h. Average speed?', '68.57 km/h', { type: 'numberline', from: 0, to: 240, points: [{ x: 150, label: '150 km' }, { x: 240, label: '+ 90 km' }] }, { say: 'How far is it in all?', ask: true });
  assert.ok(line.to === 240); // nothing in the notes says that 240 is a result
});

test('a result on the way is not on the board under the question that asks for it', () => {
  const lesson = { topic: 'A train goes 150 km, then 90 km, in 3.5 h. Average speed?', notes: 'Total = 150 + 90 = 240 km\nSpeed = 240 / 3.5\nANSWERS: 68.57 km/h' };
  const board = { type: 'numberline', from: 0, to: 240, points: [{ x: 150, label: '150 km' }, { x: 240, label: '+ 90 km' }] };
  const b = run({ say: 'How far is it in all?', ask: true, board }, lesson).board;
  assert.deepEqual(b.points.map(p => p.x), [150]);
  assert.ok(b.to > 240);
  const text = (say, line) => run({ say, ask: true, board: { type: 'math', lines: [line] } }, lesson).board.lines[0];
  assert.equal(text('What is the total?', '150 + 90 = 240'), '150 + 90 = ?');
  assert.equal(text('How do we go on?', 'v = 240 / 3.5'), 'v = 240 / 3.5');
  assert.equal(text('We have 240 km. How do we go on?', '150 + 90 = 240'), '150 + 90 = 240');
});

test('sentences that only sound alike or sound wrong are left alone', () => {
  const pairs = [['Add three to both sides of the scales and it stays level.', 'Take three from both sides of the scales and it stays level.'], ['The acid gives a proton to the base in water.', 'The base gives a proton to the acid in water.'], ['Heat flows from the hot cup to the cold hand.', 'Heat never flows from the cold hand to the hot cup.'], ['Plants take in carbon dioxide and give off oxygen.', 'Animals take in oxygen and give off carbon dioxide.']];
  for (const [a, b] of pairs) assert.ok(!alike(a, b), a);
  assert.ok(alike('El corazón bombea la sangre por todo el cuerpo todo el día.', 'Todo el día el corazón bombea la sangre por todo el cuerpo.'));
  for (const [say, expr, unit] of [['An hour is sixty minutes.', '1/4*8', 'km'], ['A week has seven days.', '3*12'], ['That is about 30 metres per second.', '9.81*3', 'm/s'], ['That is two and a half hours.', '150/60', 'h'], ['That gives three quarters.', '3/4']])
    assert.equal(run({ say, board: { type: 'calc', expr, unit } }, { mode: 'topic', topic: 'Sums' }).say, say);
});

test('exam: the number asked for at the end is known from the first step, and a question may be followed by a hint', async () => {
  const { lines, steps } = await turn({ topic: 'Gas laws', mode: 'exam', plan: [{ point: 'pressure' }] }, [[
    { say: 'Now we look at pressure.', answer: '9.96 atm' }, { say: 'It is easy to see. The pressure is 9.96 atm.' }, { say: 'Particles hit the walls.', board: { type: 'text', text: 'p = 9.96 atm' } },
    { say: 'What is the pressure of 2 mol in 5 L at 27 degrees? Remember the kelvins!', ask: true }]]);
  assert.doesNotMatch(JSON.stringify(lines), /9\.96|answer/);
  assert.equal(steps.length, 4); assert.equal(steps.at(-1).ask, true); assert.equal(asked.length, 1);
  assert.ok(question({ say: 'How much is it? Take your time.', ask: true }));
  // Words may be used while explaining, and only the question itself keeps them back.
  const words = await turn({ topic: 'Cells', mode: 'exam', plan: [{ point: 'energy' }] }, [[{ say: 'The mitochondria make the energy.', answer: 'mitochondria' }, { say: 'They burn sugar.' }, { say: 'The mitochondria do it. Which part makes the energy?', ask: true }]]);
  assert.deepEqual(words.steps.map(s => s.say), ['The mitochondria make the energy.', 'They burn sugar.', 'Which part makes the energy?']);
});

test('one question is a whole part of homework: the tutor is not sent on to answer it itself', async () => {
  const { steps } = await turn({ topic: LADDER, mode: 'homework', notes: 'ANSWERS: 4 m', plan: [{ point: 'height' }], history: [{ role: 'student', text: 'is it 14?' }] }, [[{ say: 'Not quite. What is the root of 16?', ask: true }], [{ say: 'Correct!' }]]);
  assert.equal(asked.length, 1); assert.equal(steps.length, 1);
});

test('homework notes always come with the answers, also when the model forgets the line', async () => {
  replies = ['1. Use Pythagoras.', 'Sure: ANSWERS: 4 m']; asked = [];
  assert.equal((await (await send('/api/notes', { topic: LADDER, mode: 'homework' })).json()).notes, '1. Use Pythagoras.\nANSWERS: 4 m');
  assert.doesNotMatch(asked[0].messages[1].content, /Never state/); // that rule is for the lesson, not for the notes
  replies = ['x\nANSWERS: 4 m']; asked = [];
  await send('/api/notes', { topic: LADDER, mode: 'homework', language: 'Spanish' });
  assert.equal(asked.length, 1); assert.match(asked[0].messages[0].content, /spoken in Spanish/);
});

test('the app asks in the language of the lesson when the tutor does not', async () => {
  for (const [language, say] of [['Spanish', 'La escalera se apoya en la pared.'], ['Hindi', 'सीढ़ी दीवार पर टिकी है।'], ['Arabic', 'السلم يستند إلى الحائط.']]) {
    const { steps } = await turn({ topic: 'x', mode: 'homework', language, plan: [{ point: 'a' }] }, [[{ say }, { say: `${say} 2` }, { say: `${say} 3` }], []]);
    assert.equal(steps[0].say, say); assert.match(steps.at(-1).say, /[?؟]$/); assert.equal(steps.at(-1).ask, true); assert.doesNotMatch(steps.at(-1).say, /your turn/);
  }
});

test('plans and progress of a tutor that numbers badly', () => {
  assert.deepEqual(cleanPlan([{ point: '1', idea: 'find the height' }, { point: '2', idea: 'find the angle' }]), [{ point: 'find the height' }, { point: 'find the angle' }]);
  const plan = [{ point: 'training' }, { point: 'boosters' }], pic = say => ({ say, board: { type: 'text', text: 'x' } });
  assert.equal(progress(plan, [{ role: 'tutor', steps: [{ say: 'Open.' }, pic('One thing.'), pic('Two things.'), pic('Three things.')] }]).next.n, 2);
});

test('a whole lesson: every point once, in order, and then the end', async () => {
  const plan = [{ point: 'evaporation' }, { point: 'condensation' }, { point: 'rainfall' }], history = [], body = { topic: 'How does rain form?', mode: 'topic' }, taught = [];
  for (let part = 0; part < 8; part++) {
    const aim = progress(body.plan, history)?.next?.n ?? 1, name = plan[aim - 1].point, pic = (say, x, more) => ({ say, point: aim, board: { type: 'text', text: `${name} ${x}` }, ...more });
    const { steps, plan: got } = await turn({ ...body, history }, [[{ say: `Now ${name}.`, point: aim }, pic(`First about ${name}.`, 1), ...(body.plan ? [] : [{ plan }]), pic(`Second about ${name}.`, 2), pic(`Third about ${name}.`, 3, { done: true })]]);
    assert.equal(asked.length, 1);
    body.plan ??= got; taught.push(name); history.push({ role: 'tutor', steps }, { role: 'student', text: 'Please go on.' });
    if (steps.at(-1).done) break;
  }
  assert.deepEqual(taught, plan.map(p => p.point));
});

test('a model on this computer gets the lesson format as a schema, and the plan only in the first part', async () => {
  const { steps } = await turn({ topic: 'Rain', mode: 'topic' }, [[{ say: 'One.' }, { say: 'Two.' }, { say: 'Three.' }]], local);
  const [q] = asked, kinds = q.format.properties.steps.items.anyOf;
  assert.equal(steps.length, 3);
  assert.equal(q.url, '/api/chat'); assert.equal(q.stream, true); assert.equal(q.think, false); assert.equal(q.options.num_ctx, 4096);
  assert.ok(kinds.some(k => k.properties.plan) && kinds.some(k => k.properties.say && k.properties.answer && k.properties.point));
  await turn({ topic: 'Rain', mode: 'topic', plan: [{ point: 'a' }] }, [[{ say: 'One.' }, { say: 'Two.' }, { say: 'Three.' }]], local);
  assert.ok(asked[0].format.properties.steps.items.properties.say);
});

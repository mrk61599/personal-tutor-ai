import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createServer } from '../server.js';
import { cleanLesson, cleanStep } from '../public/parse.js';
import { cleanPlan, progress } from '../public/plan.js';
import { alike, answersIn, check, leaksIn, numbersIn, secretsOf } from '../lib/check.js';

let llm, app, base, replies = [], asked = [];
const listen = s => new Promise(ok => s.listen(0, '127.0.0.1', () => ok(`http://127.0.0.1:${s.address().port}`)));
before(async () => {
  // A stand-in model that gives the prepared answers one after the other.
  llm = http.createServer(async (req, res) => {
    let b = ''; for await (const c of req) b += c;
    asked.push(JSON.parse(b).messages);
    const text = [replies.shift() ?? ''].flat().map(o => (typeof o === 'string' ? o : JSON.stringify(o))).join('\n');
    for (const part of text.match(/[\s\S]{1,9}/g) ?? []) res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: part } }] })}\n\n`);
    res.end('data: [DONE]\n\n');
  });
  app = createServer({ model: 'm', apiKey: 'k', numCtx: 1, sourceChars: 1000, provider: 'openai', baseUrl: await listen(llm) });
  base = await listen(app);
});
after(() => [llm, app].forEach(s => { s.close(); s.closeAllConnections(); }));
async function turn(body, ...answers) {
  replies = answers; asked = [];
  const res = await fetch(`${base}/api/turn`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const lines = (await res.text()).trim().split('\n').map(l => JSON.parse(l));
  return { lines, plan: lines.find(l => l.plan)?.plan, steps: lines.filter(l => !l.plan) };
}
const clock = (say, hour, minute, more) => ({ say, board: { type: 'clock', hour, minute }, ...more });
const PLAN = [{ point: 'half past', idea: 'half way round', picture: 'clock' }, { point: 'quarter past', idea: 'a quarter of the way', picture: 'clock' }];
const HALF = [{ say: 'A clock is a round cake for time.' }, clock('Now the long hand points down. That is half past three.', 3, 30, { point: 1 }), clock('Here it is half past five, see the long hand at six.', 5, 30, { point: 1 }), clock('School is over at half past two, as here.', 2, 30, { point: 1 })];
const QUARTER = [clock('The long hand moved a quarter of the way: quarter past two.', 2, 15, { point: 2 }), clock('And this one is quarter past nine, look at the three.', 9, 15, { point: 2 }), clock('Lunch at quarter past one looks like this.', 1, 15, { point: 2 })];
const TOPIC = { topic: 'How do I tell half past and quarter past?', mode: 'topic', level: 'primary school' };
const GO = { role: 'student', text: 'Please go on.' };
const LADDER = { topic: 'A 5 m ladder has its foot 3 m from the wall. How high does it reach, and at what angle?', mode: 'homework', notes: 'Use Pythagoras.\nANSWERS: 4 m | 53.13°' };

test('the plan comes after the first sentence, and an early end is refused while a point is left', async () => {
  const { lines, plan, steps } = await turn(TOPIC, [HALF[0], { plan: PLAN }, HALF[1], HALF[2], { ...HALF[3], done: true }]);
  assert.equal(lines[0].say, HALF[0].say); // the voice does not wait for the plan
  assert.deepEqual(plan, PLAN);
  assert.ok(!steps.some(s => s.done));
  assert.equal(asked.length, 1);
  assert.match(asked[0].at(-1).content, /THIRD line is not a step/);
  // The next part is told what is left, and may then end the lesson.
  const next = await turn({ ...TOPIC, plan, history: [{ role: 'tutor', steps }, GO] }, [{ say: 'The hand does not always go so far.' }, QUARTER[0], QUARTER[1], { ...QUARTER[2], done: true }]);
  assert.match(asked[0].at(-1).content, /1\. half past.*\[done\]\n2\. quarter past.*\[not yet\]\nTeach point 2/);
  assert.doesNotMatch(asked[0].at(-1).content, /THIRD line is not/);
  assert.equal(next.steps.at(-1).done, true);
});

test('a skipped point is asked for twice at most, and the lesson then ends', () => {
  const other = { role: 'tutor', steps: HALF.map(cleanStep) }, at = n => progress(PLAN, Array.from({ length: n }, () => [other, GO]).flat());
  assert.deepEqual(at(1).left.map(p => p.point), ['quarter past']);
  assert.equal(at(2).next.n, 2);
  assert.equal(at(3).next, null); // given up
  assert.equal(at(5).over, 2);
});

test('a tutor that never ends a finished lesson is stopped', async () => {
  const history = [{ role: 'tutor', steps: [...HALF, ...QUARTER] }, GO, { role: 'tutor', steps: [{ say: 'One more example of a clock.' }] }, GO, { role: 'tutor', steps: [{ say: 'Yet another example of it.' }] }, GO];
  const more = [{ say: 'Trains leave on time.' }, { say: 'Schools begin on time as well.' }, { say: 'So do films in the cinema.' }];
  assert.equal((await turn({ ...TOPIC, plan: PLAN, history }, more)).lines.at(-1).done, true);
  history.at(-1).text = 'What about quarter to?'; // a new question is not cut off
  assert.equal((await turn({ ...TOPIC, plan: PLAN, history }, more)).lines.at(-1).done, undefined);
});

test('points count as taught by their words when the tutor numbers its steps badly', () => {
  const steps = [...HALF, ...QUARTER, ...QUARTER].map(s => ({ ...s, point: 1 }));
  assert.equal(progress(PLAN, [{ role: 'tutor', steps }]).left.length, 0);
  assert.equal(progress(PLAN, [{ role: 'tutor', steps: [...HALF, { say: 'Next time we learn quarter past.' }] }]).left.length, 1); // only announced
  assert.equal(progress(PLAN, [{ role: 'tutor', steps: [...HALF, QUARTER[0]] }]).next.steps, 1); // one step in passing is not enough
  // What was cut off before it was heard does not count, and an interrupted part is no failed try.
  assert.equal(progress(PLAN, [{ role: 'tutor', steps: [HALF[0]] }, { role: 'student', text: 'wait', interrupted: true }]).points[0].tries, 0);
});

test('homework: a point needs the answer of the student, and "done" waits for all of them', async () => {
  const plan = [{ point: 'height on the wall' }, { point: 'angle with the ground' }], ask = { role: 'tutor', steps: [{ say: 'Which side do we want?', point: 1, ask: true }] };
  assert.equal(progress(plan, [ask], 'homework').left.length, 2);
  assert.deepEqual(progress(plan, [ask, { role: 'student', text: 'the height' }], 'homework').left.map(p => p.n), [2]);
  const { steps } = await turn({ ...LADDER, plan, history: [ask, { role: 'student', text: 'It is 4 m' }] },
    [{ say: 'Yes, the height is four metres.', done: true, point: 1 }], [{ say: 'Now look at the corner on the ground.', point: 2 }, { say: 'Which ratio joins the two sides you know?', ask: true, point: 2 }]);
  assert.equal(steps[0].say, 'Yes, the height is four metres.'); // the student found it, so it may be said
  assert.ok(!steps.some(s => s.done));
  assert.equal(steps.at(-1).ask, true);
  assert.equal(asked.length, 2);
});

test('an answer that slips out never reaches the student', async () => {
  const { lines, steps } = await turn(LADDER, [
    { say: 'The ladder, wall and ground make a triangle.' }, { plan: [{ point: 'height', idea: 'the height is 4 m' }, { point: 'angle' }] },
    { say: 'Look at the sides. {1} The wall side is four metres.', board: { type: 'triangle', a: 3, b: 4, c: 5, labels: ['3 m', '4 m', '5 m'], note: '$h = 4$' } },
    { say: 'This is the angle at the ground.', board: { type: 'text', text: 'angle = 53.1°' } },
    { say: 'It is a three four five triangle.' },
    { say: 'Which rule joins the three sides?', ask: true, answer: 'Pythagoras' }]);
  const all = JSON.stringify(lines);
  assert.doesNotMatch(all, /four|53|"4 m"|= 4|is 4|answer/);
  assert.deepEqual(steps[1].board.labels, ['3 m', '?', '5 m']);
  assert.equal(steps[1].say, 'Look at the sides.');
  assert.equal(steps[2].board.text, 'angle = ?°');
  assert.equal(steps.at(-1).ask, true);
});

test('a homework part without a question is sent back once, then closed with one', async () => {
  const plain = [{ say: 'The ladder leans on the wall.' }, { say: 'It makes a triangle with the ground.' }, { say: 'One corner is square.' }];
  const { steps } = await turn(LADDER, plain, [{ say: 'Think about the longest side.' }]);
  assert.equal(asked.length, 2);
  assert.match(asked[1].at(-1).content, /^Please go on from there, and end with one question for me/);
  assert.equal(steps.at(-1).ask, true);
  assert.match(steps.at(-1).say, /\?$/);
  // A flag without a question is none, and a task is one.
  await turn(LADDER, [plain[0], { ...plain[1], ask: true }], [{ say: 'Which side is the longest?' }]);
  assert.equal(asked.length, 2);
  await turn(LADDER, [plain[0], plain[1], { say: 'Look again. Now tell me the longest side.', ask: true }]);
  assert.equal(asked.length, 1);
  // A question the tutor forgot to flag is one all the same.
  assert.equal((await turn(LADDER, [plain[0], plain[1], { say: 'Which side is the longest?' }])).steps.at(-1).ask, true);
  assert.equal(asked.length, 1);
});

test('a second try that fails does not spoil the first', async () => {
  const { steps } = await turn(TOPIC, [HALF[0], HALF[1]]); // the second answer is empty
  assert.deepEqual(steps.map(s => s.say), [HALF[0].say, HALF[1].say]);
});

test('any plan is read as well as possible, and a bad one does no harm', async () => {
  assert.deepEqual(cleanPlan(['1. Evaporation', { name: 'Rain', picture: 7 }, null, 'evaporation', {}, 5]), [{ point: 'Evaporation' }, { point: 'Rain', picture: '7' }, { point: '5' }]);
  assert.deepEqual(cleanPlan('- a\n- b'), [{ point: 'a' }, { point: 'b' }]);
  assert.equal(cleanPlan({ plan: { plan: { plan: {} } } }), null);
  for (const bad of [null, 5, {}, [], '', [null, [], { point: { x: 1 } }]]) assert.equal(cleanPlan(bad), null);
  assert.equal(cleanPlan(Array.from({ length: 50 }, (_, i) => `p${i}`)).length, 12);
  for (const plan of ['{"plan":"nothing', '{"plan":[{}]}', '{"plan":7}']) {
    const { steps, plan: got } = await turn(TOPIC, [HALF[0], ...(plan.endsWith('g') ? [] : [plan]), HALF[1], { ...HALF[2], done: true }]);
    assert.equal(steps.length, 3); assert.equal(got, undefined); assert.equal(steps[2].done, true);
  }
  // Points written as loose lines are gathered.
  assert.deepEqual((await turn(TOPIC, [HALF[0], ...PLAN, HALF[1], HALF[2]])).plan, PLAN);
});

test('lessons without a plan still work, and are not asked for one half way', async () => {
  const old = cleanLesson({ topic: 'Clocks', history: [{ role: 'tutor', steps: HALF }, GO, { role: 'tutor', steps: QUARTER }, GO] });
  assert.equal(old.plan, undefined);
  assert.equal(progress(old.plan, old.history), null);
  const { steps } = await turn({ ...old, mode: 'topic' }, [{ say: 'Now something new for you.' }, { say: 'Clocks tick because a wheel is let go in small jumps.' }, { say: 'That is all.', done: true }]);
  assert.equal(steps.at(-1).done, true);
  assert.doesNotMatch(asked[0].at(-1).content, /lesson plan/i);
  assert.deepEqual(cleanLesson({ topic: 'x', plan: PLAN }).plan, PLAN);
});

test('numbers are read in figures and in words', () => {
  const v = s => numbersIn(s).map(n => n.value);
  assert.deepEqual(v('It is eight point six six metres, or 1,250.5 mm {2}'), [8.66, 1250.5]);
  assert.deepEqual(v('two hundred and five, then twenty-five, three fifteen, two and three'), [205, 25, 3, 15, 2, 3]);
  assert.deepEqual(v('three thousand two hundred'), [3200]);
});

test('answers are told from the numbers of the problem', () => {
  const plain = answersIn('x\n**ANSWERS:** x = 5 | $53.1^\\circ$ | mitochondria | yes').map(({ value, unit, text }) => (text ? { text } : { value, unit }));
  assert.deepEqual(plain, [{ value: 5, unit: '' }, { value: 53.1, unit: '°' }, { text: 'mitochondria' }]);
  const s = secretsOf({ topic: 'Solve 2x + 3 = 13', notes: 'ANSWERS: 5' });
  assert.equal(leaksIn('There are 5 blocks.', s).length, 0); // a small number is only the answer when it is said to be
  for (const t of ['so x = 5', 'x is {1} five', 'x equals 5']) assert.equal(leaksIn(t, s).length, 1, t);
  assert.equal(secretsOf({ topic: 'Solve 2x + 3 = 13', notes: 'ANSWERS: 5', history: [{ role: 'student', text: 'is it five?' }] }).length, 0);
  assert.equal(secretsOf({ topic: 'Where is ATP made?', notes: 'ANSWERS: mitochondria', history: [{ role: 'student', text: 'the mitochondrion' }] }).length, 0);
});

test('repeats, loose marks and wrong numbers are put right', () => {
  const l = { mode: 'topic', topic: 'Sharing apples', history: [] }, run = (s, before = []) => check(cleanStep(s), { lesson: l, before });
  const a = 'The heart pumps blood around the whole body all day.';
  assert.ok(alike(a, 'All day the heart pumps blood around the whole body.'));
  assert.ok(!alike('Three groups of four apples make twelve apples together.', 'Three groups of five apples make fifteen apples together.'));
  assert.equal(run({ say: a }, [{ say: a }]).step, null);
  assert.ok(run({ say: a, done: true }, [{ say: a }]).step.done); // the end is never lost
  assert.equal(run({ say: 'One {1} two {2} three {3}.', board: { type: 'list', items: ['a', 'b'] } }).step.say, 'One {1} two {2} three.');
  assert.equal(run({ say: 'Just {1} talk.' }).step.say, 'Just talk.');
  const sum = say => run({ say, board: { type: 'count', a: 12, op: '/', b: 3, what: 'apples' } }).step.say;
  assert.equal(sum('Twelve shared by three is {1} five.'), 'Twelve shared by three is {1} 4.');
  assert.equal(sum('Twelve shared by three is four.'), 'Twelve shared by three is four.');
  assert.equal(sum('There are three friends.'), 'There are three friends.');
  const calc = (say, expr, unit) => run({ say, board: { type: 'calc', expr, unit } }).step.say;
  assert.equal(calc('That gives fifty centimetres.', '1/2', 'm'), 'That gives fifty centimetres.');
  assert.equal(calc('That is about 2.3 metres.', '7/3', 'm'), 'That is about 2.3 metres.');
  assert.equal(calc('That is 2.8 metres.', '7/3', 'm'), 'That is 2.333 metres.');
  const time = (say, hour, minute) => { const b = run({ say, board: { type: 'clock', hour, minute } }).step.board; return [b.hour, b.minute]; };
  assert.deepEqual(time('It is quarter past four.', 4, 30), [4, 15]);
  assert.deepEqual(time('It is quarter to four.', 3, 45), [3, 45]);
  assert.deepEqual(time('First half past two, and now three o’clock.', 15, 0), [15, 0]);
  assert.match(run({ say: 'It lands ninety metres away.', board: { type: 'projectile', speed: 20, angle: 45 } }).step.say, /lands 40\.8 metres/);
});

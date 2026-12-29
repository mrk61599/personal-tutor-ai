import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SUBJECTS } from '../public/subjects.js';
import { samples } from '../public/sample.js';
import { cleanLesson, cleanRecap, cleanStep } from '../public/parse.js';
import { courseProgress, describe, GO, nameOf, shelf, stateOf } from '../public/progress.js';
import { Collection, partNames, toBoard } from '../lib/illustrator.js';
import { readyList } from '../lib/prompts.js';
import { mini } from '../lib/mini.js';
import { createServer } from '../server.js';

const drawings = new Collection({ drawings: new URL('../drawings', import.meta.url).pathname, saved: '/nowhere' });
const tutor = (...steps) => ({ role: 'tutor', steps }), student = text => ({ role: 'student', text });

test('all 22 subjects show real drawings, and each question leads the tutor to its drawing', () => {
  assert.equal(SUBJECTS.length, 22);
  assert.equal(new Set(SUBJECTS.map(s => s.id)).size, 22);
  const list = drawings.list();
  for (const s of SUBJECTS) {
    assert.ok(s.show.length >= 2 && s.ask.length >= 2, s.id);
    for (const [key, question] of s.show) {
      assert.ok(drawings.items.get(key)?.checked, key);
      const offered = readyList(list, question).split('Others, given')[0];
      assert.ok(offered.includes(` ${key}:`), `${key} is not offered for "${question}"`);
    }
  }
});

test('a miniature is a small, plain picture in chalk colours', () => {
  for (const [key, art] of drawings.items) {
    const s = mini(art);
    assert.match(s, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" viewBox="[\d.]+( [\d.]+){3}"|^<svg [^>]*viewBox="-?[\d. -]+"/, key);
    assert.doesNotMatch(s, /NaN|Infinity|undefined|<(?!\/?(svg|path)\b)/, key);
  }
  assert.equal(mini({ layers: [] }), null);
});

test('the server gives out miniatures of checked drawings only', async () => {
  const app = createServer({ provider: 'ollama', baseUrl: 'http://127.0.0.1:1', model: 'm', numCtx: 1, sourceChars: 10 });
  await new Promise(ok => app.listen(0, '127.0.0.1', ok));
  const at = p => fetch(`http://127.0.0.1:${app.address().port}${p}`);
  try {
    const good = await at('/mini/eye.svg');
    assert.equal(good.status, 200);
    assert.equal(good.headers.get('content-type'), 'image/svg+xml');
    assert.match(await good.text(), /^<svg /);
    for (const p of ['/mini/nothing-like-this.svg', '/mini/..%2Fserver.svg', '/mini/eye']) assert.equal((await at(p)).status, 404, p);
  } finally { app.close(); app.closeAllConnections(); }
});

test('the sample lessons are complete, and every board in them can be drawn', () => {
  assert.ok(samples.length >= 4);
  const kinds = new Set();
  for (const l of samples) {
    assert.ok(cleanLesson(structuredClone(l)), l.id);
    assert.equal(stateOf(l), 'finished', l.id);
    const recap = cleanRecap(structuredClone(l.recap));
    assert.equal(recap.quiz.length, l.recap.quiz.length, l.id);
    for (const s of l.history.flatMap(h => h.steps)) {
      if (!s.board) continue;
      kinds.add(s.board.type);
      const marks = [...s.say.matchAll(/\{(\d+)\}/g)].map(m => Number(m[1]));
      assert.deepEqual(marks, marks.map((_, i) => i + 1), s.say);
      if (s.board.type === 'drawing') {
        const names = s.board.parts.map(p => p.name), art = drawings.match(s.board.subject, names);
        assert.equal(art?.key, s.board.key);
        for (const n of names) assert.ok(partNames(art).includes(n), n);
        assert.equal(toBoard(art, names).parts.filter(p => p.name).length, names.length);
        assert.ok(marks.length <= names.length);
      } else assert.equal(cleanStep(structuredClone(s))?.board?.type, s.board.type, s.say);
    }
  }
  for (const k of ['drawing', 'fraction', 'numberline', 'projectile', 'graph', 'chart']) assert.ok(kinds.has(k), k);
});

test('the numbers in the ball sample are right', () => {
  const v = 20 * Math.SQRT1_2, g = 9.81, range = a => 400 * Math.sin(2 * a * Math.PI / 180) / g;
  assert.equal(v.toFixed(2), '14.14');
  assert.equal((2 * v / g).toFixed(2), '2.88');
  const bars = samples.find(l => l.id === 'ball').history[0].steps.find(s => s.board?.type === 'chart').board.bars;
  for (const b of bars) assert.equal(b.value, Number(range(parseFloat(b.label)).toFixed(1)));
});

test('how far a lesson got is read from the lesson itself', () => {
  const l = (...history) => ({ topic: 'x', history });
  assert.equal(stateOf(l()), 'new');
  assert.equal(stateOf(l(tutor({ say: '', board: { type: 'title', text: 'x' } }))), 'new');
  assert.equal(stateOf(l(tutor({ say: 'a' }, { say: 'b' }))), 'stopped');
  assert.equal(stateOf(l(tutor({ say: 'a', ask: true }))), 'question');
  assert.equal(stateOf(l(tutor({ say: 'a', done: true }))), 'finished');
  assert.equal(stateOf(l(tutor({ say: 'a', done: true }), student('and why?'))), 'stopped');
  assert.equal(stateOf(l(tutor({ say: 'a' }), student(GO), tutor({ say: 'b', done: true }))), 'finished');
  assert.equal(describe(l(tutor({ say: 'a' }, { say: 'b' }))), 'Stopped after step 2');
  assert.equal(describe(l(tutor({ say: 'a', done: true }))), 'Finished, 1 step');
});

test('old and damaged lessons stay on the shelf', () => {
  const odd = [{ id: 'a' }, { id: 'b', topic: 'B', history: null, updated: 'soon' }, { id: 'c', topic: 'C', history: [null, 'x', { role: 'tutor' }, { role: 'tutor', steps: [null] }], updated: 5 }];
  const { now, rest } = shelf(odd, [{ id: 'k' }]);
  assert.equal([now, ...rest].filter(Boolean).length, 4);
  assert.equal(nameOf(odd[0]), 'Lesson without a name');
});

test('the shelf offers the newest unfinished thing, and loses nothing', () => {
  const course = { id: 'k', title: 'Circuits', updated: 10, lessons: [{ title: 'one' }, { title: 'two' }, { title: 'three' }] };
  const lessons = [
    { id: '1', topic: 'one', courseRef: 'k/0', updated: 20, history: [tutor({ say: 'a', done: true })] },
    { id: '2', topic: 'two', courseRef: 'k/1', updated: 30, history: [tutor({ say: 'a' })] },
    { id: '3', topic: 'done', updated: 40, history: [tutor({ say: 'a', done: true })] },
  ];
  const at = courseProgress(course, lessons);
  assert.equal(at.done, 1); assert.equal(at.next, 1);
  const { now, rest } = shelf(lessons, [course]);
  assert.equal(now.go, '#/lesson/2/go');
  assert.deepEqual(rest.map(r => r.id), ['3', 'k', '1']);
  // Once lesson two is done, the course itself is next: it leads to lesson three.
  lessons[1].history[0].steps[0].done = true;
  assert.equal(shelf(lessons, [course]).now.href, '#/course/k');
  assert.equal(shelf([], []).now, null);
});

test('the page has no sideways traps and keeps its labels', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.match(html, /viewport-fit=cover/);
  assert.doesNotMatch(html, /user-scalable=no|maximum-scale/); // people may zoom
  for (const id of ['subjects', 'subject', 'samples', 'lessons', 'own', 'to-course', 'course-progress', 'picked']) assert.ok(html.includes(`id="${id}"`), id);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mend, stateOf } from '../public/progress.js';
import { samples } from '../public/sample.js';

const read = f => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
const html = read('index.html'), css = read('style.css'), app = read('app.js'), board = read('board.js');

test('an old or damaged lesson is put in order before it is opened', () => {
  for (const l of [{}, { topic: 5, history: 'x' }, { topic: 'T', history: {}, plan: { a: 1 }, recap: 'x' }]) {
    const m = mend({ id: 'a', ...l });
    assert.equal(typeof m.topic, 'string'); assert.deepEqual(m.history, []); assert.equal(m.plan, undefined); assert.equal(m.recap, undefined);
  }
  const m = mend({ topic: 'Old', plan: 'one; two', history: [null, 'x', { role: 'tutor' }, { role: 'robot' }, { role: 'student' },
    { role: 'tutor', steps: [null, 's', { say: 7 }, { say: 'd', board: { type: 'drawing', subject: 'heart' } }, { say: 'q', board: 'x' }, { say: 'z', done: true }] }] });
  assert.deepEqual(m.history.map(h => h.role), ['tutor', 'student', 'tutor']);
  assert.equal(m.history[1].text, '');
  const steps = m.history[2].steps;
  assert.deepEqual(steps.map(s => s.say), ['7', 'd', 'q', 'z']);
  assert.deepEqual(steps[1].board.parts, []);
  assert.ok(!('board' in steps[2]));
  assert.deepEqual(m.plan.map(p => p.point), ['one', 'two']);
  assert.equal(stateOf(m), 'finished');
});

test('a good lesson is not changed by that', () => {
  for (const l of samples) assert.deepEqual(JSON.parse(JSON.stringify(mend(structuredClone(l)))), JSON.parse(JSON.stringify(l)), l.id);
});

test('the settings survive a browser without storage', () => {
  // Reading or writing localStorage throws in some private windows, and that must never stop the page.
  for (const m of app.matchAll(/localStorage\.\w+/g)) assert.match(app.slice(Math.max(0, m.index - 60), m.index), /try \{/);
});

test('the lesson header fits one row of a phone, and keeps its full words for a screen reader', () => {
  assert.match(html, /<summary>Save<span class="extra"> or share<\/span><\/summary>/);
  assert.match(html, /Recap<span class="extra"> and quiz<\/span>/);
  assert.match(css, /\.extra \{ position: absolute;[^}]*clip-path/); // out of sight, not taken away
  const voices = [...html.match(/<select id="voice">.*?<\/select>/s)[0].matchAll(/<option[^>]*>([^<]+)/g)].map(m => m[1]);
  assert.equal(voices.length, 4);
  for (const v of voices) assert.ok(v.length <= 14, `${v} is cut off in the header of a phone`);
});

test('a phone gets its own, narrower pictures, and the sizes agree with the style sheet', () => {
  // board.js keeps words inside the picture, so it must know how large style.css makes them.
  const sizes = JSON.parse(board.match(/phone\?\.matches && W >= 500 \? (\{[^}]+\})/)[1].replace(/(\d+):/g, '"$1":'));
  for (const [n, px] of Object.entries(sizes)) {
    const rule = [...css.matchAll(/:not\(\[viewBox\^='0 0 4'\]\) ([^{]*)\{ font-size: ([\d.]+)px/g)].find(m => m[1].includes(`font-size="${n}"`));
    assert.equal(Number(rule?.[2]), px, `size ${n}`);
  }
  assert.match(css, /min-width: 561px\) and \(max-width: 1000px\) and \(max-height: 500px\) and \(orientation: landscape\)/); // not an upright phone with its keyboard open
});

test('a person is not drawn for a thing, only for people', async () => {
  const { chooseIcon } = await import('../lib/icons.js');
  for (const x of ['Blood flowing|user', 'Blood flow|users', 'Water|user']) assert.equal(chooseIcon(x), 'droplet', x);
  for (const x of ['Family|users', 'Factory workers|users', 'Third Estate|users', 'Clergy|user']) assert.match(chooseIcon(x), /^user/, x);
  assert.equal(chooseIcon('Voters|users'), 'ballot');
  assert.equal(chooseIcon('Happy|mood-happy'), 'mood-happy');
});

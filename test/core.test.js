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

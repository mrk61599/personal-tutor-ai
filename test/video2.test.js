import test from 'node:test';
import assert from 'node:assert/strict';
import { outlines } from '../public/trace.js';
import { schedule } from '../public/timing.js';
import { sayOnce, strayed } from '../lib/speech.js';

test('the separate lines of one path stay separate in a video', () => {
  assert.deepEqual(outlines('M10 10h.1M14 10h.1'), ['M10 10h0.1', 'M14 10h0.1']);
  assert.deepEqual(outlines('M0 0h5m3 0h5'), ['M0 0h5', 'M8 0h5']); // relative moves start where the line before ended
  assert.deepEqual(outlines('M5 5a2 2 0 1 0 4 0a2 2 0 10-4 0zm10 0l1 1'), ['M5 5a2 2 0 1 0 4 0a2 2 0 1 0 -4 0Z', 'M15 5l1 1']);
  assert.deepEqual(outlines('m1 1 2 0V9H0ZL3 3'), ['M1 1l2 0V9H0Z', 'M1 1L3 3']);
  assert.deepEqual(outlines('M1-2.5.5L3 3M9 9'), ['M1 -2.5L3 3']); // odd input is survived, a move alone is no line
  assert.deepEqual(outlines(''), []);
});

test('the first row of a table is part 1, the head comes before it', () => {
  const say = 'Look at this. {1} Mercury is quick. {2} Earth is slower.', a = schedule(say, 3, 9, [], 1), b = schedule(say, 2, 9, [], 1);
  assert.equal(a[0].at, 0);
  assert.ok(a[1].at > 1.5 && a[2].at > a[1].at + 1);
  assert.equal(b[0].at, 0); // the marks count the head too: nothing is moved
  assert.ok(b[1].at > 4);
});

test('a voice that answers instead of reading is noticed', () => {
  const line = 'How much blood is that? Seventy beats a minute, times seventy millilitres, is nearly five litres.';
  assert.ok(strayed(line, 'Yes, that calculation is correct. An average'));
  assert.ok(strayed('Warum schwimmt Eis? Denk an ein Glas Wasser.', 'Eis hat eine geringere Dichte als'));
  assert.ok(!strayed(line, ' How much blood is that? Seventy beats'));
  assert.ok(!strayed(line, 'How much')); // too little to tell
  assert.ok(!strayed('Now 3 + 4 = 7, and that is the sum we wanted.', 'Now three plus four equals seven, and that is the sum'));
  assert.ok(!strayed('पानी क्यों उबलता है? आग पर रखे बर्तन को सोचो।', 'pani kyon ubalta hai aag par')); // written in another script
});

test('long silences are cut, short pauses are kept', () => {
  const sound = (...parts) => Buffer.concat(parts.map(s => { const a = new Int16Array(Math.abs(s) * 24000); if (s > 0) for (let i = 0; i < a.length; i++) a[i] = 5000 * Math.sin(i / 9); return Buffer.from(a.buffer); }));
  const hear = (text, pcm) => { let n = 0, over = false; const o = sayOnce(text, b => { n += b.length; }); for (let i = 0; i < pcm.length && !over; i += 7001) over = o.push(pcm.subarray(i, i + 7001)); if (!over) o.end(); return +(n / 48000).toFixed(1); };
  const line = 'The far planet feels a weaker pull, so it moves more slowly.';
  assert.equal(hear(line, sound(5, -27)), 5.3);
  assert.equal(hear(line, sound(2.5, -0.6, 2.5, -0.2)), 5.8);
  assert.equal(hear(line, sound(1, -2.5, 4, -0.3)), 6.8);
});

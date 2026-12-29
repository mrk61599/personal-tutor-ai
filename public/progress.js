// What a saved lesson or course says about how far the student got. It is worked out from the lesson itself,
// so lessons saved by older versions of the app need no change.
import { cleanRecap } from './parse.js';
import { cleanPlan } from './plan.js';

export const GO = 'Please go on.'; // sent when the student only listens; never shown on the board
export const nameOf = l => l?.title || l?.topic || 'Lesson without a name';

// Lessons saved by an old version, or damaged on the way, are put in order before they are opened. What cannot be read is left out.
export function mend(l) {
  l.topic = typeof l.topic === 'string' ? l.topic : '';
  l.history = entries(l).filter(h => h.role === 'student' || h.role === 'tutor').map(h => (h.role === 'student' ? { ...h, text: String(h.text ?? '') } : { ...h, steps: stepsOf(h).filter(s => typeof s === 'object').map(s => {
    const { board: b, ...rest } = s;
    if (!b || typeof b !== 'object' || typeof b.type !== 'string') return { ...rest, say: String(s.say ?? '') };
    return { ...s, say: String(s.say ?? ''), board: b.type === 'drawing' && !Array.isArray(b.parts) ? { ...b, parts: [] } : b };
  }) }));
  if (l.plan) l.plan = cleanPlan(l.plan) ?? undefined;
  if (l.recap) l.recap = cleanRecap(l.recap) ?? undefined;
  return l;
}

const entries = l => (Array.isArray(l?.history) ? l.history : []).filter(h => h && typeof h === 'object');
const stepsOf = h => (Array.isArray(h.steps) ? h.steps.filter(Boolean) : []);
// The title goes up by itself, so it is not something the student has seen explained.
export const stepCount = l => entries(l).flatMap(stepsOf).filter(s => s.board?.type !== 'title' || s.say).length;

// new: nothing was taught yet. question: the tutor waits for an answer. stopped: there is more to come. finished: the tutor was done.
export function stateOf(l) {
  if (!stepCount(l)) return 'new';
  const last = entries(l).at(-1);
  if (last.role === 'student') return 'stopped'; // it asked something and left before the answer
  const step = stepsOf(last).at(-1);
  return step?.done ? 'finished' : step?.ask ? 'question' : 'stopped';
}

export function describe(l) {
  const n = stepCount(l);
  return { new: 'Not started yet', question: 'The tutor is waiting for your answer', stopped: `Stopped after step ${n}`, finished: `Finished, ${n} step${n === 1 ? '' : 's'}` }[stateOf(l)];
}

// Each lesson of a course with the saved lesson that belongs to it. "next" is the first one that is not finished, or -1.
export function courseProgress(c, saved) {
  const list = (Array.isArray(c?.lessons) ? c.lessons : []).map((plan, i) => {
    const lesson = saved.find(l => l.courseRef === `${c.id}/${i}`) ?? null;
    return { plan, lesson, state: lesson ? stateOf(lesson) : 'new' };
  });
  return { list, done: list.filter(x => x.state === 'finished').length, next: list.findIndex(x => x.state !== 'finished') };
}

const time = x => Number(x?.updated) || 0;
// Everything on the shelf, newest first, and the one thing to go on with.
export function shelf(lessons, courses) {
  const items = [...courses.map(c => {
    const at = courseProgress(c, lessons), used = Math.max(time(c), ...at.list.map(x => time(x.lesson)));
    return { kind: 'course', id: c.id, name: nameOf(c), used, open: at.next >= 0, href: `#/course/${c.id}`, about: `Course, ${at.done} of ${at.list.length} lessons finished`, done: at.done, total: at.list.length };
  }), ...lessons.map(l => {
    const state = stateOf(l), open = state !== 'finished';
    return { kind: 'lesson', id: l.id, name: nameOf(l), used: time(l), open, href: `#/lesson/${l.id}`, go: `#/lesson/${l.id}/go`, about: describe(l) };
  })].sort((a, b) => b.used - a.used || (a.kind === 'lesson' ? -1 : 1)); // a course is as new as its newest lesson: the lesson itself comes first
  const now = items.find(i => i.open) ?? null;
  return { now, rest: items.filter(i => i !== now) };
}

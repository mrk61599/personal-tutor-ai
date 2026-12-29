// The lesson plan: every thing the student asked for as its own point, in teaching order, and how far the lesson has come.
// The model writes it, so it may be missing, odd or half finished: whatever can be read is kept.
const line = (v, max) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/[\s`]+/g, ' ').replace(/^\s*(?:\d{1,2}[.)]|[-•*])\s+/, '').trim().slice(0, max) : '');
export const MOST_POINTS = 12;

export function cleanPlan(raw) {
  for (let i = 0; i < 2 && raw && typeof raw === 'object' && !Array.isArray(raw); i++) raw = raw.plan ?? raw.points;
  if (typeof raw === 'string') raw = raw.split(/\n|;/);
  if (!Array.isArray(raw)) return null;
  const points = [];
  for (const p of raw) {
    const o = p && typeof p === 'object' ? p : { point: p }, name = (/^\d+$/.test(line(o.point, 80)) ? line(o.idea, 80) : '') || line(o.point, 80) || line(o.name, 80) || line(o.title, 80) || line(o.idea, 80);
    if (!name || points.some(q => q.point.toLowerCase() === name.toLowerCase())) continue;
    const idea = line(o.idea, 200), picture = line(o.picture, 60);
    points.push({ point: name, ...(idea && idea !== name && { idea }), ...(picture && { picture }) });
    if (points.length === MOST_POINTS) break;
  }
  return points.length ? points : null;
}

const cut = new Intl.Segmenter(undefined, { granularity: 'word' });
const DULL = new Set('the and for how why what when who with from into this that does are was its you your can not has have works work'.split(' '));
export const wordsOf = s => [...cut.segment(String(s).replace(/\{\d+\}/g, ' ').toLowerCase())].filter(w => w.isWordLike).map(w => w.segment.replace(/(?<=\p{L}{3})(?<!s)s$/u, '')).filter(w => (/^\p{ASCII}+$/u.test(w) ? w.length > 2 || /\d/.test(w) : true) && !DULL.has(w));

// The words that tell a point from the others: "half" in "half past" next to "quarter past".
function ownWords(plan, i) {
  const mine = [...new Set(wordsOf(plan[i].point))], others = new Set(plan.flatMap((p, k) => (k === i ? [] : wordsOf(p.point)))), own = mine.filter(w => !others.has(w));
  return own.length ? own : mine;
}

// A picture as the words on it, without its strokes.
const onBoard = b => (b ? JSON.stringify(b, (k, v) => (['strokes', 'img', 'd', 'type'].includes(k) ? undefined : v)) : '');

// How many of these steps teach this point. The tutor numbers its steps, but small models number them badly, so the words
// count too, for a bit less. A sentence that only announces a point is no step about it.
function stepsOn(plan, i, steps, aim) {
  const own = ownWords(plan, i);
  // A tutor that numbers nothing at all is teaching what it was sent to teach.
  if (i === aim && !steps.some(s => s.point)) return steps.filter(s => s.board).length;
  return steps.reduce((sum, s) => {
    if (s.point === i + 1) return sum + 1;
    const have = s.board && own.length ? new Set(wordsOf(`${s.say ?? ''} ${onBoard(s.board)}`)) : null;
    return have && own.filter(w => have.has(w)).length * 2 >= own.length ? sum + (s.point ? 0.6 : 1) : sum;
  }, 0);
}
const ENOUGH = 3; // steps, before a point of a lecture is really explained: one sentence in passing is not teaching

// The app itself says this when the student only listens.
export const isGo = h => !h || /^Please go on\b/.test(h.text ?? '');
// How often the tutor is sent back to one point before the lesson goes on without it.
const TRIES = { topic: 2, dialogue: 6 };

// Worked out anew from what is on the board, so an interrupted or restored lesson is always right.
// In a lecture a point is taught once it was explained. In homework and exams the student must have answered as well.
export function progress(plan, history = [], mode = 'topic') {
  if (!plan?.length) return null;
  const dialogue = mode !== 'topic', points = plan.map(p => ({ ...p, taught: false, tries: 0, steps: 0 })), most = dialogue ? TRIES.dialogue : TRIES.topic, open = p => !p.taught && p.tries < most;
  let over = 0; // parts since everything was taught, or since the last question
  history.forEach((h, n) => {
    if (h.role !== 'tutor') { if (!isGo(h)) over = 0; return; }
    const steps = (h.steps ?? []).filter(s => s.say), after = history[n + 1];
    if (!steps.length) return;
    if (!points.some(open) && !after?.interrupted) over++;
    const aim = points.find(open);
    if (aim && !after?.interrupted) aim.tries++;
    if (dialogue && !(after?.role === 'student' && !after.interrupted)) return;
    points.forEach((p, i) => { p.steps += stepsOn(plan, i, steps, points.indexOf(aim)); if (p.steps > (dialogue ? 0.9 : ENOUGH - 0.01)) p.taught = true; });
  });
  const left = points.map((p, i) => ({ ...p, n: i + 1 })).filter(open);
  return { points, left, next: left[0] ?? null, over };
}

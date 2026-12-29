import { findPicture } from './pictures.js';
import { animate, chalkAt, follow, parts, render, rich, inLanguage, wakeUp } from './board.js';
import { BREATH, captions, headRow, NEW_IDEA, schedule, unmark } from './timing.js';
import { cleanLesson } from './parse.js';
import { progress } from './plan.js';
import { readFile, readLink } from './sources.js';
import { samples } from './sample.js';
import { bar, drawSamples, drawShelf, drawSubjects } from './home.js';
import { courseProgress, GO, mend, nameOf, stateOf } from './progress.js';
import './screen.js';
import * as store from './store.js';
import * as voice from './voice.js';
import { fileName, saveJson, savePng, saveVideo } from './export.js';

const $ = s => document.querySelector(s);
const make = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
const newId = () => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;

let unsaved = false;    // the browser has no room or allows no storage: said once, not at every step
let warned = false;     // the notice about the smaller model is shown once
let lesson = null;      // the lesson on screen
let turn = 0;           // goes up whenever playback must stop, so older work knows to give up
let request = null;     // the model call in progress
let drawing = new AbortController(); // the drawings being made for it
let paused = false, resume = null, playing = false;
let attached = [];
let courseRef = null;

/* ---------- small helpers ---------- */
function notice(text) { $('#notice').textContent = text ?? ''; $('#notice').hidden = !text; }

async function post(url, body, signal) {
  let res;
  try { res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal }); }
  catch (e) { if (e.name === 'AbortError') throw e; throw new Error('The tutor server is not running. Start it with: npm start'); }
  if (version && res.headers.get('x-app-version') !== version) notice('The app has been updated. Refresh this page to use the new version.');
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Something went wrong.');
  return url === '/api/turn' ? res : res.json();
}
const version = document.querySelector('meta[name=app-version]')?.content;
const payload = l => ({ topic: l.topic, mode: l.mode, level: l.level, language: l.language, notes: l.notes, plan: l.plan, source: l.source, images: l.images, web: prefs.pictures !== 'off', history: l.history.map(h => (h.steps ? { ...h, steps: h.steps.map(s => (s.board?.img ? { ...s, board: { ...s.board, img: undefined } } : s)) } : h)) });
async function keep(l = lesson) {
  if (l.sample) return;
  l.updated = Date.now();
  try { await store.put('lessons', l); store.protect(); unsaved = false; }
  catch { if (!unsaved) notice('This browser keeps nothing just now, so this lesson will be gone when you close the page. To keep it, use Save, then Lesson file.'); unsaved = true; }
}

/* ---------- settings ---------- */
// Some private windows and strict settings allow no storage at all. The app works without it, but remembers nothing.
const remembered = () => { try { return JSON.parse(localStorage.getItem('prefs')) ?? {}; } catch { return {}; } };
const prefs = { voice: 'teacher', rate: '1', level: 'high school', language: 'English', pictures: 'on' };
$('#language').append(...Object.keys(voice.LANGS).map(l => make('option', l)));
const before = remembered();
for (const k of Object.keys(prefs)) {
  const e = $(`#${k}`);
  if ([...e.options].some(o => o.value === before[k])) prefs[k] = before[k]; // only what can still be chosen
  e.value = prefs[k];
  $(`#${k}`).addEventListener('change', e => { prefs[k] = e.target.value; try { localStorage.setItem('prefs', JSON.stringify(prefs)); } catch { /* not remembered */ } if (k === 'voice') loadVoice(); });
}
function loadVoice() {
  if (prefs.voice !== 'kokoro') return Promise.resolve();
  notice('Loading the natural voice. The first time downloads about 92 MB.');
  return voice.kokoro.load(p => notice(`Downloading the natural voice: ${Math.round(p)}%`)).then(() => notice(''), e => {
    notice(`${e.message}. Using the built-in voice instead.`);
    prefs.voice = $('#voice').value = 'browser';
  });
}

/* ---------- player ---------- */
const gate = () => (paused ? new Promise(ok => { const prev = resume; resume = () => { prev?.(); ok(); }; }) : undefined);
function setPaused(v) {
  paused = v;
  $('#pause').textContent = v ? 'Resume' : 'Pause';
  $('#board').classList.toggle('paused', v);
  if (v) voice.pause(); else { if (playing) tabs.postMessage('speaking'); voice.resume(); const r = resume; resume = null; r?.(); }
}
function halt() {
  turn++;
  request?.abort(); request = null;
  drawing.abort(); drawing = new AbortController();
  playing = false;
  voice.stop(); voice.drop();
  chalk.hidden = true;
  setPaused(false);
  $('#board .waiting')?.remove();
}
const buttons = () => { $('#pause').disabled = !playing; };

function addToBoard(node) {
  const b = $('#board');
  b.append(node);
  const top = node.offsetTop - b.offsetTop, tall = node.offsetHeight > b.clientHeight;
  b.scrollTo({ top: tall ? top - 20 : top + node.offsetHeight - b.clientHeight + 40 });
}
function waiting(text) { $('#board .waiting')?.remove(); if (text) addToBoard(make('p', text, 'block waiting')); }
function studentLine(text) { addToBoard(make('p', text, 'block student')); }

const chalk = make('div', undefined, 'chalk'); chalk.hidden = true; document.body.append(chalk);
const calm = matchMedia('(prefers-reduced-motion: reduce)');

const iconsFor = async names => (await post('/api/icons', { names }, AbortSignal.timeout(5000)).catch(() => ({ icons: [] }))).icons;

// Draws something that is not in the collection. A quick model and a careful one start together. Every result is looked at,
// and one with mistakes goes back to be corrected. The step uses the best one there is when its turn comes.
// A browser allows six requests at a time to one server, and a drawing can take minutes. So there is one line for the quick
// model and one for the careful one, and the voice and the lesson itself always get through.
const lines = { quick: Promise.resolve(), careful: Promise.resolve() };
function inLine(which, signal, work) {
  const job = lines[which].then(() => { signal.throwIfAborted(); return work(); });
  lines[which] = job.catch(() => {});
  return job;
}
async function illustrate(board, item) {
  const { signal } = item, within = ms => AbortSignal.any([signal, AbortSignal.timeout(ms)]);
  const about = { subject: board.subject ?? board.search, parts: (board.parts ?? []).map(p => p.name).filter(Boolean) };
  const attempt = how => inLine(how.better ? 'careful' : 'quick', signal, async () => {
    const { draft, known, ...art } = await post('/api/draw', { ...about, ...how }, within(how.better ? 175_000 : 65_000));
    let seen = { points: known ? 10 : 6, wrong: [] };
    if (!known) try { seen = await post('/api/judge', { draft, sheet: await (await import('./export.js')).snapshot(await render(art)) }, within(20_000)); } catch { /* nobody could look */ }
    if (seen.points >= GOOD_ENOUGH && !(item.best?.points > seen.points)) item.best = { art, points: seen.points };
    return { draft, ...seen };
  });
  const quick = attempt({}), fixed = quick.then(q => (q.points < 9 && q.wrong.length ? attempt({ fix: q.draft }) : q)), careful = attempt({ better: true });
  const shown = p => p.then(() => item.best?.art ?? Promise.reject(new Error('Not good enough to show')));
  return Promise.any([quick, fixed, careful].map(shown));
}
const GOOD_ENOUGH = 6;
const put = (board, art) => { for (const k of ['search', 'kind', 'caption', 'strokes', 'img', 'ready']) delete board[k]; return Object.assign(board, art); };

// Pictures that need another request are started as soon as the tutor mentions them.
async function finishBoard(board, say, item) {
  if (board?.type === 'icons' && !board.items.some(i => i.strokes.length)) { const found = await iconsFor(board.items.map(i => `${i.label}|${i.icon}`)); board.items.forEach((i, k) => { i.strokes = found[k] ?? []; }); }
  if (board?.type === 'photo' && !board.img) {
    const found = prefs.pictures === 'off' ? null : await findPicture(board, say).catch(() => null);
    if (found && !found.person) return Object.assign(board, found);
    if (found?.person || board.kind === 'person') { board.strokes = []; return board; } // a face is never made up
    const note = board.caption, art = await illustrate(board, item).catch(() => null); // no useful picture anywhere: draw it
    if (item.signal.aborted) return board; // interrupted: it is looked for again next time
    if (art) put(board, { ...art, ...(note && { note }) }); else [board.strokes] = await iconsFor([board.search]);
  }
  if (board?.type === 'drawing' && !board.parts.some(p => p.strokes.length)) {
    const art = await illustrate(board, item).catch(() => null);
    if (art) put(board, art); else if (!item.signal.aborted) await asIcons(board);
  }
  return board;
}
// A few simple icons, when a drawing is late or did not work out.
async function asIcons(board) {
  const names = [board.subject ?? board.search, ...(board.parts ?? []).map(p => p.name)].filter(Boolean), found = await iconsFor(names.slice(0, 6));
  const items = names.slice(0, 6).map((label, i) => ({ icon: label.slice(0, 40), n: 1, label: label.slice(0, 40), strokes: found[i] ?? [] })), good = items.slice(1).filter(i => i.strokes.length);
  const known = items.filter(i => i.strokes.length), show = good.length > 1 ? good.slice(0, 5) : known.slice(0, 1);
  for (const k of Object.keys(board)) if (k !== 'note') delete board[k];
  return Object.assign(board, show.length ? { type: 'icons', items: show, arrows: false } : { type: 'list', items: names }); // better the names than empty circles
}
const LATE = 9000; // how long the lesson waits for a drawing once the voice is ready
async function boardInTime(item) {
  const live = item.step.board;
  if (!live) return live;
  const late = Symbol('late'), got = await Promise.race([item.board, new Promise(ok => setTimeout(ok, LATE, late))]);
  // What stands in for a late picture is only for now. The step itself keeps the real one, for the next time.
  if (got === late) return live.kind === 'person' ? { ...live, strokes: [] } : asIcons(structuredClone(live));
  if (item.best && live.type === 'drawing' && live.key !== item.best.art.key) put(live, item.best.art);
  return live;
}
// Voice and picture are made together, ahead of time, so nothing waits once the step begins.
const ready = (step, signal = drawing.signal) => { const item = { step, clip: null, best: null, signal }; item.board = finishBoard(step.board, step.say, item); return item; };
const speakSoon = item => { if (item) item.clip ??= voice.prepare(item.step.say ?? '', { language: lesson.language, engine: prefs.voice }); };
const AHEAD = 2; // steps voiced early: enough to never wait, few enough not to waste the free limit

// Draws a step, or goes back to the same picture if it is still close by on the board.
async function draw(data) {
  const key = data.ready ?? data.key, last = key && [...$('#board').querySelectorAll('.block:not(.waiting)')].slice(-4).findLast(n => n.dataset.ready === key);
  const up = await follow(data, last);
  const what = data.text ?? data.lines?.[0] ?? data.label ?? data.name ?? data.subject ?? data.search;
  up.block.dataset.about = what ? `"${String(what).slice(0, 80)}"` : `the ${data.type}`;
  return up;
}
const putUp = ({ block, old }) => { if (old?.isConnected) { old.replaceWith(block); block.scrollIntoView({ block: 'center' }); } else addToBoard(block); };

async function playStep(item, my, onShow) {
  speakSoon(item);
  const { step } = item;
  let clip = await item.clip;
  const data = await boardInTime(item);
  if (prefs.rate !== '1') await clip.whole; // only a finished clip can be sped up without changing the pitch
  if (clip.broken) { item.clip = null; speakSoon(item); clip = await item.clip; }
  if (my !== turn) return;
  let block = null, up = null, moves = [];
  if (data) {
    up = await draw(data);
    block = up.block;
    if (my !== turn) return;
  }
  await gate();
  if (my !== turn) return;
  waiting('');
  onShow?.();
  if (block) {
    putUp(up);
    animate(block, data.type, schedule(step.say ?? '', parts(block, data.type).length, clip.duration, clip.quiet, headRow(block, data.type)), clip.duration);
    moves = block.getAnimations({ subtree: true });
    moves.forEach(m => m.pause());
  }
  const lines = captions(step.say ?? '', clip.duration, clip.quiet);
  let shown = null;
  const done = await voice.perform(clip, {
    rate: Number(prefs.rate),
    onTick(t) {
      if (my !== turn) return;
      for (const m of moves) m.currentTime = t * 1000; // the voice is the clock
      const text = lines.findLast(l => l.at <= t + 0.05)?.text ?? '';
      if (text !== shown) $('#caption').textContent = shown = text;
      const tip = block && !calm.matches ? chalkAt(block, t) : null, box = $('#board').getBoundingClientRect();
      chalk.hidden = !tip || tip.y < box.top || tip.y > box.bottom;
      if (tip) chalk.style.transform = `translate(${tip.x}px, ${tip.y}px) rotate(32deg)`;
    },
  });
  if (my !== turn || !done) return;
  chalk.hidden = true;
  moves.forEach(m => m.finish());
}

// The points of the lesson and which of them are taught. A part that is still being told does not count yet.
function showPlan(l, telling) {
  if (l !== lesson) return;
  const points = progress(l.plan, l.history.filter(h => h !== telling), l.mode)?.points ?? [], now = points.findIndex(p => !p.taught);
  $('#plan').hidden = !points.length;
  $('#plan summary').textContent = `Plan: ${points.filter(p => p.taught).length} of ${points.length}`;
  $('#plan ol').replaceChildren(...points.map((p, i) => {
    const e = make('li', p.point, p.taught ? 'taught' : '');
    if (i === now) e.setAttribute('aria-current', 'step');
    if (p.taught) e.append(make('span', ' (taught)', 'unseen'));
    return e;
  }));
}

async function* readSteps(res) {
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buf += value;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (line) yield JSON.parse(line); }
  }
}

// Only one tab speaks: starting here pauses the lesson in any other tab.
const tabs = new BroadcastChannel('personal-tutor');
tabs.onmessage = () => { if (playing && !paused) setPaused(true); };

// The pauses between steps.
async function breathe(seconds, my) {
  for (let left = seconds * 1000 / Number(prefs.rate); left > 0 && my === turn; left -= 50) { await gate(); await new Promise(ok => setTimeout(ok, 50)); }
}

const MOST_TURNS = 16; // a lecture ends here even if the tutor would go on
// Models like to stop early. A lecture has at least this many parts, and more when detail or study material is involved.
// With a plan the server sees to it that every point is taught, so fewer are enough then.
const DETAIL = /detail|thorough|in depth|everything|full|whole|chapter|step by step/i;
const leastTurns = l => (DETAIL.test(l.topic) ? (l.plan?.length ? Math.min(6, Math.max(3, l.plan.length)) : 6) : l.plan?.length ? 2 : l.source || l.images?.length ? 4 : 3);
const READ_OUT = 320; // letters of a problem that is read aloud

// The tutor teaches: each step plays while later ones are still being written.
// "Explain it" is a lecture, so the next part is asked for before the current one runs out.
async function tutorTurn() {
  halt();
  const my = turn, l = lesson, lecture = l.mode === 'topic';
  playing = true; buttons();
  tabs.postMessage('speaking');
  request = new AbortController();
  const { signal } = request;
  $('#caption').textContent = '';
  const queue = [], told = [...l.history]; // told: everything the tutor has written, played or not
  let ended = false, failure = null, wake = null, finished = false, turns = 0, thinking = null, early = false;
  // Homework is worked out first, or nobody would know what must stay a secret. Lectures and exams start at once, and the notes help from the second part on.
  const think = () => (l.notes ? null : (thinking ??= post('/api/notes', payload(l), signal).then(r => { l.notes = r.notes; return keep(l); })));

  // Asks for one part of the lesson and fills the queue with its steps.
  const write = async titled => {
    ended = false; turns++;
    const entry = { role: 'tutor', steps: [] }, all = [];
    try {
      const res = await post('/api/turn', { ...payload(l), history: payload({ ...l, history: told }).history, titled }, signal);
      for await (const s of readSteps(res)) {
        if (s.notice) { if (!warned) notice(s.notice); warned = true; continue; }
        if (s.error) throw new Error(s.error);
        if (s.plan) { l.plan = s.plan; showPlan(l); keep(l); continue; }
        if (s.done && !s.say && !s.board) { if (all.length) all.at(-1).done = true; continue; } // only the news that this was the end
        if (s.board?.type === 'title') {
          if (!titled && !all.length) { l.title = s.board.text; if (my === turn) $('#lesson-title').textContent = l.title; }
          else { delete s.board; if (!s.say) continue; } // a title is up already
        }
        all.push(s);
        queue.push(Object.assign(ready(s), { entry })); // the same item: a better drawing may still be added to it
        queue.slice(0, AHEAD).forEach(speakSoon); wake?.();
      }
      // Small models flag every step; only the last one can be the question or the end.
      all.slice(0, -1).forEach(s => { delete s.ask; delete s.done; });
      const asked = l.history.some(h => h.role === 'student' && h.text !== GO); // a question mid-lesson needs no minimum
      if (lecture) all.forEach(s => { delete s.ask; });
      if (lecture && !asked && turns < leastTurns(l)) all.forEach(s => { if (s.done) { delete s.done; early = true; } });
      finished = !lecture || !all.length || !!all.at(-1).done || turns >= MOST_TURNS;
      told.push({ role: 'tutor', steps: all });
    } catch (e) { failure = e; }
    ended = true; wake?.();
  };
  const goOn = async () => { ended = false; told.push({ role: 'student', text: early ? `${GO} You ended too early: teach the parts of the subject and material you have not taught yet, in more depth, with worked examples. Do not sum up again.` : GO }); early = false; await think()?.catch(() => {}); if (my === turn) await write(true); };

  try {
    // The title goes up at once, while the tutor is still thinking. With study material, the tutor reads it and names the subject.
    const first = !l.history.length, titled = !first || !(l.source || l.images?.length);
    const opening = { role: 'tutor', steps: [] };
    const atOnce = l.mode !== 'homework' || l.notes;
    if (atOnce) write(titled).then(() => { if (!failure) think()?.catch(() => {}); });
    else think().then(() => (my === turn ? write(titled) : null)).catch(e => { failure = e; ended = true; wake?.(); });
    if (first && titled) {
      const text = l.topic.length > 70 ? `${l.topic.slice(0, 70).replace(/\s+\S*$/, '')}…` : l.topic, title = { say: '', board: { type: 'title', text } };
      opening.steps.push(title); l.history.push(opening);
      // A problem is read aloud first, as any tutor does. Meanwhile it is worked out.
      const problem = l.mode === 'homework' && l.topic.length <= READ_OUT ? { ...title, say: l.topic } : title;
      await playStep(ready(problem), my);
      if (my !== turn) return;
    }
    if (!queue.length) waiting(!atOnce && !l.notes ? 'Working it through first…' : titled ? 'Picking up the chalk…' : 'Reading your material…');
    let last = null;
    for (;;) {
      if (ended && !failure && !finished && queue.length <= 3) goOn();
      while (!queue.length && !ended) await new Promise(ok => { wake = ok; });
      if (my !== turn) return;
      const next = queue.shift();
      if (!next) { if (finished || failure) break; continue; }
      queue.slice(0, AHEAD).forEach(speakSoon);
      last = next.step;
      await playStep(next, my, () => { // it belongs to the lesson from the moment it is on the board
        if (!l.history.includes(next.entry)) {
          if (l.history.at(-1)?.role === 'tutor' && l.history.at(-1) !== opening) l.history.push({ role: 'student', text: GO });
          l.history.push(next.entry);
        }
        next.entry.steps.push(next.step);
        showPlan(l, next.entry);
      });
      if (my !== turn) { keep(l); return; }
      if (queue[0]?.entry !== next.entry && (queue.length || ended)) showPlan(l);
      keep(l);
      if (queue.length || !finished) await breathe(queue.length && queue[0].entry === next.entry ? BREATH : NEW_IDEA, my);
      if (my !== turn) return;
    }
    if (failure) throw failure;
    if (last?.done) { $('#caption').textContent += ' That is the lesson. Ask anything else, or open the recap.'; }
    $('#answer').placeholder = last?.ask ? 'Your answer' : 'Ask, or press Send to go on';
    if (last?.ask) $('#answer').focus({ preventScroll: true });
  } catch (e) {
    if (my !== turn || e.name === 'AbortError') return;
    waiting('');
    const why = e instanceof TypeError ? 'The connection to the tutor broke off.' : e.message;
    $('#caption').textContent = `${why.replace(/([^.!?])$/, '$1.')} Press Send to go on.`;
  } finally { if (my === turn) { playing = false; buttons(); } }
}

async function replay() {
  if (!lesson?.history.some(h => h.steps?.length)) return notice('There is nothing to replay yet.');
  halt();
  const my = turn;
  $('#board').replaceChildren();
  showPhotos();
  playing = true; buttons();
  tabs.postMessage('speaking');
  for (const h of lesson.history) {
    if (h.role === 'student') { if (h.text !== GO) studentLine(h.text); }
    else {
      const queue = h.steps.map(s => ready(s));
      for (let i = 0; i < queue.length; i++) {
        speakSoon(queue[i]); speakSoon(queue[i + 1]);
        await playStep(queue[i], my);
        await breathe(i < queue.length - 1 ? BREATH : NEW_IDEA, my);
        if (my !== turn) return;
      }
    }
  }
  playing = false; buttons();
}

function showPhotos() {
  for (const b64 of lesson.images ?? []) {
    const box = make('section', undefined, 'block'), img = make('img', undefined, 'photo');
    img.src = `data:image/jpeg;base64,${b64}`; img.alt = 'Your picture';
    box.append(img); $('#board').append(box);
  }
}

async function showStill() {
  const my = turn;
  $('#board').replaceChildren();
  showPhotos();
  let last = '';
  for (const h of lesson.history) {
    if (h.role === 'student') { if (h.text !== GO) studentLine(h.text); continue; }
    for (const s of h.steps) {
      if (s.board && !(s.board.type === 'drawing' && !s.board.parts.some(p => p.strokes.length))) { const up = await draw(s.board); if (my !== turn) return; if (up.old) up.old.replaceWith(up.block); else $('#board').append(up.block); }
      last = unmark(s.say ?? '') || last;
    }
  }
  $('#caption').textContent = last;
  $('#board').scrollTop = $('#board').scrollHeight;
  wakeUp($('#board'));
}

/* ---------- lesson screen ---------- */
function show(id, name) {
  const at = document.activeElement, m = document.getElementById(id);
  for (const x of document.querySelectorAll('main')) x.hidden = x !== m;
  document.title = name ? `${name.slice(0, 80)} - Personal Tutor` : 'Personal Tutor AI';
  // The keyboard and a screen reader go on from the top of the new page, not from a button that is gone.
  if (at?.closest('main[hidden]')) m.querySelector('h1[tabindex], a, textarea')?.focus({ preventScroll: true });
  scrollTo(0, 0);
}
// An open menu closes with Escape and with a press anywhere else.
const openMenu = () => document.querySelector('.menu[open]');
document.addEventListener('click', e => { const m = openMenu(); if (m && !m.contains(e.target)) m.open = false; });
document.addEventListener('keydown', e => { const m = e.key === 'Escape' && openMenu(); if (m) { m.open = false; if (m.contains(document.activeElement)) m.querySelector('summary').focus(); } });

const HINT = { new: 'Interrupt whenever you like', question: 'Your answer', stopped: 'Ask, or press Send to go on', finished: 'Ask anything else' };

async function openLesson(l, { start = false, goOn = false } = {}) {
  halt();
  const my = turn;
  lesson = mend(l);
  $('#lesson-title').textContent = nameOf(l);
  showPlan(l);
  const course = /^([\w.-]+)\/\d+$/.exec(l.courseRef ?? '')?.[1];
  $('#to-course').hidden = !course; $('#to-course').href = `#/course/${course}`;
  inLanguage(l.language); $('#board').dir = $('#caption').dir = l.language === 'Arabic' ? 'rtl' : 'ltr';
  $('#recap').hidden = true; $('#recap').replaceChildren();
  $('#answer').value = ''; $('#caption').textContent = '';
  for (const e of [$('#answer'), $('#mic'), $('#reply button.go')]) e.hidden = !!l.sample || (e.id === 'mic' && !voice.canListen); // nobody answers in a sample
  $('#own').hidden = !l.sample;
  $('#answer').placeholder = HINT.new;
  show('lesson', nameOf(l)); buttons();
  if (l.sample) return replay();
  await showStill();
  if (my !== turn) return; // another lesson was opened meanwhile
  if (!l.topic && !l.history.length) { $('#caption').textContent = 'This lesson is damaged, and nothing of it could be read. Type a question to begin again, or delete it on the start page.'; return; }
  if (start || !l.history.length) return tutorTurn();
  $('#answer').placeholder = HINT[stateOf(l)];
  if (goOn && stateOf(l) === 'stopped') { $('#answer').placeholder = HINT.new; $('#reply').requestSubmit(); } // the same as pressing Send with nothing typed
}

function begin(fields) {
  const l = { id: newId(), created: Date.now(), history: [], notes: '', ...fields };
  lesson = l;
  keep(l);
  history.pushState(null, '', `#/lesson/${l.id}`);
  openLesson(l, { start: true });
}

$('#reply').addEventListener('submit', e => {
  e.preventDefault();
  if (!lesson || lesson.sample) return;
  const text = $('#answer').value.trim(), cut = playing;
  if (!text && cut) return;
  halt();
  $('#answer').value = '';
  const lastEntry = lesson.history.at(-1);
  if (text || lastEntry?.role === 'tutor') {
    lesson.history.push({ role: 'student', text: text || GO, interrupted: cut });
    if (text) studentLine(text);
    lesson.topic ||= text; // a damaged lesson begins again
  }
  showPlan(lesson); // an answer can complete a point
  tutorTurn();
});
$('#pause').addEventListener('click', () => setPaused(!paused));
$('#answer').addEventListener('input', () => { if (playing && !paused && $('#answer').value) setPaused(true); });
$('#replay').addEventListener('click', replay);
$('#board').addEventListener('click', e => {
  const about = e.target.closest('.block')?.dataset.about;
  if (!about || lesson.sample || getSelection().toString()) return;
  if (playing) setPaused(true);
  $('#answer').value = `About ${about}: `;
  $('#answer').focus();
});
document.addEventListener('keydown', e => {
  if (e.code === 'Space' && playing && !e.target.closest('input, textarea, button, select, summary, a')) { e.preventDefault(); setPaused(!paused); }
});

function micButton(button, input, after) {
  let stop = null;
  if (!voice.canListen) { button.hidden = true; return; }
  button.addEventListener('click', () => {
    if (stop) return stop();
    if (playing) setPaused(true);
    const before = input.value;
    button.textContent = 'Listening. Stop'; button.classList.add('live');
    try {
      stop = voice.listen(input.id === 'topic' ? $('#language').value : lesson.language, {
        onText: t => { input.value = before + t; },
        onEnd: (t, error) => {
          stop = null; button.textContent = 'Speak'; button.classList.remove('live');
          if (error === 'not-allowed') notice('The microphone is blocked. Allow it in the browser, or type instead.');
          else if (t) after?.();
        },
      });
    } catch { stop = null; button.textContent = 'Speak'; button.classList.remove('live'); }
  });
}
micButton($('#dictate'), $('#topic'));
micButton($('#mic'), $('#answer'), () => $('#reply').requestSubmit());

/* ---------- recap ---------- */
$('#recap-open').addEventListener('click', async () => {
  const l = lesson, box = $('#recap');
  if (!l.history.some(h => h.role === 'tutor')) return notice('Take a bit of the lesson first, then open the recap.');
  if (playing) setPaused(true);
  box.hidden = false;
  const fresh = l.recapAt === l.history.length || l.sample;
  if (!l.recap || !fresh) {
    box.replaceChildren(make('p', 'Writing your recap and quiz…'));
    box.scrollIntoView({ behavior: calm.matches ? 'auto' : 'smooth' });
    try { l.recap = await post('/api/recap', payload(l)); l.recapAt = l.history.length; await keep(l); }
    catch (e) { if (l === lesson) box.replaceChildren(make('p', e.message)); return; }
    if (l !== lesson) return;
  }
  drawRecap(l.recap);
  box.scrollIntoView({ behavior: calm.matches ? 'auto' : 'smooth' });
});

function drawRecap({ notes, quiz, cards }) {
  const box = $('#recap');
  box.replaceChildren();
  const part = title => { const s = make('section'); s.append(make('h2', title)); box.append(s); return s; };
  if (notes.length) { const u = make('ul'); notes.forEach(n => u.append(rich(n, make('li')))); part('What to remember').append(u); }
  if (quiz.length) {
    const s = part('Check yourself');
    quiz.forEach((q, n) => {
      const d = make('div', undefined, 'question'), opts = make('div', undefined, 'options'), why = make('p');
      why.setAttribute('role', 'status');
      d.append(rich(`${n + 1}. ${q.question}`, make('p')), opts, why);
      q.options.forEach((o, i) => {
        const b = make('button');
          b.append(rich(o));
        b.addEventListener('click', () => {
          [...opts.children].forEach((x, j) => { x.disabled = true; if (j === q.answer) x.classList.add('right'); });
          if (i !== q.answer) b.classList.add('wrong');
          rich(`${i === q.answer ? 'Correct.' : 'Not this one.'} ${q.why}`, why);
        });
        opts.append(b);
      });
      s.append(d);
    });
  }
  if (cards.length) {
    const g = make('div', undefined, 'cards');
    cards.forEach(c => {
      const b = make('button');
      const face = back => { b.replaceChildren(rich(back ? c.back : c.front)); b.classList.toggle('flipped', back); };
      face(false);
      b.addEventListener('click', () => face(!b.classList.contains('flipped')));
      g.append(b);
    });
    part('Flashcards').append(g);
  }
}

/* ---------- save and share ---------- */
let job = null;
$('#job button').addEventListener('click', () => job?.abort());
$('#save').addEventListener('click', async e => {
  const kind = e.target.dataset.save;
  if (!kind) return;
  $('#save').open = false;
  const l = lesson, video = kind === 'video' || kind === 'tall', steps = l.history.flatMap(h => h.steps ?? []), last = new Set(l.history.map(h => h.steps?.at(-1)));
  if (!steps.length) return notice('There is nothing on the board yet.');
  if (video && job) return notice('One video is being made already.');
  try {
    if (kind === 'png') await savePng([...$('#board').querySelectorAll('.block:not(.waiting)')], fileName(nameOf(lesson), 'png'));
    else if (kind === 'pdf') print();
    else if (kind === 'json') { const { topic, title, mode, level, language, notes, plan, history, recap } = lesson; saveJson({ topic, title, mode, level, language, notes, plan, history, recap }, fileName(nameOf(lesson), 'json')); }
    else {
      if (playing) setPaused(true);
      job = new AbortController();
      $('#job').hidden = false;
      const items = steps.map(s => Object.assign(ready(s, job.signal), { rest: last.has(s) ? NEW_IDEA : BREATH })), result = await saveVideo(items, {
        name: fileName(nameOf(l), 'x').slice(0, -2), title: nameOf(l), tall: kind === 'tall', signal: job.signal,
        speech: step => voice.prepare(step.say ?? '', { language: l.language, engine: prefs.voice, signal: job.signal }),
        onProgress: t => { $('#job span').textContent = t; },
      });
      if (!result.narrated && prefs.voice !== 'off') notice('The video has captions, but some of it has no sound. The browser’s built-in voice cannot be recorded: choose the Teacher or On this device voice.');
    }
  } catch (err) { if (err.name !== 'AbortError') notice(err.message); }
  finally { if (video) { job = null; $('#job').hidden = true; } }
});

/* ---------- start screen ---------- */
function drawAttached() {
  $('#attached').replaceChildren(...attached.map(a => {
    const li = make('li'), x = make('button', 'Remove', 'ghost');
    x.type = 'button';
    x.addEventListener('click', () => { attached = attached.filter(o => o !== a); drawAttached(); });
    li.append(make('span', a.note ? `${a.name}. ${a.note}` : a.name), x);
    return li;
  }));
}
async function attach(work) {
  notice('Reading…');
  try { attached.push(await work()); notice(''); } catch (e) { notice(e.message); }
  drawAttached();
}
const addFiles = async list => { for (const f of list) await attach(() => readFile(f)); };
$('#files').addEventListener('change', async e => { await addFiles([...e.target.files]); e.target.value = ''; });
$('#ask').addEventListener('dragover', e => e.preventDefault());
$('#ask').addEventListener('drop', e => { e.preventDefault(); addFiles([...e.dataTransfer.files]); });
$('#topic').addEventListener('paste', e => { if (e.clipboardData.files.length) { e.preventDefault(); addFiles([...e.clipboardData.files]); } });
$('#addlink').addEventListener('click', () => { $('#linkrow').hidden = false; $('#link').focus(); });
const getLink = async () => { const url = $('#link').value.trim(); if (url) { await attach(() => readLink(url, post)); $('#link').value = ''; $('#linkrow').hidden = true; } };
$('#getlink').addEventListener('click', getLink);
$('#link').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); getLink(); } });

$('#ask').addEventListener('submit', async e => {
  e.preventDefault();
  const topic = $('#topic').value.trim() || (attached.length ? `Teach me what is in ${attached.map(a => a.name).join(', ')}` : '');
  if (!topic) return $('#topic').focus();
  const images = attached.flatMap(a => a.images).slice(0, 4);
  const base = { topic, level: $('#level').value, language: $('#language').value, source: attached.map(a => a.text).filter(Boolean).join('\n\n'), images };
  const mode = new FormData(e.target).get('mode');
  const clear = () => { attached = []; drawAttached(); $('#topic').value = ''; };
  if (mode !== 'course') { begin({ ...base, mode }); return clear(); }
  const go = e.target.querySelector('.go');
  go.disabled = true; notice('Planning the course…');
  try {
    const c = { ...base, ...(await post('/api/course', { ...base, mode: 'topic' })), id: newId(), updated: Date.now() };
    await store.put('courses', c).catch(() => { throw new Error('This browser keeps nothing just now, and a course needs a place to be kept. Choose Explain it, or use a normal window.'); });
    notice(''); clear();
    location.hash = `#/course/${c.id}`;
  } catch (err) { notice(err.message); } finally { go.disabled = false; }
});
$('#topic').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#ask').requestSubmit(); } });
$('#import').addEventListener('change', async e => {
  let l = null;
  try { l = cleanLesson(JSON.parse(await e.target.files[0].text())); } catch { /* not a lesson */ }
  if (!l) notice('That is not a Personal Tutor lesson file.');
  else try {
    Object.assign(l, { id: newId(), created: Date.now(), updated: Date.now(), source: '', images: [], recapAt: l.history.length });
    await store.put('lessons', l);
    location.hash = `#/lesson/${l.id}`;
  } catch { notice('The lesson is fine, but this browser has no room or no permission to keep it. Delete an old lesson, or use a normal window, and try again.'); }
  e.target.value = '';
});

// A question from the subject list goes on the slate, where the level and the way of working can still be changed.
function pick(question, subject) {
  $('#topic').value = question;
  $('#level').value = subject.level ?? prefs.level;
  $('#picked').textContent = 'Your question is on the board. Press Start lesson.';
  $('#ask').scrollIntoView({ block: 'start', behavior: calm.matches ? 'auto' : 'smooth' });
  $('#ask .go').focus({ preventScroll: true });
}
drawSubjects(pick);
drawSamples();

async function openCourse(id) {
  const c = await store.get('courses', id).catch(() => null), saved = await store.all('lessons').catch(() => []);
  if (!c) return goHome('That course is not in this browser.');
  const { list, done, next } = courseProgress(c, saved);
  $('#course h1').textContent = nameOf(c);
  $('#course-progress').replaceChildren(make('span', done === list.length ? 'All lessons finished' : `${done} of ${list.length} lessons finished`), bar(done, list.length));
  $('#course ol').replaceChildren(...list.map(({ plan: l, lesson: old, state }, i) => {
    const li = make('li', l.title), b = make('button', state === 'finished' ? 'Open again' : old ? 'Continue' : 'Start', i === next ? 'go' : '');
    b.setAttribute('aria-label', `${b.textContent}: ${l.title}`);
    b.addEventListener('click', () => (old ? (location.hash = `#/lesson/${old.id}${state === 'finished' ? '' : '/go'}`)
      : begin({ topic: `${l.title}. ${l.goal}`, mode: 'topic', level: c.level, language: c.language, source: c.source, images: c.images, courseRef: `${id}/${i}` })));
    li.append(make('p', l.goal), b);
    if (state === 'finished') li.append(make('small', 'Finished'));
    return li;
  }));
  show('course', nameOf(c));
}

async function route() {
  const here = location.hash, [, page, id, act] = here.split('/');
  notice('');
  if (playing && lesson) await keep(lesson); // left in the middle of a step: the list shows how far it got
  if (location.hash !== here) return;
  if (page === 'lesson' && id) {
    const l = await store.get('lessons', id).catch(() => null);
    if (location.hash !== here) return; // the student went on somewhere else
    if (act) history.replaceState(null, '', `#/lesson/${id}`); // going on happens once, not at every refresh
    if (l) return openLesson(l, { goOn: act === 'go' });
    return goHome('That lesson is not in this browser. Lessons are kept only where they were made.');
  }
  halt();
  if (page === 'sample') return openLesson({ ...structuredClone(samples.find(x => x.id === id) ?? samples[0]), sample: true });
  if (page === 'course' && id) return openCourse(id);
  goHome();
}

async function goHome(why) {
  halt();
  if (why) { history.replaceState(null, '', '#/'); notice(why); }
  lesson = null;
  show('home');
  await drawShelf().catch(() => notice('This browser does not let the app keep or read lessons just now. Saved lessons are not lost: close other tabs of this app, or use a normal window, and refresh.'));
  const s = await fetch('/api/status').then(r => r.json()).catch(() => ({ ok: false, problem: 'The tutor server is not running.' }));
  if (!s.ok && !why && !$('#home').hidden) notice(`No model is ready yet. ${s.problem ?? s.error ?? ''} The lessons to watch work without one.`);
}
addEventListener('hashchange', route);
addEventListener('popstate', () => { if (!location.hash) route(); });
addEventListener('pagehide', () => voice.stop());
voice.whenFallback(m => { const text = `${m} Using another voice for now.`; notice(text); setTimeout(() => { if ($('#notice').textContent === text) notice(''); }, 6000); });
route();
if (prefs.voice === 'kokoro') loadVoice();

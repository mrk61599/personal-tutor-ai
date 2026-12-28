import { findPicture } from './pictures.js';
import { animate, chalkAt, follow, parts, render, rich } from './board.js';
import { captions, schedule, unmark } from './timing.js';
import { cleanLesson } from './parse.js';
import { readFile, readLink } from './sources.js';
import { sample } from './sample.js';
import * as store from './store.js';
import * as voice from './voice.js';
import { fileName, saveJson, savePng, saveVideo } from './export.js';

const $ = s => document.querySelector(s);
const make = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
const newId = () => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;

let lesson = null;      // the lesson on screen
let turn = 0;           // goes up whenever playback must stop, so older work knows to give up
let request = null;     // the model call in progress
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
const GO = 'Please go on.'; // sent when the student only listens; never shown on the board
const nameOf = l => l.title ?? l.topic;
const payload = l => ({ topic: l.topic, mode: l.mode, level: l.level, language: l.language, notes: l.notes, source: l.source, images: l.images, web: prefs.pictures !== 'off', history: l.history.map(h => (h.steps ? { ...h, steps: h.steps.map(s => (s.board?.img ? { ...s, board: { ...s.board, img: undefined } } : s)) } : h)) });
async function keep(l = lesson) {
  if (l.sample) return;
  l.updated = Date.now();
  try { await store.put('lessons', l); } catch { notice('This lesson could not be saved in the browser.'); }
}

/* ---------- settings ---------- */
const prefs = { voice: 'teacher', rate: '1', level: 'high school', language: 'English', pictures: 'on', ...JSON.parse(localStorage.getItem('prefs') ?? '{}') };
$('#language').append(...Object.keys(voice.LANGS).map(l => make('option', l)));
for (const k of Object.keys(prefs)) {
  $(`#${k}`).value = prefs[k];
  $(`#${k}`).addEventListener('change', e => { prefs[k] = e.target.value; localStorage.setItem('prefs', JSON.stringify(prefs)); if (k === 'voice') loadVoice(); });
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

// Freehand pictures are drawn by a second request, started as soon as the tutor mentions one.
async function finishBoard(board, say) {
  const icons = async names => (await post('/api/icons', { names }, AbortSignal.timeout(5000)).catch(() => ({ icons: [] }))).icons;
  if (board?.type === 'icons' && !board.items.some(i => i.strokes.length)) { const found = await icons(board.items.map(i => `${i.label}|${i.icon}`)); board.items.forEach((i, k) => { i.strokes = found[k] ?? []; }); }
  if (board?.type === 'photo' && !board.img) {
    const found = prefs.pictures === 'off' ? null : await findPicture(board, say).catch(() => null);
    if (found) Object.assign(board, found); else [board.strokes] = await icons([board.search]);
  }
  if (board?.type === 'drawing' && !board.parts.some(p => p.strokes.length)) {
    try { Object.assign(board, await post('/api/draw', { subject: board.subject, parts: board.parts.map(p => p.name) }, AbortSignal.timeout(25_000))); } catch { /* the part names are shown instead */ }
  }
  return board;
}
// Voice and picture are made together, ahead of time, so nothing waits once the step begins.
const ready = step => ({ step, clip: null, board: finishBoard(step.board, step.say) });
const speakSoon = item => { if (item) item.clip ??= voice.prepare(item.step.say ?? '', { language: lesson.language, engine: prefs.voice }); };
const AHEAD = 2; // steps voiced early: enough to never wait, few enough not to waste the free limit

// Draws a step, or goes back to the same picture if it is still close by on the board.
async function draw(data) {
  const last = data.ready && [...$('#board').querySelectorAll('.block:not(.waiting)')].slice(-4).findLast(n => n.dataset.ready === data.ready);
  const up = await follow(data, last);
  up.block.dataset.about = JSON.stringify(data).slice(0, 300);
  return up;
}
const putUp = ({ block, old }) => { if (old?.isConnected) { old.replaceWith(block); block.scrollIntoView({ block: 'center' }); } else addToBoard(block); };

async function playStep(item, my) {
  speakSoon(item);
  const { step, board } = item;
  let [clip, data] = await Promise.all([item.clip, board]);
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
  if (block) {
    putUp(up);
    animate(block, data.type, schedule(step.say ?? '', parts(block, data.type).length, clip.duration, clip.quiet), clip.duration);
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

// A moment to take things in: short after each step, longer before a new idea.
const BREATH = 800, NEW_IDEA = 1800;
async function breathe(ms, my) {
  for (let left = ms / Number(prefs.rate); left > 0 && my === turn; left -= 50) { await gate(); await new Promise(ok => setTimeout(ok, 50)); }
}

const MOST_TURNS = 16; // a lecture ends here even if the tutor would go on
// Models like to stop early. A lecture has at least this many parts, and more when detail or study material is involved.
const leastTurns = l => (/detail|thorough|in depth|everything|full|whole|chapter|step by step/i.test(l.topic) ? 6 : l.source || l.images?.length ? 4 : 3);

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
  // Homework and exams are worked out first. Lectures start at once, and the notes help from the second part on.
  const think = () => (l.notes ? null : (thinking ??= post('/api/notes', payload(l), signal).then(r => { l.notes = r.notes; return keep(l); })));

  // Asks for one part of the lesson and fills the queue with its steps.
  const write = async titled => {
    ended = false; turns++;
    const entry = { role: 'tutor', steps: [] }, all = [];
    try {
      const res = await post('/api/turn', { ...payload(l), history: payload({ ...l, history: told }).history, titled }, signal);
      for await (const s of readSteps(res)) {
        if (s.error) throw new Error(s.error);
        if (s.board?.type === 'title') {
          if (!titled && !all.length) { l.title = s.board.text; if (my === turn) $('#lesson-title').textContent = l.title; }
          else { delete s.board; if (!s.say) continue; } // a title is up already
        }
        all.push(s);
        queue.push({ ...ready(s), entry });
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
    if (!l.notes && !lecture) {
      waiting('Working it through first…');
      await think();
      if (my !== turn) return;
    }
    // The title goes up at once, while the tutor is still thinking. With study material, the tutor reads it and names the subject.
    const first = !l.history.length, titled = !first || !(l.source || l.images?.length);
    const opening = { role: 'tutor', steps: [] };
    write(titled).then(() => { if (!failure) think()?.catch(() => {}); });
    if (first && titled) {
      const text = l.topic.length > 70 ? `${l.topic.slice(0, 70).replace(/\s+\S*$/, '')}…` : l.topic, title = { say: '', board: { type: 'title', text } };
      opening.steps.push(title); l.history.push(opening);
      await playStep(ready(title), my);
      if (my !== turn) return;
    }
    waiting(titled ? 'Picking up the chalk…' : 'Reading your material…');
    let last = null;
    for (;;) {
      if (ended && !failure && !finished && queue.length <= 3) goOn();
      while (!queue.length && !ended) await new Promise(ok => { wake = ok; });
      if (my !== turn) return;
      const next = queue.shift();
      if (!next) { if (finished || failure) break; continue; }
      queue.slice(0, AHEAD).forEach(speakSoon);
      if (!l.history.includes(next.entry)) {
        if (l.history.at(-1)?.role === 'tutor' && l.history.at(-1) !== opening) l.history.push({ role: 'student', text: GO });
        l.history.push(next.entry);
      }
      next.entry.steps.push(last = next.step);
      await playStep(next, my);
      if (my !== turn) { keep(l); return; }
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
    $('#caption').textContent = `${e.message} Press Send to go on.`;
  } finally { if (my === turn) { playing = false; buttons(); } }
}

async function replay() {
  halt();
  const my = turn;
  $('#board').replaceChildren();
  showPhotos();
  playing = true; buttons();
  tabs.postMessage('speaking');
  for (const h of lesson.history) {
    if (h.role === 'student') { if (h.text !== GO) studentLine(h.text); }
    else {
      const queue = h.steps.map(ready);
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
      if (s.board) { const up = await draw(s.board); if (my !== turn) return; if (up.old) up.old.replaceWith(up.block); else $('#board').append(up.block); }
      last = unmark(s.say ?? '') || last;
    }
  }
  $('#caption').textContent = last;
  $('#board').scrollTop = $('#board').scrollHeight;
}

/* ---------- lesson screen ---------- */
function show(id) { for (const m of document.querySelectorAll('main')) m.hidden = m.id !== id; scrollTo(0, 0); }

async function openLesson(l, { start = false } = {}) {
  halt();
  lesson = l;
  $('#lesson-title').textContent = nameOf(l);
  $('#recap').hidden = true; $('#recap').replaceChildren();
  $('#answer').value = ''; $('#caption').textContent = '';
  for (const e of [$('#answer'), $('#mic'), $('#reply .go')]) e.disabled = !!l.sample;
  $('#answer').placeholder = l.sample ? 'This is a recording. Start your own lesson to ask questions.' : 'Interrupt whenever you like';
  show('lesson'); buttons();
  if (l.sample) return replay();
  await showStill();
  if (start || !l.history.length) tutorTurn();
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
  }
  tutorTurn();
});
$('#pause').addEventListener('click', () => setPaused(!paused));
$('#answer').addEventListener('input', () => { if (playing && !paused && $('#answer').value) setPaused(true); });
$('#replay').addEventListener('click', replay);
$('#board').addEventListener('click', e => {
  const about = e.target.closest('.block')?.dataset.about;
  if (!about || lesson.sample || getSelection().toString()) return;
  if (playing) setPaused(true);
  const b = JSON.parse(lesson.history.flatMap(h => h.steps ?? []).map(s => JSON.stringify(s.board ?? null)).find(s => s.startsWith(about)) ?? 'null');
  const what = b?.text ?? b?.lines?.[0] ?? b?.label ?? b?.name;
  $('#answer').value = what ? `About "${what.slice(0, 80)}": ` : `About the ${b?.type ?? 'drawing'}: `;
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
    box.scrollIntoView({ behavior: 'smooth' });
    try { l.recap = await post('/api/recap', payload(l)); l.recapAt = l.history.length; await keep(l); }
    catch (e) { if (l === lesson) box.replaceChildren(make('p', e.message)); return; }
    if (l !== lesson) return;
  }
  drawRecap(l.recap);
  box.scrollIntoView({ behavior: 'smooth' });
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
$('.menu').addEventListener('click', async e => {
  const kind = e.target.dataset.save;
  if (!kind) return;
  $('.menu').open = false;
  const steps = lesson.history.flatMap(h => h.steps ?? []);
  if (!steps.length) return notice('There is nothing on the board yet.');
  try {
    if (kind === 'png') await savePng([...$('#board').querySelectorAll('.block:not(.waiting)')], fileName(nameOf(lesson), 'png'));
    else if (kind === 'pdf') print();
    else if (kind === 'json') { const { topic, title, mode, level, language, notes, history, recap } = lesson; saveJson({ topic, title, mode, level, language, notes, history, recap }, fileName(nameOf(lesson), 'json')); }
    else {
      if (job) return;
      if (playing) setPaused(true);
      job = new AbortController();
      $('#job').hidden = false;
      const items = steps.map(ready), result = await saveVideo(items, {
        name: fileName(nameOf(lesson), 'x').slice(0, -2), title: nameOf(lesson), tall: kind === 'tall', signal: job.signal,
        speech: step => voice.prepare(step.say ?? '', { language: lesson.language, engine: prefs.voice }),
        onProgress: t => { $('#job span').textContent = t; },
      });
      if (!result.narrated && prefs.voice !== 'off') notice('The video has captions, but some of it has no sound. The browser’s built-in voice cannot be recorded: choose the Teacher or On this device voice.');
    }
  } catch (err) { if (err.name !== 'AbortError') notice(err.message); }
  finally { if (kind === 'video' || kind === 'tall') { job = null; $('#job').hidden = true; } }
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
    await store.put('courses', c);
    notice(''); clear();
    location.hash = `#/course/${c.id}`;
  } catch (err) { notice(err.message); } finally { go.disabled = false; }
});
$('#topic').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#ask').requestSubmit(); } });
$('#sample').addEventListener('click', () => { location.hash = '#/sample'; });
$('#import').addEventListener('change', async e => {
  try {
    const l = cleanLesson(JSON.parse(await e.target.files[0].text()));
    if (!l) throw new Error();
    Object.assign(l, { id: newId(), created: Date.now(), updated: Date.now(), source: '', images: [], recapAt: l.history.length });
    await store.put('lessons', l);
    location.hash = `#/lesson/${l.id}`;
  } catch { notice('That is not a Personal Tutor lesson file.'); }
  e.target.value = '';
});

async function drawShelf() {
  const items = [...(await store.all('courses')).map(c => ({ ...c, course: true })), ...await store.all('lessons')].sort((a, b) => b.updated - a.updated);
  $('#lessons').replaceChildren(...(items.length ? items.map(l => {
    const li = make('li'), a = make('a'), x = make('button', 'Delete', 'plain');
    a.href = `#/${l.course ? 'course' : 'lesson'}/${l.id}`;
    const name = nameOf(l);
    a.append(make('b', name.length > 90 ? name.slice(0, 88) + '…' : name), make('small', l.course ? `Course, ${l.lessons.length} lessons` : new Date(l.updated).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })));
    x.setAttribute('aria-label', `Delete ${name}`);
    // The first press arms the button, the second deletes.
    x.addEventListener('click', async () => {
      if (x.textContent === 'Delete') { x.textContent = 'Sure?'; setTimeout(() => { x.textContent = 'Delete'; }, 3000); return; }
      await store.remove(l.course ? 'courses' : 'lessons', l.id); drawShelf();
    });
    li.append(a, x);
    return li;
  }) : [make('li', 'Lessons you start are kept here, in this browser only.', 'empty')]));
}

async function openCourse(id) {
  const c = await store.get('courses', id);
  if (!c) { location.hash = '#/'; return; }
  const taken = await store.all('lessons');
  $('#course h1').textContent = c.title;
  $('#course ol').replaceChildren(...c.lessons.map((l, i) => {
    const li = make('li', l.title), old = taken.find(t => t.courseRef === `${id}/${i}`), b = make('button', old ? 'Open again' : 'Start', old ? '' : 'go');
    b.addEventListener('click', () => (old ? (location.hash = `#/lesson/${old.id}`)
      : begin({ topic: `${l.title}. ${l.goal}`, mode: 'topic', level: c.level, language: c.language, source: c.source, images: c.images, courseRef: `${id}/${i}` })));
    li.append(make('p', l.goal), b);
    return li;
  }));
  show('course');
}

async function route() {
  const [, page, id] = location.hash.split('/');
  notice('');
  if (page === 'lesson' && id) {
    const l = await store.get('lessons', id);
    if (l) return openLesson(l);
  }
  halt();
  if (page === 'sample') return openLesson({ ...structuredClone(sample), sample: true });
  if (page === 'course' && id) return openCourse(id);
  lesson = null;
  show('home');
  await drawShelf();
  const s = await fetch('/api/status').then(r => r.json()).catch(() => ({ ok: false, problem: 'The tutor server is not running.' }));
  if (!s.ok && !$('#home').hidden) notice(`No model is ready yet. ${s.problem} The sample lesson works without one.`);
}
addEventListener('hashchange', route);
addEventListener('popstate', () => { if (!location.hash) route(); });
addEventListener('pagehide', () => voice.stop());
voice.whenFallback(m => { const text = `${m} Using another voice for now.`; notice(text); setTimeout(() => { if ($('#notice').textContent === text) notice(''); }, 6000); });
route();
if (prefs.voice === 'kokoro') loadVoice();

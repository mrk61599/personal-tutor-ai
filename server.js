import http from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chat, complete, config, LLMError, status } from './lib/llm.js';
import { cleanCourse, cleanRecap, cleanStep, firstObject, ObjectStream, slim } from './public/parse.js';
import { artPrompt, answersPrompt, fixPrompt, judgePrompt, pickPrompt, coursePrompt, notesPrompt, recapPrompt, turnPrompt } from './lib/prompts.js';
import { courseSchema, firstTurnSchema, recapSchema, turnSchema } from './lib/schema.js';
import { asks, check, coverPlan, question } from './lib/check.js';
import { cleanPlan, isGo, progress } from './public/plan.js';
import { chooseIcon, iconPaths } from './lib/icons.js';
import { Collection, partNames, readSvg, toBoard } from './lib/illustrator.js';
import { mini } from './lib/mini.js';
import { speech } from './lib/speech.js';
import { decodeText, fetchUrl, htmlToText, pickRelevant } from './lib/source.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.webmanifest': 'application/manifest+json' };
const VENDOR = {
  mp4: 'mp4-muxer/build', katex: 'katex/dist', pdfjs: 'pdfjs-dist/build', fflate: 'fflate/esm', kalam: '@fontsource/kalam', atkinson: '@fontsource/atkinson-hyperlegible', smiles: 'smiles-drawer/dist', d3array: 'd3-array/dist', d3geo: 'd3-geo/dist', topojson: 'topojson-client/dist', atlas: 'world-atlas' };
const CSP = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' https://en.wikipedia.org https://www.wikidata.org https://commons.wikimedia.org https://upload.wikimedia.org https://thumb.wikimedia.org https://bioicons.com; media-src 'self' blob:; font-src 'self' data:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";
// The optional natural voice runs in one worker, and only that file may reach the model hosts.
const VOICE_CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval' blob: https://cdn.jsdelivr.net/npm/; connect-src https://cdn.jsdelivr.net https://huggingface.co https://*.huggingface.co https://*.hf.co blob: data:; worker-src blob:";
// Lets an open tab notice that it is older than the server.
const VERSION = ['public', 'lib', '.'].reduce((h, d) => { for (const f of readdirSync(path.join(ROOT, d)).sort()) if (/\.(js|html|css)$/.test(f)) h.update(readFileSync(path.join(ROOT, d, f))); return h; }, createHash('sha256')).digest('hex').slice(0, 12);
const MAX_BODY = 25 * 1024 * 1024;

class BadRequest extends Error {}

const drawings = new Collection();

async function readJson(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new BadRequest('Send JSON.');
  const parts = [];
  let size = 0;
  for await (const c of req) {
    if ((size += c.length) > MAX_BODY) throw new BadRequest('That is too much material for one lesson.');
    parts.push(c);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(parts)); } catch { throw new BadRequest('Bad JSON.'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequest('Bad JSON.');
  return body;
}

// Weaker models sometimes pick a ready picture of something else, or boxes with words in them. Better nothing than the wrong thing.
const COMMON = new Set('the and for how why what who when where are was has have its this that these those with from into onto out over you your our they their can cut open part inside structure anatomy work working simple human cross section seen side view front top big small main left right upper lower inner outer middle body life'.split(' '));
const word = w => (w.length > 3 ? w.replace(/(?<=ch|sh|ss|x)es$/, '').replace(/(?<!s)s$/, '') : w);
const stems = s => new Set((s.toLowerCase().match(/[a-z]{3,}/g) ?? []).map(word).filter(w => !COMMON.has(w)));
const RESULTS = new Set(['calc', 'count', 'projectile', 'incline', 'triangle', 'punnett', 'clock', 'beam']);
const unmarked = s => s.replace(/\s?\{\d+\}(?=\s?[.,;:!?])|\{\d+\}\s?/g, '');
export function fits(step, lesson) {
  const b = step?.board;
  // Only English words can be compared with the names of the drawings.
  if (b?.type === 'drawing' && (lesson.language ?? 'English') === 'English' && (b.ready || drawings.items.has(b.key))) {
    const item = b.ready ? null : drawings.items.get(b.key), about = new Set([...stems(`${lesson.topic} ${lesson.title ?? ''}`), ...stems(step.say)]);
    const spoken = n => { const w = [...stems(n)]; return w.length > 0 && w.every(x => about.has(x)); };
    // The thing itself is spoken of by a whole name ("seasons" is not "earth layers"), or one of its parts is.
    const names = b.ready ? [] : [b.key.replace(/-/g, ' '), ...item.also], parts = [...new Set([...b.parts.map(p => p.was ?? p.name), ...(item ? partNames(item) : [])].filter(Boolean))];
    const itself = b.ready ? [...stems(b.ready.replace('circuit', 'circuit battery voltage resistor current electric'))].some(w => about.has(w)) : names.some(spoken);
    // A word that many pictures share ("base", "wall") does not say which picture is meant: then it takes two.
    const said = parts.filter(spoken), rare = said.some(n => drawings.sharing(n) <= 2);
    if (!itself && !rare && said.length < 2) { delete step.board; step.say = unmarked(step.say); }
  }
  if (RESULTS.has(b?.type) && (lesson.mode === 'homework' || (lesson.mode === 'exam' && step.ask))) { b.hide = true; delete b.note; } // the student works it out, and a note would tell the answer
  if (b?.type === 'sketch' && lesson.mode === 'topic' && b.shapes.every(x => x.kind === 'rect' || x.kind === 'label' || x.text)) {
    const names = b.shapes.map(x => x.text).filter(Boolean).slice(0, 5);
    if (names.length) step.board = { type: 'icons', items: names.map(t => ({ icon: t, n: 1, label: t, strokes: [] })), arrows: b.shapes.some(x => x.kind === 'arrow') }; else delete step.board;
  }
  if (b?.type === 'balance' && !/[a-z]/i.test([...b.left, ...b.right].join('')) && b.left.length + b.right.length < 3) delete step.board;
  return step && (step.say || step.board || step.done) ? step : null;
}

// Puts a finished drawing on the board when there is one of the subject, also when the tutor only asked for a photo of it.
export function dress(raw, set = drawings) {
  const b = raw?.board, text = v => (typeof v === 'string' ? v : '');
  if (!b || !['drawing', 'photo'].includes(b.type) || b.kind === 'person') return raw;
  const list = Array.isArray(b.parts) ? b.parts : [], wanted = list.map(p => text(p?.name ?? p)).filter(Boolean), said = Object.fromEntries(list.filter(p => text(p?.name) && text(p.label)).map(p => [p.name, p.label.slice(0, 40)])), photo = b.type === 'photo';
  const art = set.match(text(photo ? b.search : b.ready || b.subject), b.ready ? [] : wanted, photo);
  if (!art) return raw;
  const note = b.note || b.caption || art.note, extra = { subject: art.title, key: art.key, ...(note && { note }) };
  if (wanted.length) return { ...raw, board: toBoard(art, wanted, extra, said) };
  // No parts were named: take the ones the sentence speaks of, each at its own word.
  let say = text(raw.say).replace(/\{\d+\}\s*/g, '');
  const at = partNames(art).map(n => ({ n, i: say.toLowerCase().search(new RegExp(`\\b${n.toLowerCase().replace(/s$/, '').replace(/[^\p{L}\p{N} ]/gu, '.')}`, 'u')) })).filter(x => x.i >= 0).sort((p, q) => p.i - q.i).slice(0, 6);
  for (const [k, x] of [...at.entries()].reverse()) say = `${say.slice(0, x.i)}{${k + 1}} ${say.slice(x.i)}`;
  return { ...raw, say: at.length ? say : raw.say, board: toBoard(art, at.map(x => x.n), extra) };
}

// One step as the model wrote it, made safe and shown as well as possible.
export function prepare(raw, lesson) {
  const step = fits(cleanStep(dress(raw)), lesson);
  return raw?.board?.type === 'photo' && !step?.board ? cleanStep(raw) : step; // the drawing did not belong here: look for the photo after all
}

// A new drawing takes the model a while, so each part of a lesson gets one. After that, a picture is looked for instead.
export function oneNew(web) {
  let first = null;
  return step => {
    const b = step?.board;
    if (b?.type !== 'drawing' || b.key || b.ready || b.parts.some(p => p.strokes.length)) return step;
    first ??= b.subject;
    if (b.subject === first) return step;
    if (web) step.board = { type: 'photo', search: b.subject.replace(/\s*[,(].*$/, '').slice(0, 90), kind: 'diagram', caption: b.note ?? '' }; else delete step.board;
    return step.say || step.board || step.done ? step : null;
  };
}

// Small models sometimes stop after a sentence. A part of a lesson has at least three steps, unless it ends with a question for the
// student: a tutor who is told to go on after that makes up the answer.
export const cutShort = (steps, mode) => steps.length > 0 && !steps.at(-1).done && !(mode !== 'topic' && question(steps.at(-1))) && steps.length < 3;

// New drawings wait here until a model has looked at them. Only good ones are kept for next time.
const drafts = new Map();

// The model's own list of pictures with people or foreign labels overrules its choice.
export function allowedPick(a, count) {
  const n = v => (typeof v === 'number' || typeof v === 'string' ? Number(v) : NaN), pick = n(a?.pick), no = [a?.people, a?.foreign].flat().map(n);
  return Number.isInteger(pick) && pick >= 1 && pick <= count && !no.includes(pick) ? pick : 0;
}

function readLesson(b, cfg) {
  const s = (v, max, d = '') => (typeof v === 'string' ? v.trim().slice(0, max) : '') || d;
  const topic = s(b.topic, 4000);
  if (!topic) throw new BadRequest('Tell the tutor what you want to learn.');
  const whole = (Array.isArray(b.history) ? b.history : []).slice(-400)
    .map(h => (h?.role === 'tutor' ? { role: 'tutor', steps: (Array.isArray(h.steps) ? h.steps : []).map(cleanStep).filter(Boolean) }
      : { role: 'student', text: s(h?.text, 4000, '...'), interrupted: h?.interrupted === true }));
  const history = whole.slice(-40), plan = cleanPlan(b.plan);
  const lastSaid = history.filter(h => h.role === 'student').at(-1)?.text ?? '';
  return {
    topic, history, whole, plan, web: b.web !== false, titled: b.titled !== false,
    mode: ['topic', 'homework', 'exam'].includes(b.mode) ? b.mode : 'topic',
    level: s(b.level, 60, 'high school'), language: s(b.language, 40, 'English'), notes: s(b.notes, 6000),
    source: pickRelevant(s(b.source, 5_000_000), `${topic} ${lastSaid}`, cfg.sourceChars),
    images: (Array.isArray(b.images) ? b.images : []).filter(i => typeof i === 'string' && /^[A-Za-z0-9+/=]+$/.test(i)).slice(0, 4),
  };
}

// Said by the app when the tutor forgot to ask something, even the second time.
const YOUR_TURN = {
  English: 'Now it is your turn. What would you do next, and why?', Spanish: 'Ahora te toca a ti. ¿Qué harías ahora, y por qué?', French: 'À toi maintenant. Que ferais-tu ensuite, et pourquoi ?', German: 'Jetzt bist du dran. Was würdest du als Nächstes tun, und warum?', Italian: 'Ora tocca a te. Che cosa faresti adesso, e perché?', Portuguese: 'Agora é a sua vez. O que você faria agora, e por quê?', Hindi: 'अब आपकी बारी है। आगे आप क्या करेंगे, और क्यों?', Gujarati: 'હવે તમારો વારો છે. હવે તમે શું કરશો, અને શા માટે?',
  Chinese: '现在轮到你了。下一步你会怎么做，为什么？', Japanese: '今度はあなたの番です。次に何をしますか、それはなぜですか？', Korean: '이제 네 차례야. 다음에 무엇을 하겠니, 그리고 왜?', Arabic: 'حان دورك الآن. ماذا ستفعل بعد ذلك، ولماذا؟', Malay: 'Sekarang giliran anda. Apakah yang akan anda buat seterusnya, dan mengapa?', Indonesian: 'Sekarang giliranmu. Apa yang akan kamu lakukan selanjutnya, dan mengapa?', Russian: 'Теперь твоя очередь. Что ты сделаешь дальше и почему?', Turkish: 'Şimdi sıra sende. Bundan sonra ne yapardın ve neden?',
};

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const json = (res, code, data) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };

const routes = {
  async '/api/notes'(b, res, cfg, signal) {
    const l = readLesson(b, cfg);
    let notes = (await complete(cfg, notesPrompt(l), { images: l.images, signal })).trim();
    // Without that line nothing would keep the answer from slipping out later.
    if (l.mode === 'homework' && notes && !/^[\s*_#\d.]*ANSWERS?[\s*_]*:/im.test(notes)) {
      const line = await complete(cfg, answersPrompt(l, notes), { images: l.images, signal }).catch(() => '');
      notes += `\n${/ANSWERS?[\s*_]*:.*/i.exec(line)?.[0] ?? ''}`;
    }
    json(res, 200, { notes: notes.trim() });
  },
  // Streams one lesson step per line as the model produces them.
  async '/api/turn'(b, res, cfg, signal) {
    const l = readLesson(b, cfg);
    const limit = oneNew(l.web), about = `${l.topic} ${str(b.title, 120)} ${l.notes} ${l.history.filter(h => h.role === 'student').at(-1)?.text ?? ''}`, set = drawings.list();
    // Lessons from before there were plans, and any where the tutor never wrote one, go on without.
    const wantPlan = !l.plan && l.whole.filter(h => h.role === 'tutor' && h.steps.some(s => s.say)).length < 2, talk = l.mode !== 'topic';
    const steps = [], answers = [], where = more => progress(l.plan, more?.length ? [...l.whole, { role: 'tutor', steps: more }] : l.whole, l.mode);
    let again = '', leaked = false;
    const prompt = small => turnPrompt({ ...l, history: again ? [...l.history, { role: 'tutor', steps: [...steps] }, { role: 'student', text: again }] : l.history, drawings: set, about, small, progress: where(again && steps), wantPlan: wantPlan && !l.plan && !again });
    const send = o => { if (!res.headersSent) res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' }); res.write(JSON.stringify(o) + '\n'); };
    // Reads one answer. Every step is looked at before it is sent on.
    const listen = async function () {
      const parser = new ObjectStream(), loose = [];
      const planned = raw => { const p = !l.plan && wantPlan && coverPlan(cleanPlan(raw), l); if (p) { l.plan = p; send({ plan: p }); } };
      for await (const t of chat(cfg, prompt(cfg.provider === 'ollama'), { images: l.images, localMessages: () => prompt(true), onLocal: () => send({ notice: 'The free limit for today is used up. A smaller model on this computer is teaching now, so the lesson is simpler.' }), signal, schema: wantPlan && !l.plan && !again ? firstTurnSchema : turnSchema, ...(l.history.length && !cfg.hedgeMs && { hedgeMs: 3500 }) })) { // later parts are written ahead of time, so the better model may take longer
        for (const raw of parser.push(t)) {
          if (raw.plan || raw.points) planned(raw);
          if (!raw.say && !raw.board && typeof raw.point === 'string') { loose.push(raw); continue; } // a plan written as separate lines
          if (loose.length) planned(loose.splice(0));
          if (raw.answer) answers.push(str(raw.answer, 120));
          const seen = check(limit(prepare(talk && asks(raw.say) ? { ...raw, ask: true } : raw, l)), { lesson: l, before: steps, answers }), step = seen.step;
          leaked ||= seen.leaked === true;
          if (!step) continue;
          // The lesson is not over while something that was asked for is still untaught, or a question is open.
          if (step.done && (where([...steps, step])?.left.length || (talk && question(step)))) { delete step.done; if (!step.say && !step.board) continue; }
          send(step); steps.push(step);
        }
      }
    };
    const unasked = () => talk && steps.length > 0 && !steps.at(-1).done && !steps.slice(-2).some(s => question(s));
    try {
      await listen();
      // Stopped too early, or without a question: the tutor is asked, once, to finish what it began.
      if (cutShort(steps, l.mode) || unasked() || (leaked && !steps.length)) {
        again = `Please go on from there${talk ? ', and end with one question for me.' : '.'}${leaked ? ' Do not tell me the result: I want to find it myself.' : ''}`;
        try { await listen(); } catch (e) { if (signal.aborted || !steps.length) throw e; } // what there is, is a lesson already
      }
      if (unasked()) send({ say: YOUR_TURN[l.language] ?? YOUR_TURN.English, ask: true });
      // Everything was taught two parts ago and the tutor still goes on: this is the end.
      if (!talk && where()?.over > 1 && steps.length && !steps.at(-1).done && isGo(l.history.findLast(h => h.role === 'student'))) send({ done: true });
      if (!steps.length) throw new LLMError('The model did not answer in the lesson format. Try again, or use a larger model.');
    } catch (e) {
      if (signal.aborted || !res.headersSent) throw e;
      send({ error: e instanceof LLMError ? e.message : 'The lesson stream broke off.' });
    }
    res.end();
  },
  // Draws one thing. "better" asks the slower, more careful model.
  async '/api/draw'(b, res, cfg, signal) {
    const subject = str(b.subject, 160).trim(), wanted = (Array.isArray(b.parts) ? b.parts : []).map(p => str(p, 40).trim()).filter(Boolean).slice(0, 12);
    if (!subject) throw new BadRequest('Nothing to draw.');
    const first = b.fix ? drafts.get(b.fix) : null, known = !b.fix && drawings.match(subject, wanted);
    if (b.fix && !(first?.wrong?.length)) throw new BadRequest('Nothing to correct.');
    if (known) return json(res, 200, { ...toBoard(known, wanted, { subject: known.title, key: known.key }), known: true });
    const model = b.better ? cfg.artModels?.[1] : cfg.artModels?.[0] ?? cfg.model;
    if (!model) throw new LLMError('No second illustrator.');
    const text = await complete({ ...cfg, model, fallbacks: b.better ? cfg.artModels.slice(2) : cfg.fallbacks.filter(m => /lite/.test(m) && m !== model), local: '', hedgeMs: b.better ? 200_000 : 9000, stallMs: 60_000, waitMs: 170_000 }, first ? fixPrompt({ subject, parts: wanted, ...first }) : artPrompt({ subject, parts: wanted }), { ...(first && { images: [first.sheet] }), signal: AbortSignal.any([signal, AbortSignal.timeout(b.better ? 170_000 : 60_000)]) });
    const from = text.indexOf('<svg'), to = text.lastIndexOf('</svg>'), svg = text.slice(Math.max(0, from), to < 0 ? undefined : to + 6), art = readSvg(svg);
    if (art.total < 12 || !partNames(art).length) throw new LLMError('The drawing did not come out.');
    const draft = randomBytes(8).toString('hex');
    drafts.set(draft, { subject, svg });
    if (drafts.size > 40) drafts.delete(drafts.keys().next().value);
    json(res, 200, { ...toBoard(art, wanted, { subject, key: draft }), draft });
  },
  // Looks at a finished drawing the way a teacher would, and keeps the good ones on this computer.
  async '/api/judge'(b, res, cfg, signal) {
    const draft = drafts.get(b.draft);
    if (!draft || typeof b.sheet !== 'string' || b.sheet.length > 2_000_000 || !/^[A-Za-z0-9+/=]+$/.test(b.sheet)) throw new BadRequest('No drawing to look at.');
    if (cfg.provider === 'ollama') throw new LLMError('A local model is too slow for this.');
    const [model, ...fallbacks] = [cfg.model, ...cfg.fallbacks].sort((x, y) => /lite/.test(y) - /lite/.test(x));
    const a = firstObject(await complete({ ...cfg, model, fallbacks, local: '' }, judgePrompt({ subject: draft.subject, parts: partNames(readSvg(draft.svg)) }), { images: [b.sheet], signal }));
    const points = Math.min(10, Math.max(0, Number(a?.points) || 0));
    if (points >= 7) drawings.save(draft.subject, draft.svg, points);
    draft.wrong = (Array.isArray(a?.wrong) ? a.wrong : []).map(x => str(x, 200)).filter(Boolean).slice(0, 5);
    if (draft.wrong.length) draft.sheet = b.sheet;
    json(res, 200, { points, wrong: draft.wrong });
  },
  // Looks at a numbered sheet of pictures and says which one teaches the point, or 0 for none.
  async '/api/pick'(b, res, cfg, signal) {
    const count = Math.min(6, Math.max(1, Math.round(typeof b.count === 'number' ? b.count : 1) || 1));
    if (typeof b.sheet !== 'string' || !/^[A-Za-z0-9+/=]+$/.test(b.sheet)) throw new BadRequest('No pictures to look at.');
    if (cfg.provider === 'ollama') throw new LLMError('A local model is too slow for this.');
    // The small models do this well, and it leaves the better ones free to teach.
    const [model, ...fallbacks] = [cfg.model, ...cfg.fallbacks].sort((x, y) => /lite/.test(y) - /lite/.test(x));
    const answer = await complete({ ...cfg, model, fallbacks, local: '' }, pickPrompt({ count, search: str(b.search, 90), caption: str(b.caption, 90), say: str(b.say, 600) }), { images: [b.sheet], signal });
    json(res, 200, { pick: allowedPick(firstObject(answer), count) });
  },
  async '/api/icons'(b, res) {
    const names = (Array.isArray(b.names) ? b.names : []).slice(0, 6).map(x => str(x, 90));
    json(res, 200, { icons: names.map(x => iconPaths(chooseIcon(x))) });
  },
  async '/api/speech'(b, res, cfg, signal) {
    const text = typeof b.text === 'string' ? b.text.trim().slice(0, 1200) : '';
    if (!text) throw new BadRequest('Nothing to say.');
    const pick = (v, d) => (typeof v === 'string' && /^[\w -]{1,30}$/.test(v) ? v : d);
    const head = () => { if (!res.headersSent) res.writeHead(200, { 'content-type': 'audio/l16;rate=24000;channels=1', 'cache-control': 'no-store' }); };
    const job = { text, voice: pick(b.voice, 'Kore'), signal };
    if (!b.stream) { const all = await speech(cfg, job); head(); return res.end(all); }
    try { await speech(cfg, { ...job, onSound: c => { head(); res.write(c); } }); res.end(); }
    catch (e) { if (!res.headersSent) throw e; res.destroy(); } // cut off: the player must not take it for the whole line
  },
  async '/api/recap'(b, res, cfg, signal) {
    const l = readLesson(b, cfg);
    const transcript = l.history.map(h => (h.role === 'student' ? `Student: ${h.text}` : h.steps.map(s => `Tutor: ${s.say}${s.board ? ` [board: ${JSON.stringify(slim(s.board))}]` : ''}`).join('\n'))).join('\n').slice(-12000);
    const recap = cleanRecap(firstObject(await complete(cfg, recapPrompt({ ...l, transcript }), { signal, schema: recapSchema })));
    if (!recap) throw new LLMError('The model did not return a usable recap. Try again.');
    json(res, 200, recap);
  },
  async '/api/course'(b, res, cfg, signal) {
    const l = readLesson(b, cfg);
    const course = cleanCourse(firstObject(await complete(cfg, coursePrompt(l), { images: l.images, signal, schema: courseSchema })));
    if (!course) throw new LLMError('The model did not return a usable course plan. Try again.');
    json(res, 200, course);
  },
  async '/api/fetch'(b, res, cfg, signal) {
    let got;
    try { got = await fetchUrl(str(b.url, 4000), { signal }); } catch (e) { if (signal.aborted) throw e; throw new BadRequest(e.name === 'TimeoutError' ? 'That page took too long to answer.' : e.message); }
    // Word and PowerPoint files have "xml" in their type too, but they are not pages.
    if (/^(text\/(html|xml)|application\/(xhtml\+)?xml)$/.test(got.type)) return json(res, 200, { kind: 'text', ...htmlToText(decodeText(got.body, got.charset)) });
    if (got.type.startsWith('text/')) return json(res, 200, { kind: 'text', title: got.url, text: decodeText(got.body, got.charset) });
    let name = new URL(got.url).pathname.split('/').pop() || 'file';
    try { name = decodeURIComponent(name); } catch { /* a stray % in the name */ }
    json(res, 200, { kind: 'file', type: got.type, name, data: got.body.toString('base64') });
  },
};

async function serveStatic(pathname, res) {
  const vendor = /^\/vendor\/(\w+)\/(.+)$/.exec(pathname);
  if (vendor && !Object.hasOwn(VENDOR, vendor[1])) return json(res, 404, { error: 'Not found' });
  const base = path.join(ROOT, vendor ? `node_modules/${VENDOR[vendor[1]]}` : 'public');
  const file = path.join(base, vendor ? vendor[2] : pathname === '/' ? 'index.html' : pathname);
  if (!file.startsWith(base + path.sep)) return json(res, 404, { error: 'Not found' });
  try {
    let data = await readFile(file);
    if (pathname === '/' || pathname === '/index.html') data = data.toString().replace('</head>', `<meta name="app-version" content="${VERSION}">\n</head>`);
    if (pathname === '/voice-worker.js') res.setHeader('content-security-policy', VOICE_CSP);
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': vendor ? 'max-age=86400' : 'no-cache' });
    res.end(data);
  } catch { json(res, 404, { error: 'Not found' }); }
}

export function createServer(cfg = config(), { host = '127.0.0.1' } = {}) {
  const localOnly = ['127.0.0.1', 'localhost', '::1'].includes(host);
  return http.createServer(async (req, res) => {
    res.setHeader('content-security-policy', CSP);
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'no-referrer');
    res.setHeader('x-app-version', VERSION);
    const abort = new AbortController();
    res.on('close', () => { if (!res.writableEnded) abort.abort(); });
    try {
      // Stops other websites from reaching a tutor running on this computer.
      if (localOnly && !/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(req.headers.host ?? '')) return json(res, 403, { error: 'Unknown host' });
      const origin = req.headers.origin;
      if (req.method === 'POST' && origin && URL.parse(origin)?.host !== req.headers.host) return json(res, 403, { error: 'Cross-site request' });
      let pathname, file;
      try { ({ pathname } = new URL(req.url, 'http://x')); file = decodeURIComponent(pathname); } catch { return json(res, 400, { error: 'Bad address' }); }
      if (pathname === '/api/status') return json(res, 200, await status(cfg));
      if (Object.hasOwn(routes, pathname)) {
        if (req.method !== 'POST') return json(res, 405, { error: 'Use POST' });
        return await routes[pathname](await readJson(req), res, cfg, abort.signal);
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Method not allowed' });
      const small = /^\/mini\/([a-z0-9-]+)\.svg$/.exec(file), art = small && drawings.items.get(small[1]); // a checked drawing for the start screen
      if (art?.checked) { res.writeHead(200, { 'content-type': TYPES['.svg'], 'cache-control': 'max-age=3600' }); return res.end(mini(art)); }
      await serveStatic(file, res);
    } catch (e) {
      if (abort.signal.aborted) return;
      if (e?.name === 'TimeoutError') e = new LLMError('The AI service took too long. Try again.');
      const known = e instanceof BadRequest || e instanceof LLMError;
      if (!known) console.error(e);
      if (!res.headersSent) json(res, e instanceof BadRequest ? 400 : e instanceof LLMError ? 502 : 500, { error: known ? e.message : 'Something went wrong on the server.' });
      else res.end();
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try { process.loadEnvFile(path.join(ROOT, '.env')); } catch { /* .env is optional */ }
  const host = process.env.HOST || '127.0.0.1', port = Number(process.env.PORT) || 4321, cfg = config();
  createServer(cfg, { host }).listen(port, host, () => console.log(`Personal Tutor AI: http://${host === '127.0.0.1' ? 'localhost' : host}:${port}  (${cfg.provider}, ${cfg.model})`));
}

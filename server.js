import http from 'node:http';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chat, complete, config, LLMError, status } from './lib/llm.js';
import { artParts, cleanCourse, cleanRecap, cleanStep, firstObject, ObjectStream, slim } from './public/parse.js';
import { artPrompt, pickPrompt, coursePrompt, notesPrompt, recapPrompt, turnPrompt } from './lib/prompts.js';
import { artSchema, courseSchema, recapSchema, turnSchema } from './lib/schema.js';
import { chooseIcon, iconPaths } from './lib/icons.js';
import { speech } from './lib/speech.js';
import { fetchUrl, htmlToText, pickRelevant } from './lib/source.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.webmanifest': 'application/manifest+json' };
const VENDOR = {
  mp4: 'mp4-muxer/build', katex: 'katex/dist', pdfjs: 'pdfjs-dist/build', fflate: 'fflate/esm', kalam: '@fontsource/kalam', atkinson: '@fontsource/atkinson-hyperlegible', smiles: 'smiles-drawer/dist', d3array: 'd3-array/dist', d3geo: 'd3-geo/dist', topojson: 'topojson-client/dist', atlas: 'world-atlas' };
const CSP = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' https://en.wikipedia.org https://commons.wikimedia.org https://upload.wikimedia.org https://thumb.wikimedia.org https://bioicons.com; media-src 'self' blob:; font-src 'self' data:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";
// The optional natural voice runs in one worker, and only that file may reach the model hosts.
const VOICE_CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval' blob: https://cdn.jsdelivr.net/npm/; connect-src https://cdn.jsdelivr.net https://huggingface.co https://*.huggingface.co https://*.hf.co blob: data:; worker-src blob:";
// Lets an open tab notice that it is older than the server.
const VERSION = ['public', 'lib', '.'].reduce((h, d) => { for (const f of readdirSync(path.join(ROOT, d)).sort()) if (/\.(js|html|css)$/.test(f)) h.update(readFileSync(path.join(ROOT, d, f))); return h; }, createHash('sha256')).digest('hex').slice(0, 12);
const MAX_BODY = 25 * 1024 * 1024;

class BadRequest extends Error {}

async function readJson(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new BadRequest('Send JSON.');
  const parts = [];
  let size = 0;
  for await (const c of req) {
    if ((size += c.length) > MAX_BODY) throw new BadRequest('That is too much material for one lesson.');
    parts.push(c);
  }
  try { return JSON.parse(Buffer.concat(parts)); } catch { throw new BadRequest('Bad JSON.'); }
}

// Weaker models sometimes pick a ready picture of something else, or boxes with words in them. Better nothing than the wrong thing.
const stems = s => new Set((s.toLowerCase().match(/[a-z]{4,}/g) ?? []).map(w => w.replace(/s$/, '')));
export function fits(step, lesson) {
  const b = step?.board;
  if (b?.type === 'drawing' && b.ready) {
    const about = stems(`${lesson.topic} ${lesson.title ?? ''} ${step.say}`), key = stems(b.ready.replace('circuit', 'circuit battery voltage resistor current electric'));
    if (![...key].some(w => about.has(w)) && ![...stems(b.parts.map(p => p.name).join(' '))].filter(w => about.has(w)).length) delete step.board;
  }
  if (b?.type === 'sketch' && lesson.mode === 'topic' && b.shapes.every(x => x.kind === 'rect' || x.kind === 'label' || x.text)) {
    const names = b.shapes.map(x => x.text).filter(Boolean).slice(0, 5);
    if (names.length) step.board = { type: 'icons', items: names.map(t => ({ icon: t, n: 1, label: t, strokes: [] })), arrows: b.shapes.some(x => x.kind === 'arrow') }; else delete step.board;
  }
  if (b?.type === 'balance' && !/[a-z]/i.test([...b.left, ...b.right].join('')) && b.left.length + b.right.length < 3) delete step.board;
  return step && (step.say || step.board || step.done) ? step : null;
}

// The model's own list of pictures with people or foreign labels overrules its choice.
export function allowedPick(a, count) {
  const pick = Number(a?.pick), no = [a?.people, a?.foreign].flatMap(x => (Array.isArray(x) ? x.map(Number) : []));
  return Number.isInteger(pick) && pick >= 1 && pick <= count && !no.includes(pick) ? pick : 0;
}

function readLesson(b, cfg) {
  const s = (v, max, d = '') => (typeof v === 'string' ? v.trim().slice(0, max) : '') || d;
  const topic = s(b.topic, 4000);
  if (!topic) throw new BadRequest('Tell the tutor what you want to learn.');
  const history = (Array.isArray(b.history) ? b.history : []).slice(-40)
    .map(h => (h?.role === 'tutor' ? { role: 'tutor', steps: (Array.isArray(h.steps) ? h.steps : []).map(cleanStep).filter(Boolean) }
      : { role: 'student', text: s(h?.text, 4000, '...'), interrupted: h?.interrupted === true }));
  const lastSaid = history.filter(h => h.role === 'student').at(-1)?.text ?? '';
  return {
    topic, history, web: b.web !== false, titled: b.titled !== false,
    mode: ['topic', 'homework', 'exam'].includes(b.mode) ? b.mode : 'topic',
    level: s(b.level, 60, 'high school'), language: s(b.language, 40, 'English'), notes: s(b.notes, 6000),
    source: pickRelevant(s(b.source, 5_000_000), `${topic} ${lastSaid}`, cfg.sourceChars),
    images: (Array.isArray(b.images) ? b.images : []).filter(i => typeof i === 'string' && /^[A-Za-z0-9+/=]+$/.test(i)).slice(0, 4),
  };
}

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const json = (res, code, data) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };

const routes = {
  async '/api/notes'(b, res, cfg, signal) {
    const l = readLesson(b, cfg);
    json(res, 200, { notes: (await complete(cfg, notesPrompt(l), { images: l.images, signal })).trim() });
  },
  // Streams one lesson step per line as the model produces them.
  async '/api/turn'(b, res, cfg, signal) {
    const l = readLesson(b, cfg);
    const parser = new ObjectStream();
    let sent = 0;
    const send = o => { if (!res.headersSent) res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' }); res.write(JSON.stringify(o) + '\n'); };
    try {
      for await (const t of chat(cfg, turnPrompt(l), { images: l.images, signal, schema: turnSchema, ...(l.history.length && !cfg.hedgeMs && { hedgeMs: 3500 }) })) { // later parts are written ahead of time, so the better model may take longer
        for (const raw of parser.push(t)) {
          const step = fits(cleanStep(raw), l);
          if (step) { send(step); sent++; }
        }
      }
      if (!sent) throw new LLMError('The model did not answer in the lesson format. Try again, or use a larger model.');
    } catch (e) {
      if (signal.aborted || !res.headersSent) throw e;
      send({ error: e instanceof LLMError ? e.message : 'The lesson stream broke off.' });
    }
    res.end();
  },
  async '/api/draw'(b, res, cfg, signal) {
    const want = cleanStep({ board: { type: 'drawing', subject: b.subject, parts: b.parts } })?.board;
    if (!want) throw new BadRequest('Nothing to draw.');
    const names = want.parts.map(p => p.name);
    let art;
    for (const model of [cfg.model, cfg.fallbacks?.[0]].filter(Boolean)) {
      const raw = artParts(await complete({ ...cfg, model, local: '' }, artPrompt({ subject: want.subject, parts: names }), { signal, schema: artSchema }));
      art = cleanStep({ board: { type: 'drawing', subject: want.subject, parts: raw } })?.board;
      if (art?.parts.some(p => p.strokes.length)) break;
    }
    if (!art?.parts.some(p => p.strokes.length)) throw new LLMError('The drawing did not come out.');
    // Keep the order the tutor's marks rely on.
    json(res, 200, { ...art, parts: names.map((n, i) => art.parts.find(p => p.name.toLowerCase() === n.toLowerCase()) ?? { ...(art.parts[i] ?? { strokes: [] }), name: n }) });
  },
  // Looks at a numbered sheet of pictures and says which one teaches the point, or 0 for none.
  async '/api/pick'(b, res, cfg, signal) {
    const count = Math.min(6, Math.max(1, Math.round(Number(b.count)) || 1));
    if (typeof b.sheet !== 'string' || !/^[A-Za-z0-9+/=]+$/.test(b.sheet)) throw new BadRequest('No pictures to look at.');
    if (cfg.provider === 'ollama') throw new LLMError('A local model is too slow for this.');
    // The small models do this well, and it leaves the better ones free to teach.
    const [model, ...fallbacks] = [cfg.model, ...cfg.fallbacks].sort((x, y) => /lite/.test(y) - /lite/.test(x));
    const answer = await complete({ ...cfg, model, fallbacks, local: '' }, pickPrompt({ count, search: str(b.search, 90), caption: str(b.caption, 90), say: str(b.say, 600) }), { images: [b.sheet], signal });
    json(res, 200, { pick: allowedPick(firstObject(answer), count) });
  },
  async '/api/icons'(b, res) {
    const names = (Array.isArray(b.names) ? b.names : []).slice(0, 6).map(x => String(x).slice(0, 90));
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
  async '/api/fetch'(b, res) {
    let got;
    try { got = await fetchUrl(String(b.url ?? '')); } catch (e) { throw new BadRequest(e.message); }
    if (/html|xml/.test(got.type)) return json(res, 200, { kind: 'text', ...htmlToText(got.body.toString('utf8')) });
    if (got.type.startsWith('text/')) return json(res, 200, { kind: 'text', title: got.url, text: got.body.toString('utf8') });
    json(res, 200, { kind: 'file', type: got.type, name: decodeURIComponent(new URL(got.url).pathname.split('/').pop() || 'file'), data: got.body.toString('base64') });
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
      const { pathname } = new URL(req.url, 'http://x');
      if (pathname === '/api/status') return json(res, 200, await status(cfg));
      if (Object.hasOwn(routes, pathname)) {
        if (req.method !== 'POST') return json(res, 405, { error: 'Use POST' });
        return await routes[pathname](await readJson(req), res, cfg, abort.signal);
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Method not allowed' });
      await serveStatic(decodeURIComponent(pathname), res);
    } catch (e) {
      if (abort.signal.aborted) return;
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

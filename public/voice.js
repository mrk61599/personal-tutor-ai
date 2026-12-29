import * as store from './store.js';
import { pauses, sentences, unmark } from './timing.js';

// Three voices: a hosted teacher voice (natural, needs a free key), Kokoro (natural, English, on this device) and the browser's own.
export const LANGS = {
  English: 'en-US', 'Spanish': 'es-ES', French: 'fr-FR', German: 'de-DE', Italian: 'it-IT', Portuguese: 'pt-BR', Hindi: 'hi-IN', Gujarati: 'gu-IN',
  Chinese: 'zh-CN', Japanese: 'ja-JP', Korean: 'ko-KR', Arabic: 'ar-SA', Malay: 'ms-MY', Indonesian: 'id-ID', Russian: 'ru-RU', Turkish: 'tr-TR',
};

export const spoken = text => text.replace(/\\[a-z]+/gi, ' ').replace(/\$(?!\d)|[*_`{}\\]/g, '').replace(/\s+/g, ' ').trim();
export const seconds = (text, rate = 1) => {
  const wide = (text.match(/[\u3000-\u9fff\uac00-\ud7af]/g) ?? []).length;
  return Math.max(0.8, (text.length - wide) / 12 + wide / 4) / rate;
};

let ctx;
export const audioContext = () => (ctx ??= new AudioContext());

class Kokoro {
  worker = null; ready = null; jobs = new Map(); id = 0; cache = new Map();
  load(onProgress) {
    return (this.ready ??= new Promise((resolve, reject) => {
      this.worker = new Worker('/voice-worker.js', { type: 'module' });
      const fail = msg => {
        this.worker.terminate(); this.ready = null; this.cache.clear();
        for (const j of this.jobs.values()) j.reject(new Error(msg));
        this.jobs.clear();
        reject(new Error(msg));
      };
      this.worker.onerror = () => fail('The natural voice could not start.');
      this.worker.onmessage = ({ data }) => {
        if (data.progress !== undefined) onProgress?.(data.progress);
        else if (data.ready) resolve();
        else if (data.fatal) fail(data.fatal);
        else {
          const job = this.jobs.get(data.id);
          this.jobs.delete(data.id);
          data.error ? job?.reject(new Error(data.error)) : job?.resolve(data);
        }
      };
    }));
  }
  // Speech is made ahead of time and kept, so replays and videos do not wait twice.
  make(text) {
    if (!this.cache.has(text)) {
      if (this.cache.size > 150) this.cache.delete(this.cache.keys().next().value);
      const id = ++this.id;
      const p = this.ready.then(() => new Promise((resolve, reject) => { this.jobs.set(id, { resolve, reject }); this.worker.postMessage({ id, text });
        setTimeout(() => { if (this.jobs.delete(id)) reject(new Error('The voice took too long.')); }, 60_000); }))
        .then(({ audio, rate }) => { const b = audioContext().createBuffer(1, audio.length, rate); b.copyToChannel(audio, 0); return b; });
      p.catch(() => this.cache.delete(text));
      this.cache.set(text, p);
    }
    return this.cache.get(text);
  }
}
export const kokoro = new Kokoro();

// ---- One clip per step, made before the step is shown. The clip's own clock drives the drawing.
const clips = new Map();
let restUntil = 0; // the free voice ran out: leave it alone for a while
let wanted = new AbortController();
const unfinished = new Set(); // clips that end with `drop`
// Forget speech that is still being made, for example after an interruption. What is asked for next is made anew.
export const drop = () => { wanted.abort(); wanted = new AbortController(); for (const id of unfinished) clips.delete(id); unfinished.clear(); };
let slots = 2; const line = [];
const slot = async () => { if (slots > 0) slots--; else await new Promise(ok => line.push(ok)); };
const free = () => { const n = line.shift(); if (n) n(); else slots++; };

async function fromBlob(blob) {
  const buffer = await audioContext().decodeAudioData(await blob.arrayBuffer());
  return { kind: 'audio', url: URL.createObjectURL(blob), buffer, duration: buffer.duration, quiet: pauses(buffer.getChannelData(0), buffer.sampleRate) };
}

function wav(buffer) {
  const s = buffer.getChannelData(0), v = new DataView(new ArrayBuffer(44 + s.length * 2)), put = (o, x) => [...x].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  put(0, 'RIFF'); v.setUint32(4, 36 + s.length * 2, true); put(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, buffer.sampleRate, true); v.setUint32(28, buffer.sampleRate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); put(36, 'data'); v.setUint32(40, s.length * 2, true);
  s.forEach((x, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x)) * 32767, true));
  return new Blob([v], { type: 'audio/wav' });
}

const fromPcm = bytes => {
  const s = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >> 1), buffer = audioContext().createBuffer(1, Math.max(1, s.length), 24000), out = buffer.getChannelData(0);
  for (let i = 0; i < s.length; i++) out[i] = s[i] / 32768;
  return buffer;
};

let pace = 10.5; // characters a second, learned from the clips so far

// The clip is handed over at the first sound and goes on arriving, even while it plays. `whole` settles when all of it is here.
async function teacher(text, language, own) {
  const signal = own ?? wanted.signal;
  const id = `5|${language}|${text}`; // the number changes when the way of speaking does
  const saved = await Promise.race([store.get('voice', id), new Promise(ok => setTimeout(ok, 400))]).catch(() => null);
  if (saved) try { return await fromBlob(saved.blob); } catch { /* unreadable: make it again */ }
  if (Date.now() < restUntil && !own) throw new Error('resting');
  await slot();
  let handed = false;
  try {
    signal.throwIfAborted();
    const late = new AbortController(), lateTimer = setTimeout(() => late.abort(new Error('The voice took too long.')), 12_000);
    const res = await fetch('/api/speech', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, stream: true }), signal: AbortSignal.any([signal, late.signal]) });
    clearTimeout(lateTimer);
    if (!res.ok) { restUntil = Date.now() + 15_000; throw new Error((await res.json().catch(() => ({}))).error ?? 'The voice did not answer.'); }
    const reader = res.body.getReader(), clip = { kind: 'stream', duration: text.length / pace + 0.4, quiet: [], chunks: [], ended: false };
    let odd = null;
    // Whatever goes wrong on the way, the lesson never waits long for a voice.
    const within = (p, ms) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => { reader.cancel().catch(() => {}); no(new Error('The voice took too long.')); }, ms); })]).finally(() => clearTimeout(t)); };
    const read = async () => {
      const { value, done } = await within(reader.read(), 8000);
      if (done) return false;
      let b = odd ? new Uint8Array([...odd, ...value]) : value; // samples are two bytes: never split one
      odd = b.length % 2 ? b.slice(-1) : null; if (odd) b = b.slice(0, -1);
      if (b.length) clip.chunks.push(fromPcm(b.byteOffset % 2 ? b.slice() : b));
      return true;
    };
    const rest = async () => {
      while (await read());
      const n = clip.chunks.reduce((t, c) => t + c.length, 0), whole = audioContext().createBuffer(1, Math.max(1, n), 24000);
      let at = 0;
      for (const c of clip.chunks) { whole.copyToChannel(c.getChannelData(0), 0, at); at += c.length; }
      const blob = wav(whole);
      store.put('voice', { id, blob }).catch(() => {});
      if (text.length > 30) pace = Math.min(20, Math.max(2.5, pace + (text.length / whole.duration - pace) * 0.3));
      Object.assign(clip, { kind: 'audio', url: URL.createObjectURL(blob), buffer: whole, duration: whole.duration, quiet: pauses(whole.getChannelData(0), 24000) });
    };
    while (!clip.chunks.length && await read());
    if (!clip.chunks.length) throw new Error('The voice sent no sound.');
    handed = true;
    clip.whole = rest().catch(() => { clip.broken = true; }).finally(() => { clip.ended = true; free(); });
    return clip;
  } finally { if (!handed) free(); }
}

async function natural(text) {
  const lines = await Promise.all(sentences(text).map(s => kokoro.make(s)));
  const rate = lines[0].sampleRate, gap = Math.round(rate * 0.2), total = lines.reduce((t, b) => t + b.length + gap, 0);
  const buffer = audioContext().createBuffer(1, total, rate);
  let at = 0;
  for (const b of lines) { buffer.copyToChannel(b.getChannelData(0), 0, at); at += b.length + gap; }
  return { kind: 'audio', url: URL.createObjectURL(wav(buffer)), buffer, duration: buffer.duration, quiet: pauses(buffer.getChannelData(0), rate) };
}

let limited = false; // the last trouble was the free limit, which passes
const timed = (text, kind) => ({ kind, duration: seconds(text), quiet: [] });
export let onFallback = () => {};
export const whenFallback = fn => { onFallback = fn; };

// Never fails: the best voice that works is used, down to captions alone.
// `signal` is for work that must outlive the lesson on screen, such as a video.
export function prepare(say, { language, engine, signal }) {
  const text = spoken(unmark(say));
  if (!text) return Promise.resolve({ text, ...timed(text, 'silent'), duration: 1.6 });
  const id = `${engine}|${language}|${text}`;
  if (!clips.has(id)) {
    const work = (async () => {
      if (engine === 'off') return timed(text, 'silent');
      if (engine === 'teacher') try { return await teacher(text, language, signal); } catch (e) {
        if (e.name === 'AbortError') return { ...timed(text, 'silent'), temporary: true };
        if (e.message !== 'resting') { limited = /limit/i.test(e.message); onFallback(e.message); }
      }
      if (language === 'English' && kokoro.ready && engine !== 'browser') try { return await natural(text); } catch { /* next voice */ }
      const has = 'speechSynthesis' in window && speechSynthesis.getVoices().length;
      return { ...timed(text, has ? 'browser' : 'silent'), temporary: engine !== 'browser', limited: engine === 'teacher' && limited };
    })().then(c => Object.assign(c, { text, lang: LANGS[language] ?? 'en-US' }));
    clips.set(id, work);
    if (!signal) unfinished.add(id);
    work.then(async c => { await c.whole; if (clips.get(id) !== work) return; unfinished.delete(id); if (c.temporary || c.broken) clips.delete(id); });
    if (clips.size > 80) { const [k, old] = clips.entries().next().value; clips.delete(k); old.then(c => c.url && setTimeout(() => URL.revokeObjectURL(c.url), 120_000)); }
  }
  return clips.get(id);
}

let now = null; // what is being said
export const stop = () => now?.stop();
export const pause = () => now?.pause();
export const resume = () => now?.resume();

// Plays a clip. onTick gets the position in the clip, in seconds. Resolves false when stopped part-way.
export function perform(clip, { rate = 1, onTick }) {
  now?.stop(); // never two voices at once
  const planned = clip.duration; // the drawing was timed for this, even if the voice turns out shorter
  return new Promise(resolve => {
    let timer;
    const finish = done => { clearInterval(timer); if (now === me) now = null; if (done) onTick(Math.max(planned, clip.duration)); resolve(done); };
    const watch = time => { clearInterval(timer); timer = setInterval(() => onTick(Math.min(clip.duration, time())), 25); };
    // A plain clock, for captions without sound.
    const silent = (from = 0, tick = onTick) => {
      let t = from, last = performance.now(), going = true;
      clearInterval(timer);
      timer = setInterval(() => {
        const n = performance.now(); if (going) t += (n - last) / 1000 * rate; last = n;
        if (t >= clip.duration) { tick(clip.duration); finish(true); } else tick(t);
      }, 25);
      return { stop: () => finish(false), pause: () => { going = false; }, resume: () => { going = true; } };
    };
    const speech = () => {
      const lines = sentences(clip.text), perChar = clip.duration / clip.text.length;
      let i = 0, base = 0, at = 0, seen = performance.now(), live = false, words = false, u;
      const say = () => {
        if (i >= lines.length) return finish(true);
        base = Math.max(base, clip.text.indexOf(lines[i], base)); at = base; live = false;
        u = new SpeechSynthesisUtterance(lines[i]);
        u.lang = clip.lang; u.rate = rate;
        const voices = speechSynthesis.getVoices().filter(v => v.lang.replace('_', '-').startsWith(clip.lang.slice(0, 2)));
        u.voice = voices.find(v => /natural|premium|enhanced|siri/i.test(v.name)) ?? voices.find(v => v.default) ?? voices.find(v => v.lang === clip.lang) ?? voices[0] ?? null;
        const mine = u;
        // Some browsers never report the end of speech.
        const guard = setTimeout(() => next(), seconds(lines[i], rate) * 2500 + 4000);
        const next = () => { clearTimeout(guard); clearTimeout(dumb); if (u !== mine) return; base += lines[i].length; i++; say(); };
        // A voice that never starts is given up: the captions go on alone.
        const dumb = setTimeout(() => { if (u !== mine || live) return; clearTimeout(guard); u = null; speechSynthesis.cancel(); now = me = silent(at * perChar); }, 4000);
        u.onstart = () => { live = true; clearTimeout(dumb); seen = performance.now(); };
        u.onboundary = e => { words = true; at = base + e.charIndex; seen = performance.now(); };
        u.onend = next;
        // Browsers refuse to speak before the first click on a page: keep the pace with captions instead.
        u.onerror = () => { clearTimeout(guard); clearTimeout(dumb); if (u !== mine) return; u = null; now = me = silent(at * perChar); };
        speechSynthesis.speak(u);
      };
      watch(() => (at + (live ? Math.min(words ? 12 : lines[i]?.length ?? 0, (performance.now() - seen) / 1000 * rate / perChar) : 0)) * perChar);
      const cut = () => { u = null; speechSynthesis.cancel(); live = false; };
      queueMicrotask(say);
      return { stop: () => { cut(); finish(false); }, pause: cut, resume: say };
    };
    // The sound can stop dead, for example when headphones are switched. True when `at` has not moved for `ms`.
    const stuck = ms => {
      let last = -1, since = performance.now();
      return (at, held) => { if (held || at !== last) { last = at; since = performance.now(); } return performance.now() - since > ms; };
    };
    // Plays a clip that is still arriving. Its length is a guess until the end is in.
    const stream = () => {
      const c = audioContext(), nodes = [];
      const plan = clip.duration, chunks = clip.chunks;
      let next = 0, from = 0, n = 0, known = null, held = false;
      const still = stuck(1500);
      // Once the real length is known, the rest of the drawing is stretched or squeezed to end with the voice.
      const place = t => {
        if (!clip.ended || clip.broken) return Math.min(plan * 0.97, t);
        const real = next - from;
        known ??= { t, at: Math.min(plan * 0.97, t) };
        return real > known.t ? known.at + (t - known.t) * (plan - known.at) / (real - known.t) : plan;
      };
      const feed = () => {
        for (; n < chunks.length; n++) {
          if (!n) from = next = c.currentTime + 0.25;
          const s = new AudioBufferSourceNode(c, { buffer: chunks[n] });
          s.connect(c.destination);
          if (next < c.currentTime) { from += c.currentTime - next; next = c.currentTime; } // it ran dry for a moment
          s.start(next); next += chunks[n].duration; nodes.push(s);
        }
        const t = Math.max(0, Math.min(c.currentTime, next) - from); // never past the sound that is here, so the chalk never goes back
        if (clip.broken && c.currentTime >= next) { clearInterval(timer); now = me = silent(t); } // the rest is lost: finish the step with captions
        else if (still(c.currentTime, held) && clip.ended) { // go on from here without the audio clock
          clearInterval(timer); nodes.forEach(s => s.stop());
          now = me = clip.url ? audio(t, place) : silent(t, x => onTick(place(x)));
        } else if (clip.ended && c.currentTime >= next) { onTick(plan); finish(true); }
        else onTick(place(t));
      };
      c.resume(); timer = setInterval(feed, 25);
      return { stop: () => { nodes.forEach(s => s.stop()); c.resume(); finish(false); }, pause: () => { held = true; c.suspend(); }, resume: () => { held = false; c.resume(); } };
    };
    const audio = (from = 0, place = t => t) => {
      const a = new Audio(clip.url), tick = t => onTick(place(t)), still = stuck(4000);
      if (from) a.currentTime = from;
      a.playbackRate = rate; a.preservesPitch = true;
      let ended = false, held = false;
      const alone = () => { ended = true; a.pause(); now = me = silent(a.currentTime, tick); };
      a.onended = () => { if (ended) return; ended = true; tick(clip.duration); finish(true); };
      clearInterval(timer);
      timer = setInterval(() => { if (still(a.currentTime, held)) alone(); else tick(Math.min(clip.duration, a.currentTime)); }, 25);
      const go = () => a.play().catch(e => { if (e.name !== 'AbortError' && !ended && !held) alone(); });
      queueMicrotask(go);
      return { stop: () => { ended = true; a.pause(); finish(false); }, pause: () => { held = true; a.pause(); }, resume: () => { held = false; go(); } };
    };
    let me = clip.kind === 'audio' ? audio() : clip.kind === 'stream' ? stream() : clip.kind === 'browser' ? speech() : silent();
    now = me;
  });
}

const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
export const canListen = !!Recognition;

export function listen(language, { onText, onEnd }) {
  const r = new Recognition();
  r.lang = LANGS[language] ?? 'en-US';
  r.interimResults = true;
  let text = '', error = '';
  r.onresult = e => { text = [...e.results].map(x => x[0].transcript).join(''); onText(text); };
  r.onerror = e => { error = e.error; };
  r.onend = () => onEnd(text.trim(), error);
  r.start();
  return () => r.stop();
}

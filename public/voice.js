// Two voices: the one built into the browser (instant, any language) and Kokoro (natural, English, optional download).
export const LANGS = {
  English: 'en-US', 'Spanish': 'es-ES', French: 'fr-FR', German: 'de-DE', Italian: 'it-IT', Portuguese: 'pt-BR', Hindi: 'hi-IN', Gujarati: 'gu-IN',
  Chinese: 'zh-CN', Japanese: 'ja-JP', Korean: 'ko-KR', Arabic: 'ar-SA', Malay: 'ms-MY', Indonesian: 'id-ID', Russian: 'ru-RU', Turkish: 'tr-TR',
};

export const sentences = text => text.match(/[^.!?。！？।]+(?:[.!?。！？।]+(?=\s|$|[^\x00-\x7F])|$|[.!?]+)/g)?.map(s => s.trim()).filter(Boolean) ?? [];
export const spoken = text => text.replace(/\\[a-z]+/gi, ' ').replace(/[$*_`{}\\]/g, '').replace(/\s+/g, ' ').trim();
export const seconds = (text, rate = 1) => {
  const wide = (text.match(/[\u3000-\u9fff\uac00-\ud7af]/g) ?? []).length;
  return Math.max(0.8, (text.length - wide) / 14 + wide / 4.5) / rate;
};

let stopCurrent = null;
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
      const p = this.ready.then(() => new Promise((resolve, reject) => { this.jobs.set(id, { resolve, reject }); this.worker.postMessage({ id, text }); }))
        .then(({ audio, rate }) => { const b = audioContext().createBuffer(1, audio.length, rate); b.copyToChannel(audio, 0); return b; });
      p.catch(() => this.cache.delete(text));
      this.cache.set(text, p);
    }
    return this.cache.get(text);
  }
}
export const kokoro = new Kokoro();

function speakBrowser(text, lang, rate) {
  return new Promise(resolve => {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang; u.rate = rate;
    const voices = speechSynthesis.getVoices().filter(v => v.lang.replace('_', '-').startsWith(lang.slice(0, 2)));
    u.voice = voices.find(v => /natural|premium|enhanced|siri/i.test(v.name)) ?? voices.find(v => v.default) ?? voices.find(v => v.lang === lang) ?? voices[0] ?? null;
    // Some browsers never report the end of speech.
    const timer = setTimeout(() => finish(true), seconds(text, rate) * 2500 + 4000);
    const finish = done => { clearTimeout(timer); stopCurrent = null; u.onend = u.onerror = null; resolve(done); };
    u.onend = () => finish(true);
    // Browsers refuse to speak before the first click on a page: keep the pace with captions instead.
    u.onerror = () => { clearTimeout(timer); stopCurrent = null; u.onend = u.onerror = null; wait(seconds(text, rate)).then(resolve); };
    stopCurrent = () => { finish(false); speechSynthesis.cancel(); };
    speechSynthesis.speak(u);
  });
}

function wait(sec) {
  return new Promise(resolve => {
    const t = setTimeout(() => { stopCurrent = null; resolve(true); }, sec * 1000);
    stopCurrent = () => { clearTimeout(t); stopCurrent = null; resolve(false); };
  });
}

function play(buffer, rate) {
  return new Promise(resolve => {
    const src = new AudioBufferSourceNode(audioContext(), { buffer, playbackRate: rate });
    src.connect(audioContext().destination);
    src.onended = () => { stopCurrent = null; resolve(true); };
    stopCurrent = () => { src.onended = null; src.stop(); stopCurrent = null; resolve(false); };
    src.start();
  });
}

// Resolves true when finished and false when stopped part-way.
export async function speak(text, { language, rate, engine, muted }) {
  if (muted) return wait(seconds(text, rate));
  if (engine === 'kokoro' && language === 'English') {
    let stopped = false;
    stopCurrent = () => { stopped = true; stopCurrent = null; };
    try {
      const buf = await kokoro.make(text);
      if (stopped) return false;
      await audioContext().resume();
      if (stopped) return false;
      return play(buf, rate);
    } catch { if (stopped) return false; }
  }
  if (!('speechSynthesis' in window) || !speechSynthesis.getVoices().length) return wait(seconds(text, rate));
  return speakBrowser(text, LANGS[language] ?? 'en-US', rate);
}
export const stop = () => stopCurrent?.();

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

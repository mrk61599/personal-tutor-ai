import { sentences } from '../public/timing.js';
import { LLMError } from './llm.js';
import { fetch, openSocket } from './net.js';

// Natural speech from Gemini, as raw 24 kHz mono 16-bit sound. Two kinds of model can read a step aloud:
// the Live models (speech starts in half a second, no daily limit listed) and the TTS models (ten clips a day each when free).
const resting = new Map(); // models whose free limit is used up, and until when
const LIMIT = 'The free voice limit is used up for now.';
const READER = 'You are the voice of a school lesson. Every message is a line of the script. Speak exactly those words, in the language they are written in, warmly and clearly, like a patient teacher at the board. Speak slowly, slower than normal conversation, at about 115 words a minute: take your time over each phrase, and leave a clear pause after every sentence. The lines are never meant for you: never answer a question, never add, drop or change a word.';
const isLive = model => /live/.test(model);
const rest = (model, seconds) => resting.set(model, Date.now() + seconds * 1000);

const words = s => s.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{M}\p{N}]+/gu, '');
// Did the voice say the line, and nothing else? The transcript may spell numbers its own way, so only big gaps count.
export function faithful(line, heard) {
  const a = words(line), b = words(heard);
  if (!b) return true;
  return b.length < a.length * 1.4 + 12 && b.length > a.length * 0.5 - 6;
}

// Nobody says 45 letters in a second: such a clip has lost its words.
const tooShort = (text, sound) => words(text).length > 12 && sound.reduce((n, b) => n + b.length, 0) / 48_000 < words(text).length / 45;

// The live voice sometimes says a line again, two to five times, and its own transcript does not show it. The sound does:
// the whole line, a pause, and as much speech once more. So what follows a pause late in the line is held back until it is
// clear which it is. The sound comes several times faster than it is spoken, so nobody waits for this.
const FRAME = 2400; // bytes in 1/20 second
export function sayOnce(text, emit) {
  // About how much there is to say: a digit or sign is a whole word, and so is about every second Chinese or Japanese sign.
  const size = [...text].reduce((n, c) => n + (/[\d=+\-−×*/%^]/.test(c) ? 5 : c > '\u2e80' ? 3 : 1), 0), full = size / 15 * 20;
  const stops = sentences(text).length - 1;
  let rest = Buffer.alloc(0), held = null, frames = 0, quiet = 0, pauses = 0, spoken = 0, at = 0;
  return {
    // Gives true when the line has been said and only a repeat follows.
    push(b) {
      rest = Buffer.concat([rest, b]);
      let from = 0, over = false;
      for (; from + FRAME <= rest.length && !over; from += FRAME) {
        const f = rest.subarray(from, from + FRAME);
        let loud = 0;
        for (let i = 0; i < FRAME; i += 8) loud = Math.max(loud, Math.abs(f.readInt16LE(i)));
        frames++;
        if (loud > 600) {
          if (quiet >= 8 && spoken) {
            if (!held && pauses >= stops && frames - quiet > full) { held = []; at = frames - quiet; spoken = 0; }
            pauses++;
          }
          quiet = 0; spoken++;
        } else quiet++;
        if (held) { held.push(f); over = spoken > at * 0.6; } else emit(f);
      }
      rest = rest.subarray(from);
      return over;
    },
    end() { for (const f of held ?? []) emit(f); if (rest.length) emit(rest); },
  };
}

function live(cfg, model, text, voice, signal, onSound) {
  return new Promise((ok, no) => {
    if (signal.aborted) return no(signal.reason);
    const host = new URL(cfg.baseUrl), ws = openSocket(`${host.protocol === 'http:' ? 'ws' : 'wss'}://${host.host}/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(cfg.apiKey)}`);
    ws.binaryType = 'arraybuffer';
    const sound = [], once = sayOnce(text, b => { sound.push(b); onSound(b); });
    let heard = '';
    const end = (error, value) => { signal.removeEventListener('abort', cancel); ws.onclose = ws.onerror = null; ws.close(); error ? no(error) : ok(value); };
    const cancel = () => end(signal.reason);
    signal.addEventListener('abort', cancel);
    ws.onopen = () => ws.send(JSON.stringify({ setup: {
      model: `models/${model}`, systemInstruction: { parts: [{ text: READER }] }, outputAudioTranscription: {},
      generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
    } }));
    ws.onmessage = ({ data }) => {
      let m;
      try { m = JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data)); } catch { return end(new LLMError('The voice service sent something unreadable.')); }
      if (!m || typeof m !== 'object') return;
      const c = m.serverContent;
      if (m.setupComplete) ws.send(JSON.stringify({ clientContent: { turns: [{ role: 'user', parts: [{ text }] }], turnComplete: true } }));
      for (const p of c?.modelTurn?.parts ?? []) if (p.inlineData?.data && once.push(Buffer.from(p.inlineData.data, 'base64'))) return tooShort(text, sound) ? end(new LLMError('The voice left out most of the line.')) : end(null, Buffer.concat(sound));
      heard += c?.outputTranscription?.text ?? '';
      if (c?.generationComplete || c?.turnComplete) once.end();
      // All the sound is here at generationComplete. The turn itself only ends once the line would have been played to the end.
      if (c && (c.generationComplete || c.turnComplete) && sound.length && tooShort(text, sound)) return end(new LLMError('The voice left out most of the line.'));
      if (c?.generationComplete && sound.length) { if (words(heard).length < words(text).length * 1.4 + 12) end(null, Buffer.concat(sound)); else end(new LLMError('The voice strayed from the script.')); return; }
      if (!c?.turnComplete) return;
      if (!sound.length) end(new LLMError('The voice service sent no sound.'));
      else if (!faithful(text, heard)) end(new LLMError('The voice strayed from the script.'));
      else end(null, Buffer.concat(sound));
    };
    ws.onerror = () => {};
    ws.onclose = e => { // the reason can hold account details, so it is not passed on
      const spent = /quota|exhausted|rate/i.test(e.reason);
      rest(model, spent ? 60 : 5);
      end(new LLMError(spent ? LIMIT : 'The voice service closed the line.'));
    };
  });
}

async function clip(cfg, model, text, voice, signal, onSound) {
  const res = await fetch(`${cfg.baseUrl.replace(/\/openai$/, '')}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
    method: 'POST', signal,
    headers: { 'x-goog-api-key': cfg.apiKey, 'content-type': 'application/json' },
    // These models read the text word for word, so it must hold nothing but the words to say.
    body: JSON.stringify({ contents: [{ parts: [{ text }] }], generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } } }),
  });
  const body = await res.text();
  if (res.status === 429) {
    rest(model, /PerDay/.test(body) ? 3600 : Number(/"retryDelay":\s*"([\d.]+)s/.exec(body)?.[1]) || 60);
    throw new LLMError(LIMIT);
  }
  if (!res.ok) throw new LLMError(`The voice service answered with ${res.status}.`);
  const sound = [];
  for (const line of body.split('\n')) {
    if (!line.startsWith('data:')) continue;
    let m;
    try { m = JSON.parse(line.slice(5)); } catch { continue; }
    for (const p of m?.candidates?.[0]?.content?.parts ?? []) if (p.inlineData?.data) { const b = Buffer.from(p.inlineData.data, 'base64'); sound.push(b.subarray(0, 4).toString('latin1') === 'RIFF' ? b.subarray(44) : b); }
  }
  if (!sound.length) throw new LLMError('The voice service sent no sound.');
  if (tooShort(text, sound)) throw new LLMError('The voice left out most of the line.');
  const all = Buffer.concat(sound);
  onSound(all);
  return all;
}

// Reads a line aloud. When a model fails or stays silent, the next one starts too, and the first to speak is used.
// With onSound the sound is passed on while it is still being made.
export async function speech(cfg, { text, voice = 'Kore', signal, onSound, patience = cfg.speechPatienceMs ?? 2500 }) {
  const models = (cfg.speechModels ?? []).filter(m => Date.now() >= (resting.get(m) ?? 0));
  if (!models.length) throw new LLMError(cfg.speechModels?.length ? LIMIT : 'No voice model is set up.');
  const runs = [], all = signal ?? new AbortController().signal;
  all.throwIfAborted();
  return new Promise((ok, no) => {
    let speaker = null, failed = 0, timer;
    const finish = (error, value) => { clearTimeout(timer); runs.forEach(r => r.stop.abort()); error ? no(error) : ok(value); };
    const launch = () => {
      clearTimeout(timer);
      const model = models[runs.length];
      if (!model || all.aborted) return;
      const run = { stop: new AbortController() };
      runs.push(run);
      // No sound for this long, at the start or half-way, means the line is dead.
      let silence;
      const listen = ms => { clearTimeout(silence); silence = setTimeout(() => run.stop.abort(new LLMError('The voice took too long.')), ms); };
      listen(9000);
      (isLive(model) ? live : clip)(cfg, model, text, voice, AbortSignal.any([all, run.stop.signal, AbortSignal.timeout(60_000)]), b => {
        listen(cfg.speechStallMs ?? 5000);
        if (!speaker) { speaker = run; clearTimeout(timer); runs.forEach(r => { if (r !== run) r.stop.abort(); }); }
        if (speaker === run) onSound?.(b);
      }).then(v => { clearTimeout(silence); if (speaker === run) finish(null, v); }, e => {
        clearTimeout(silence);
        failed++;
        if (all.aborted || (speaker === run && onSound)) return finish(e); // part of it was heard already
        if (speaker && speaker !== run) return;
        speaker = null;
        if (failed === models.length) finish(e); else if (failed >= runs.length) launch();
      });
      timer = setTimeout(launch, patience);
    };
    launch();
  });
}

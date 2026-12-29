// One streaming chat function over two wire formats: Ollama and OpenAI-compatible.
import { fetch } from './net.js';

export function config(env = process.env) {
  const provider = env.LLM_PROVIDER === 'openai' ? 'openai' : 'ollama';
  const fallback = provider === 'ollama' ? 'http://127.0.0.1:11434' : 'https://api.openai.com/v1';
  const baseUrl = (env.LLM_BASE_URL || fallback).replace(/\/+$/, '');
  const fast = provider === 'openai' && new URL(baseUrl).hostname === 'generativelanguage.googleapis.com';
  return {
    provider,
    model: env.LLM_MODEL || (fast ? 'gemini-3-flash-preview' : 'gemma4:e2b'),
    baseUrl,
    apiKey: env.LLM_API_KEY || '',
    numCtx: Number(env.OLLAMA_NUM_CTX) || 8192,
    sourceChars: Number(env.SOURCE_CHARS) || 9000,
    // Tried in turn when the main model is busy or slow to start.
    fallbacks: (env.LLM_FALLBACKS ?? (fast ? 'gemini-3.5-flash,gemini-3.8-flash,gemini-3.5-flash-lite,gemini-3.1-flash-lite' : '')).split(',').map(s => s.trim()).filter(Boolean),
    // Used only when every hosted model fails, for example when the day's free limit is gone.
    local: env.LOCAL_MODEL ?? (fast ? 'gemma4:e2b' : ''),
    localUrl: (env.LOCAL_URL || 'http://127.0.0.1:11434').replace(/\/+$/, ''),
    // Who draws: a quick model first, then a better, slower one whose picture replaces it when it is ready in time.
    artModels: (env.ART_MODELS ?? (fast ? 'gemini-3.5-flash-lite,gemini-3.8-flash,gemini-3.5-flash' : '')).split(',').map(s => s.trim()).filter(Boolean),
    effort: env.LLM_EFFORT ?? (fast ? 'low' : ''),
    speechModels: (env.TTS_MODELS ?? (fast ? 'gemini-3.8-live,gemini-4-live,gemini-3.8-flash-tts,gemini-3.8-flash-lite-tts,gemini-3.1-flash-tts-preview,gemini-2.5-flash-preview-tts' : '')).split(',').map(s => s.trim()).filter(Boolean),
  };
}

export class LLMError extends Error {}

const resting = new Map(); // hosted models that are used up or overloaded, and until when
const restKey = cfg => `${cfg.baseUrl} ${cfg.model}`;

// Passes a stream on, and gives up when nothing has come for too long.
async function* lively(body, ms) {
  const it = body[Symbol.asyncIterator]();
  try {
    for (;;) {
      let timer;
      const late = new Promise((_, no) => { if (ms) timer = setTimeout(() => no(new LLMError('The model stopped answering part-way.')), ms); });
      const { value, done } = await Promise.race([it.next(), ...(ms ? [late] : [])]).finally(() => clearTimeout(timer));
      if (done) return;
      yield value;
    }
  } finally { it.return?.()?.catch?.(() => {}); }
}

// A connection that drops half-way is reported in plain words.
async function* whole(body, signal) {
  try { yield* body; } catch (e) { if (e instanceof LLMError || signal?.aborted) throw e; throw new LLMError('The connection to the model broke off.'); }
}

async function* lines(body) {
  const decoder = new TextDecoder();
  let buf = '';
  for await (const chunk of body) {
    buf += decoder.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) { yield buf.slice(0, i).trim(); buf = buf.slice(i + 1); }
  }
  if (buf.trim()) yield buf.trim();
}

// images: base64 JPEG strings, attached to the first user message.
async function* once(cfg, messages, { images = [], signal, schema } = {}) {
  const ollama = cfg.provider === 'ollama';
  const firstUser = messages.findIndex(m => m.role === 'user');
  const msgs = messages.map((m, i) => {
    if (i !== firstUser || !images.length) return m;
    return ollama ? { ...m, images } : {
      ...m,
      content: [{ type: 'text', text: m.content },
        ...images.map(b => ({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${b}` } }))],
    };
  });
  const body = ollama
    ? { model: cfg.model, messages: msgs, stream: true, think: false, keep_alive: '15m', ...(schema && { format: schema }), options: { num_ctx: cfg.numCtx, temperature: 0.4 } }
    : { model: cfg.model, messages: msgs, stream: true, ...(cfg.effort && { reasoning_effort: cfg.effort }) };

  // Nothing at all for this long means the service is dead. A model on this computer may need minutes to load.
  const late = new AbortController(), timer = setTimeout(() => late.abort(), ollama ? 600_000 : cfg.waitMs ?? cfg.stallMs ?? 45_000);
  let res;
  try {
    res = await fetch(cfg.baseUrl + (ollama ? '/api/chat' : '/chat/completions'), {
      method: 'POST', signal: signal ? AbortSignal.any([signal, late.signal]) : late.signal,
      headers: { 'content-type': 'application/json', ...(cfg.apiKey && { authorization: `Bearer ${cfg.apiKey}` }) },
      body: JSON.stringify(body),
    });
  } catch (e) {
    clearTimeout(timer);
    if (signal?.aborted) throw e;
    if (late.signal.aborted) throw new LLMError('The model did not answer in time.');
    throw new LLMError(ollama ? 'Ollama is not running. Start it, then try again.' : `Could not reach ${cfg.baseUrl}.`);
  }
  if (!res.ok) {
    let detail = (await res.text().catch(() => '')).slice(0, 4000);
    clearTimeout(timer);
    if (cfg.apiKey) detail = detail.replaceAll(cfg.apiKey, '[key]'); // some services repeat it
    if (ollama && res.status === 404) throw new LLMError(`Model "${cfg.model}" is not installed. Run: ollama pull ${cfg.model}`);
    if (res.status === 429 || res.status === 503) resting.set(restKey(cfg), Date.now() + (res.status === 503 ? 45_000 : /PerDay/.test(detail) ? 1_800_000 : 60_000));
    if (res.status === 503) throw new LLMError('The AI service is very busy. Try again in a minute.');
    if (res.status === 429) throw new LLMError('The free limit for this model is used up for now. Wait a minute, or pick another model in .env.');
    if (res.status === 401 || res.status === 403) throw new LLMError('The AI service refused the key. Check LLM_API_KEY in .env.');
    throw new LLMError(`The model returned an error (${res.status}): ${detail.slice(0, 300)}`);
  }
  clearTimeout(timer);
  for await (const line of lines(whole(lively(res.body, ollama ? 0 : cfg.stallMs ?? 25_000), signal))) {
    const data = ollama ? line : line.replace(/^data:\s*/, '');
    if (!data || data === '[DONE]' || (!ollama && !line.startsWith('data:'))) continue;
    let msg;
    try { msg = JSON.parse(data); } catch { continue; }
    if (msg.error) { const why = String(msg.error.message ?? msg.error); throw new LLMError(cfg.apiKey ? why.replaceAll(cfg.apiKey, '[key]') : why); }
    const text = ollama ? msg.message?.content : msg.choices?.[0]?.delta?.content;
    if (text) yield text;
  }
}

// Starts the main model, and brings in the next one if it fails or stays silent. The first to answer wins.
export async function* chat(cfg, messages, opts = {}) {
  const models = [cfg.model, ...(cfg.fallbacks ?? [])].filter((m, i, a) => a.indexOf(m) === i).map(model => ({ model }));
  const awake = models.filter(m => Date.now() >= (resting.get(restKey({ ...cfg, ...m })) ?? 0));
  if (awake.length) models.splice(0, models.length, ...awake); // when all are resting, all are tried anyway
  if (cfg.local) models.push({ model: cfg.local, provider: 'ollama', baseUrl: cfg.localUrl, effort: '', isLocal: true });
  if (models.length === 1) { yield* once(cfg, messages, opts); return; }
  const runs = [];
  let next = 0, failed = 0, timer, settle, problem;
  const winner = new Promise((ok, no) => { settle = { ok, no }; });
  const launch = () => {
    clearTimeout(timer);
    if (next >= models.length || opts.signal?.aborted) return;
    const stop = new AbortController(), run = { stop, it: null };
    runs.push(run);
    const m = models[next++];
    run.local = m.isLocal === true;
    run.it = once({ ...cfg, ...m }, run.local && opts.localMessages ? opts.localMessages() : messages, { ...opts, signal: opts.signal ? AbortSignal.any([opts.signal, stop.signal]) : stop.signal });
    run.it.next().then(first => (first.done ? Promise.reject(new LLMError('The model gave an empty answer.')) : settle.ok({ run, first })))
      .catch(e => { problem ??= e; if (++failed === models.length || opts.signal?.aborted) settle.no(problem); else if (failed >= next) launch(); });
    if (models[next] && !models[next].isLocal) timer = setTimeout(launch, opts.hedgeMs ?? cfg.hedgeMs ?? 1500);
  };
  launch();
  let won;
  try { won = await winner; } finally { clearTimeout(timer); runs.forEach(r => { if (r !== won?.run) r.stop.abort(); }); }
  if (won.run.local) opts.onLocal?.();
  yield won.first.value;
  yield* won.run.it;
}

export async function complete(cfg, messages, opts) {
  let out = '';
  for await (const t of chat(cfg, messages, opts)) out += t;
  return out;
}

export async function status(cfg) {
  if (cfg.provider !== 'ollama') return { ok: true, model: cfg.model, provider: cfg.provider, speech: cfg.speechModels.length > 0, quick: true };
  try {
    const res = await fetch(cfg.baseUrl + '/api/tags', { signal: AbortSignal.timeout(3000) });
    const names = (await res.json()).models.map(m => m.name);
    const ok = names.includes(cfg.model) || names.includes(cfg.model + ':latest');
    return { ok, model: cfg.model, provider: 'ollama', problem: ok ? undefined : `Run: ollama pull ${cfg.model}` };
  } catch {
    return { ok: false, model: cfg.model, provider: 'ollama', problem: 'Ollama is not running.' };
  }
}

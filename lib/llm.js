// One streaming chat function over two wire formats: Ollama and OpenAI-compatible.

export function config(env = process.env) {
  const provider = env.LLM_PROVIDER === 'openai' ? 'openai' : 'ollama';
  const fallback = provider === 'ollama' ? 'http://127.0.0.1:11434' : 'https://api.openai.com/v1';
  return {
    provider,
    model: env.LLM_MODEL || 'gemma4:e2b',
    baseUrl: (env.LLM_BASE_URL || fallback).replace(/\/+$/, ''),
    apiKey: env.LLM_API_KEY || '',
    numCtx: Number(env.OLLAMA_NUM_CTX) || 8192,
    sourceChars: Number(env.SOURCE_CHARS) || 9000,
  };
}

export class LLMError extends Error {}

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
export async function* chat(cfg, messages, { images = [], signal, schema } = {}) {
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
    : { model: cfg.model, messages: msgs, stream: true };

  let res;
  try {
    res = await fetch(cfg.baseUrl + (ollama ? '/api/chat' : '/chat/completions'), {
      method: 'POST', signal,
      headers: { 'content-type': 'application/json', ...(cfg.apiKey && { authorization: `Bearer ${cfg.apiKey}` }) },
      body: JSON.stringify(body),
    });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new LLMError(ollama ? 'Ollama is not running. Start it, then try again.' : `Could not reach ${cfg.baseUrl}.`);
  }
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    if (ollama && res.status === 404) throw new LLMError(`Model "${cfg.model}" is not installed. Run: ollama pull ${cfg.model}`);
    throw new LLMError(`The model returned an error (${res.status}): ${detail}`);
  }
  for await (const line of lines(res.body)) {
    const data = ollama ? line : line.replace(/^data:\s*/, '');
    if (!data || data === '[DONE]' || (!ollama && !line.startsWith('data:'))) continue;
    let msg;
    try { msg = JSON.parse(data); } catch { continue; }
    if (msg.error) throw new LLMError(String(msg.error.message ?? msg.error));
    const text = ollama ? msg.message?.content : msg.choices?.[0]?.delta?.content;
    if (text) yield text;
  }
}

export async function complete(cfg, messages, opts) {
  let out = '';
  for await (const t of chat(cfg, messages, opts)) out += t;
  return out;
}

export async function status(cfg) {
  if (cfg.provider !== 'ollama') return { ok: true, model: cfg.model, provider: cfg.provider };
  try {
    const res = await fetch(cfg.baseUrl + '/api/tags', { signal: AbortSignal.timeout(3000) });
    const names = (await res.json()).models.map(m => m.name);
    const ok = names.includes(cfg.model) || names.includes(cfg.model + ':latest');
    return { ok, model: cfg.model, provider: 'ollama', problem: ok ? undefined : `Run: ollama pull ${cfg.model}` };
  } catch {
    return { ok: false, model: cfg.model, provider: 'ollama', problem: 'Ollama is not running.' };
  }
}

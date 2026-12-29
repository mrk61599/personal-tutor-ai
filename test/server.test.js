import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createServer } from '../server.js';

let llm, ollama, app, broken, base, brokenBase, reply = '', seen;
const listen = s => new Promise(ok => s.listen(0, '127.0.0.1', () => ok(`http://127.0.0.1:${s.address().port}`)));
const post = (path, body, { from = base, headers } = {}) => fetch(from + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

before(async () => {
  // A stand-in model that speaks both wire formats.
  llm = http.createServer(async (req, res) => {
    let b = ''; for await (const c of req) b += c;
    seen = { url: req.url, auth: req.headers.authorization, body: JSON.parse(b) };
    for (const part of reply.match(/[\s\S]{1,7}/g) ?? []) {
      res.write(req.url === '/api/chat' ? JSON.stringify({ message: { content: part } }) + '\n' : `data: ${JSON.stringify({ choices: [{ delta: { content: part } }] })}\n\n`);
    }
    res.end(req.url === '/api/chat' ? '{"done":true}\n' : 'data: [DONE]\n\n');
  });
  const url = await listen(llm);
  const cfg = { model: 'm', apiKey: 'k', numCtx: 1, sourceChars: 1000 };
  app = createServer({ ...cfg, provider: 'openai', baseUrl: url });
  ollama = createServer({ ...cfg, provider: 'ollama', baseUrl: url });
  broken = createServer({ ...cfg, provider: 'ollama', baseUrl: 'http://127.0.0.1:1' });
  base = await listen(app); brokenBase = await listen(broken);
});
after(() => [llm, app, ollama, broken].forEach(s => { s.close(); s.closeAllConnections(); }));

test('a turn streams clean steps', async () => {
  reply = '{"say":"Hello","board":{"type":"text","text":"hi"}}\njunk\n{"say":"Why?","ask":true}';
  const res = await post('/api/turn', { topic: 't', mode: 'homework', images: ['QUJD'], history: [{ role: 'student', text: 'wait', interrupted: true }] });
  const steps = (await res.text()).trim().split('\n').map(l => JSON.parse(l));
  assert.deepEqual(steps, [{ say: 'Hello', board: { type: 'text', text: 'hi' } }, { say: 'Why?', ask: true }]);
  assert.equal(seen.auth, 'Bearer k');
  assert.equal(seen.body.messages[1].content[1].image_url.url, 'data:image/jpeg;base64,QUJD');
  assert.match(seen.body.messages.at(-1).content, /cutting in/);
});

test('ollama format works too', async () => {
  reply = 'some notes';
  const res = await post('/api/notes', { topic: 't', images: ['QUJD'] }, { from: await listen(ollama) });
  assert.equal((await res.json()).notes, 'some notes');
  assert.deepEqual(seen.body.messages[1].images, ['QUJD']);
});

test('useless and missing models give clear errors', async () => {
  reply = 'no json at all';
  const res = await post('/api/turn', { topic: 't' });
  assert.equal(res.status, 502);
  assert.match((await res.json()).error, /lesson format/);
  const down = await post('/api/turn', { topic: 't' }, { from: brokenBase });
  assert.match((await down.json()).error, /Ollama is not running/);
  assert.equal((await post('/api/turn', {})).status, 400);
});

test('other websites, private links and path tricks are refused', async () => {
  assert.equal((await post('/api/turn', { topic: 't' }, { headers: { origin: 'https://evil.example' } })).status, 403);
  const port = new URL(base).port;
  const rebound = await new Promise(ok => http.get({ port, host: '127.0.0.1', path: '/', headers: { host: 'evil.example' } }, r => { r.resume(); ok(r.statusCode); }));
  assert.equal(rebound, 403);
  for (const url of ['http://127.0.0.1:' + port, 'http://localhost/', 'file:///etc/passwd', 'http://[::1]/']) assert.equal((await post('/api/fetch', { url })).status, 400, url);
  for (const path of ['/..%2fpackage.json', '/vendor/katex/..%2f..%2f..%2f..%2fpackage.json', '/vendor/constructor/x', '/%2e%2e/.env']) assert.equal((await fetch(base + path)).status, 404, path);
  assert.equal((await fetch(base + '/')).status, 200);
});

test('busy and used-up models are replaced, ending with the one on this computer', async () => {
  const { chat } = await import('../lib/llm.js');
  const http = await import('node:http');
  const seen = [];
  const fake = http.createServer(async (q, r) => {
    let b = ''; for await (const c of q) b += c;
    const { model } = JSON.parse(b); seen.push(model);
    if (q.url.startsWith('/api/chat')) return r.end('{"message":{"content":"local"},"done":true}\n');
    if (model === 'good') return r.end('data: {"choices":[{"delta":{"content":"good"}}]}\n\ndata: [DONE]\n\n');
    r.writeHead(model === 'spent' ? 429 : 503); r.end('{}');
  }).listen(0, '127.0.0.1');
  await new Promise(ok => fake.once('listening', ok));
  const url = `http://127.0.0.1:${fake.address().port}`;
  const ask = async o => { let s = ''; for await (const x of chat({ provider: 'openai', baseUrl: url, localUrl: url, apiKey: 'k', ...o }, [{ role: 'user', content: 'x' }])) s += x; return s; };
  try {
    assert.equal(await ask({ model: 'busy', fallbacks: ['good'], local: 'mine' }), 'good');
    assert.ok(!seen.includes('mine'));
    assert.equal(await ask({ model: 'busy', fallbacks: ['spent'], local: 'mine' }), 'local');
    await assert.rejects(ask({ model: 'spent', fallbacks: ['busy'], local: '' }), /free limit/);
  } finally { fake.close(); }
});

test('a stalled or used-up voice model is replaced by the next one', async () => {
  const { faithful, speech } = await import('../lib/speech.js');
  const http = await import('node:http');
  const fake = http.createServer((q, r) => {
    if (q.url.includes('stall')) return; // never answers
    if (q.url.includes('spent')) { r.writeHead(429); return r.end('{"error":{"details":[{"retryDelay":"30s"}]}}'); }
    r.end(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/l16; rate=24000', data: Buffer.alloc(480).toString('base64') } }] } }] })}\n\n`);
  }).listen(0, '127.0.0.1');
  await new Promise(ok => fake.once('listening', ok));
  const cfg = { baseUrl: `http://127.0.0.1:${fake.address().port}/openai`, apiKey: 'k', speechPatienceMs: 50 };
  try {
    assert.equal((await speech({ ...cfg, speechModels: ['stall', 'spent', 'fine'] }, { text: 'hi' })).length, 480);
    await assert.rejects(speech({ ...cfg, speechModels: ['spent'] }, { text: 'hi' }), /free voice limit/);
    assert.equal((await speech({ ...cfg, speechModels: ['some-live', 'fine'] }, { text: 'hi' })).length, 480); // the live line is refused
  } finally { fake.closeAllConnections(); fake.close(); }
  assert.ok(faithful('Why does ice float?', ' Why does ice float?'));
  assert.ok(!faithful('Why does ice float?', 'Ice floats because it is less dense than the liquid water around it, which is unusual.'));
});

test('a ready picture of something else is left out', async () => {
  const { fits } = await import('../server.js');
  const circuit = () => ({ say: 'The valve opens.', board: { type: 'drawing', ready: 'circuit', parts: [{ name: 'switch' }] } });
  assert.equal(fits(circuit(), { topic: 'How does a steam engine work?', mode: 'topic' }).board, undefined);
  assert.ok(fits(circuit(), { topic: 'Electric circuits', mode: 'topic' }).board);
  assert.equal(fits({ say: 'x', board: { type: 'sketch', shapes: [{ kind: 'rect', text: 'Emperor' }] } }, { topic: 'x', mode: 'topic' }).board.type, 'icons');
});

test('a picture with people or foreign labels is refused even if picked', async () => {
  const { allowedPick } = await import('../server.js');
  assert.equal(allowedPick({ people: [2], foreign: [], pick: 1 }, 3), 1);
  assert.equal(allowedPick({ people: [2], foreign: [], pick: 2 }, 3), 0);
  assert.equal(allowedPick({ people: [], foreign: ['3'], pick: 3 }, 3), 0);
  assert.equal(allowedPick({ pick: 9 }, 3), 0);
  assert.equal(allowedPick(null, 3), 0);
});

test('a photo of something in the collection becomes its drawing, with the parts at their words', async () => {
  const { dress } = await import('../server.js');
  const s = dress({ say: 'Look {1} here. The fire boils water in the boiler, and the piston moves.', board: { type: 'photo', search: 'steam engine diagram', caption: 'steam pushes' } });
  assert.equal(s.board.key, 'steam-engine');
  assert.deepEqual(s.board.parts.filter(p => p.name).map(p => p.name), ['water', 'boiler', 'piston']);
  assert.equal(s.say, 'Look here. The fire boils {1} water in the {2} boiler, and the {3} piston moves.');
  assert.equal(s.board.note, 'steam pushes');
  const other = { say: 'x', board: { type: 'photo', search: 'Eiffel Tower' } };
  assert.equal(dress(other), other);
});

test('a ready drawing of something else is not shown', async () => {
  const { dress, fits } = await import('../server.js'), { cleanStep } = await import('../public/parse.js');
  const show = (topic, say, ready, parts) => fits(cleanStep(dress({ say, board: { type: 'drawing', ready, parts } })), { topic, mode: 'topic' }).board?.key;
  assert.equal(show('How does a grandfather clock work?', 'Think of a weight sliding down a track.', 'bicycle', ['pedals']), undefined);
  assert.equal(show('How do gears work?', 'On a bicycle, the chain joins two gears.', 'bicycle', ['chain']), 'bicycle');
  assert.equal(show('Explain breathing', 'Air goes down into tiny sacs.', 'lungs', ['alveoli']), 'lungs');
});

test('steps are fitted to the lesson: language, photos and homework', async () => {
  const { prepare } = await import('../server.js');
  const l = { topic: 'Buoyancy', mode: 'topic', language: 'English' };
  assert.equal(prepare({ say: 'Look.', board: { type: 'photo', search: 'fish', kind: 'photo' } }, l).board.type, 'photo');
  assert.equal(prepare({ say: 'Here is a fish.', board: { type: 'photo', search: 'fish', kind: 'photo' } }, l).board.key, 'fish');
  const es = prepare({ say: 'Mira esto.', board: { type: 'drawing', ready: 'fish', parts: [{ name: 'gills', label: 'branquias' }] } }, { ...l, topic: 'La flotación', language: 'Spanish' });
  assert.equal(es.board.parts.find(p => p.name).name, 'branquias');
  const calc = { say: 'Now you.', board: { type: 'calc', expr: '12/3' } };
  assert.equal(prepare(calc, { ...l, mode: 'homework' }).board.hide, true);
  assert.equal(prepare(calc, l).board.hide, undefined);
});

test('odd requests get a clear answer, not a crash', async () => {
  const raw = (path, body) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
  assert.equal((await raw('/api/turn', 'null')).status, 400);
  assert.equal((await raw('/api/turn', '{"topic":{"toString":1}}')).status, 400);
  assert.equal((await raw('/api/fetch', '{"url":{"toString":1}}')).status, 400);
  const port = new URL(base).port, get = path => new Promise(ok => http.get({ port, host: '127.0.0.1', path }, r => { r.resume(); ok(r.statusCode); }));
  assert.equal(await get('/%'), 400);
  assert.equal(await get('//'), 400);
});

test('a silent, chatty or cut-off model ends in a plain message without the key', async () => {
  const { complete } = await import('../lib/llm.js');
  const s = http.createServer((q, r) => {
    if (q.url.startsWith('/silent')) return;
    if (q.url.startsWith('/leak')) { r.writeHead(400); return r.end('bad key SECRET123 given'); }
    r.writeHead(200); r.write('data: {"choices":[{"delta":{"content":"half"}}]}\n\n'); setTimeout(() => r.destroy(), 30);
  });
  const at = await listen(s), ask = (path, more) => complete({ provider: 'openai', baseUrl: `${at}/${path}`, model: path, apiKey: 'SECRET123', ...more }, [{ role: 'user', content: 'x' }]);
  try {
    await assert.rejects(ask('silent', { stallMs: 80 }), /did not answer in time/);
    await assert.rejects(ask('leak'), e => /400/.test(e.message) && !/SECRET/.test(e.message));
    await assert.rejects(ask('cut'), /broke off/);
  } finally { s.closeAllConnections(); s.close(); }
});

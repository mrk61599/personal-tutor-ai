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
  const res = await post('/api/turn', { topic: 't', images: ['QUJD'], history: [{ role: 'student', text: 'wait', interrupted: true }] });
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

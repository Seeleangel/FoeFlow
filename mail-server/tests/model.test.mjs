import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createMailServer } from '../server.mjs';

test('model proxy requires session and fixed upstream, then enforces account rate limits', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'foeflow-model-test-'));
  const calls = [];
  const server = createMailServer({
    dbPath: join(folder, 'mail.sqlite'), key: randomBytes(32), origin: 'https://foeflow.test', modelApiKey: 'server-only-key',
    modelFetch: async (url, options) => { calls.push({ url, options }); return new Response('{"choices":[]}', { status: 200 }); },
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); rmSync(folder, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const register = await fetch(base + '/foeflow/mail/register', { method: 'POST', headers: { Origin: 'https://foeflow.test', 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'model-user', password: 'fixture-password-only' }) });
  const cookie = register.headers.getSetCookie()[0].split(';')[0];
  const post = (path, body = {}) => fetch(base + path, { method: 'POST', headers: { Origin: 'https://foeflow.test', 'Content-Type': 'application/json', Cookie: cookie, 'X-FoeFlow-Client': 'spoofed-' + Math.random() }, body: JSON.stringify(body) });
  assert.equal((await post('/foeflow/model/chat/completions', { model: 'ecnu-max' })).status, 200);
  assert.equal(calls[0].url, 'https://chat.ecnu.edu.cn/open/api/v1/chat/completions');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer server-only-key');
  assert.equal((await post('/foeflow/model/not-an-upstream', { apiUrl: 'https://attacker.invalid' })).status, 404);
  assert.equal((await fetch(base + '/foeflow/model/chat/completions', { method: 'POST', headers: { Origin: 'https://foeflow.test', 'Content-Type': 'application/json' }, body: '{}' })).status, 401);
  for (let index = 0; index < 39; index++) await post('/foeflow/model/chat/completions');
  const limited = await post('/foeflow/model/chat/completions');
  assert.equal(limited.status, 429);
  assert.deepEqual(await limited.json(), { error: 'slow_down' });
  const registerIpA = await fetch(base + '/foeflow/mail/register', { method: 'POST', headers: { Origin: 'https://foeflow.test', 'Content-Type': 'application/json', 'X-FoeFlow-Client': '203.0.113.10' }, body: JSON.stringify({ username: 'ip-user-a1', password: 'fixture-password-only' }) });
  assert.equal(registerIpA.status, 200);
  const registerIpB = await fetch(base + '/foeflow/mail/register', { method: 'POST', headers: { Origin: 'https://foeflow.test', 'Content-Type': 'application/json', 'X-FoeFlow-Client': '203.0.113.11' }, body: JSON.stringify({ username: 'ip-user-b1', password: 'fixture-password-only' }) });
  assert.equal(registerIpB.status, 200);
});

test('model proxy streams SSE with buffering disabled and aborts upstream on client disconnect', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'foeflow-model-stream-'));
  let upstreamSignal;
  const server = createMailServer({
    dbPath: join(folder, 'mail.sqlite'), key: randomBytes(32), origin: 'https://foeflow.test', modelApiKey: 'server-only',
    modelFetch: async (_url, options) => {
      upstreamSignal = options.signal;
      return new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"hello"}}]}\n\n'));
          controller.enqueue(new TextEncoder().encode('data: [DONE]\n\n'));
          controller.close();
        },
      }), { status: 200 });
    },
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); rmSync(folder, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const register = await fetch(base + '/foeflow/mail/register', { method: 'POST', headers: { Origin: 'https://foeflow.test', 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'stream-user', password: 'fixture-password-only' }) });
  const cookie = register.headers.getSetCookie()[0].split(';')[0];
  const response = await fetch(base + '/foeflow/model/chat/completions', { method: 'POST', headers: { Origin: 'https://foeflow.test', 'Content-Type': 'application/json', Cookie: cookie }, body: '{}' });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'text/event-stream');
  assert.equal(response.headers.get('x-accel-buffering'), 'no');
  assert.match(await response.text(), /hello/);
});

test('model proxy forwards client cancellation to the upstream request', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'foeflow-model-abort-'));
  let upstreamSignal;
  const server = createMailServer({
    dbPath: join(folder, 'mail.sqlite'), key: randomBytes(32), origin: 'https://foeflow.test', modelApiKey: 'server-only',
    modelFetch: async (_url, options) => {
      upstreamSignal = options.signal;
      return new Response(new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"partial"}}]}\n\n')); } }), { status: 200 });
    },
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); rmSync(folder, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const register = await fetch(base + '/foeflow/mail/register', { method: 'POST', headers: { Origin: 'https://foeflow.test', 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'abort-user', password: 'fixture-password-only' }) });
  const cookie = register.headers.getSetCookie()[0].split(';')[0];
  const controller = new AbortController();
  const response = await fetch(base + '/foeflow/model/chat/completions', { method: 'POST', headers: { Origin: 'https://foeflow.test', 'Content-Type': 'application/json', Cookie: cookie }, body: '{}', signal: controller.signal });
  const reader = response.body.getReader();
  await reader.read();
  controller.abort();
  await reader.cancel().catch(() => {});
  for (let index = 0; index < 20 && !upstreamSignal.aborted; index++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(upstreamSignal.aborted, true);
});

test('model proxy hides upstream error bodies', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'foeflow-model-error-'));
  const server = createMailServer({ dbPath: join(folder, 'mail.sqlite'), key: randomBytes(32), origin: 'https://foeflow.test', modelApiKey: 'server-only', modelFetch: async () => new Response('SECRET-UPSTREAM-DETAIL', { status: 503 }) });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); rmSync(folder, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const register = await fetch(base + '/foeflow/mail/register', { method: 'POST', headers: { Origin: 'https://foeflow.test', 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'error-user', password: 'fixture-password-only' }) });
  const cookie = register.headers.getSetCookie()[0].split(';')[0];
  const response = await fetch(base + '/foeflow/model/chat/completions', { method: 'POST', headers: { Origin: 'https://foeflow.test', 'Content-Type': 'application/json', Cookie: cookie }, body: '{}' });
  assert.equal(response.status, 503);
  const text = await response.text();
  assert.deepEqual(JSON.parse(text), { error: 'model_upstream_error' });
  assert.doesNotMatch(text, /SECRET-UPSTREAM-DETAIL/);
});

test('model proxy prefers X-FoeFlow-Api-Key over server key and falls back to server key when omitted', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'foeflow-model-user-key-'));
  const authHeaders = [];
  const server = createMailServer({
    dbPath: join(folder, 'mail.sqlite'),
    key: randomBytes(32),
    origin: 'https://foeflow.test',
    modelApiKey: 'default-server-key',
    modelFetch: async (_url, options) => {
      authHeaders.push(options.headers.Authorization);
      return new Response('{"choices":[]}', { status: 200 });
    },
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); rmSync(folder, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const register = await fetch(base + '/foeflow/mail/register', {
    method: 'POST',
    headers: { Origin: 'https://foeflow.test', 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'custom-key-user', password: 'fixture-password-only' }),
  });
  const cookie = register.headers.getSetCookie()[0].split(';')[0];

  const withCustomKey = await fetch(base + '/foeflow/model/chat/completions', {
    method: 'POST',
    headers: {
      Origin: 'https://foeflow.test',
      'Content-Type': 'application/json',
      Cookie: cookie,
      'X-FoeFlow-Api-Key': 'user-personal-key-123',
    },
    body: JSON.stringify({ model: 'ecnu-max' }),
  });
  assert.equal(withCustomKey.status, 200);
  assert.equal(authHeaders[0], 'Bearer user-personal-key-123');

  const withoutCustomKey = await fetch(base + '/foeflow/model/chat/completions', {
    method: 'POST',
    headers: {
      Origin: 'https://foeflow.test',
      'Content-Type': 'application/json',
      Cookie: cookie,
    },
    body: JSON.stringify({ model: 'ecnu-max' }),
  });
  assert.equal(withoutCustomKey.status, 200);
  assert.equal(authHeaders[1], 'Bearer default-server-key');

  // Config endpoint must never expose the server key in plaintext
  const configRes = await fetch(base + '/foeflow/model/config', {
    method: 'GET',
    headers: { Cookie: cookie },
  });
  assert.equal(configRes.status, 200);
  const configText = await configRes.text();
  assert.deepEqual(JSON.parse(configText), { configured: true });
  assert.doesNotMatch(configText, /default-server-key/);

  // Prefix routing isolation: /foeflow/sync/auth must not collide with /foeflow/mail/auth
  const syncAuthRes = await fetch(base + '/foeflow/sync/auth', {
    method: 'GET',
    headers: { Cookie: cookie },
  });
  assert.equal(syncAuthRes.status, 404);
});

test('images/generations converts safe https URLs to b64_json, blocks SSRF targets, and handles parallel small requests', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'foeflow-model-img-'));
  const fetchedUrls = [];
  const sampleBytes = Buffer.from('fake-png-bytes-1234');
  let mode = 'convert';
  const server = createMailServer({
    dbPath: join(folder, 'mail.sqlite'),
    key: randomBytes(32),
    origin: 'https://foeflow.test',
    modelApiKey: 'server-only-key',
    modelFetch: async (url, options) => {
      fetchedUrls.push({ url: String(url), redirect: options?.redirect });
      if (String(url).endsWith('/images/generations')) {
        if (mode === 'convert') {
          return new Response(JSON.stringify({
            created: 1,
            data: [
              { url: 'https://cdn.example.com/generated.png' },
              { b64_json: 'already-present' },
            ],
          }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (mode === 'ssrf') {
          return new Response(JSON.stringify({
            created: 2,
            data: [
              { url: 'http://cdn.example.com/plain-http.png' },
              { url: 'https://localhost/secret.png' },
              { url: 'https://127.0.0.1/secret.png' },
              { url: 'https://10.0.0.5/internal.png' },
              { url: 'https://172.16.0.5/internal.png' },
              { url: 'https://192.168.1.1/router.png' },
              { url: 'https://169.254.169.254/latest/meta-data' },
              { url: 'https://0.0.0.0/zero.png' },
              { url: 'https://[::1]/loopback.png' },
              { url: 'https://[fc00::1]/ula.png' },
              { url: 'https://[fe80::1]/linklocal.png' },
              { url: 'https://[::ffff:127.0.0.1]/v4mapped.png' },
            ],
          }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return new Response(JSON.stringify({
          created: 3,
          data: [{ url: 'https://cdn.example.com/broken.png' }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (String(url) === 'https://cdn.example.com/generated.png') {
        return new Response(sampleBytes, { status: 200, headers: { 'Content-Type': 'image/png' } });
      }
      return new Response('boom', { status: 502 });
    },
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); rmSync(folder, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const register = await fetch(base + '/foeflow/mail/register', {
    method: 'POST',
    headers: { Origin: 'https://foeflow.test', 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'img-user', password: 'fixture-password-only' }),
  });
  const cookie = register.headers.getSetCookie()[0].split(';')[0];
  const postImage = (prompt = 'test') => fetch(base + '/foeflow/model/images/generations', {
    method: 'POST',
    headers: { Origin: 'https://foeflow.test', 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ prompt }),
  });

  // 1. Safe HTTPS URL converted to b64_json with redirect: 'error'
  const convertedRes = await postImage();
  assert.equal(convertedRes.status, 200);
  assert.match(convertedRes.headers.get('content-type') || '', /application\/json/);
  const convertedJson = await convertedRes.json();
  assert.equal(convertedJson.data[0].b64_json, sampleBytes.toString('base64'));
  assert.equal(convertedJson.data[1].b64_json, 'already-present');
  assert.deepEqual(
    fetchedUrls.find(entry => entry.url === 'https://cdn.example.com/generated.png'),
    { url: 'https://cdn.example.com/generated.png', redirect: 'error' },
  );

  // 2. SSRF private/loopback/link-local/metadata/non-https URLs are never fetched and fall back cleanly
  fetchedUrls.length = 0;
  mode = 'ssrf';
  const ssrfRes = await postImage();
  assert.equal(ssrfRes.status, 200);
  const ssrfJson = await ssrfRes.json();
  assert.equal(fetchedUrls.length, 1);
  assert.equal(fetchedUrls[0].url, 'https://chat.ecnu.edu.cn/open/api/v1/images/generations');
  assert.equal(ssrfJson.data.length, 12);
  for (const item of ssrfJson.data) {
    assert.equal(item.b64_json, undefined);
    assert.equal(typeof item.url, 'string');
  }

  // 3. Upstream image fetch failure falls back cleanly to original JSON
  mode = 'fallback';
  const fallbackRes = await postImage();
  assert.equal(fallbackRes.status, 200);
  assert.deepEqual(await fallbackRes.json(), {
    created: 3,
    data: [{ url: 'https://cdn.example.com/broken.png' }],
  });

  // 4. Parallel small images/generations prompts (> 3) do not hit largeBodiesInFlight 429
  mode = 'convert';
  const parallel = await Promise.all([postImage('p1'), postImage('p2'), postImage('p3'), postImage('p4'), postImage('p5')]);
  for (const r of parallel) assert.equal(r.status, 200);
});

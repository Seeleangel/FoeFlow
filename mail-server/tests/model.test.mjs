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
  for (let index = 0; index < 19; index++) await post('/foeflow/model/chat/completions');
  const limited = await post('/foeflow/model/chat/completions');
  assert.equal(limited.status, 429);
  assert.deepEqual(await limited.json(), { error: 'slow_down' });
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

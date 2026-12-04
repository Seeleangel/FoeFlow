import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createMailServer } from '../server.mjs';

test('sync preserves concurrent drafts, retries batches, applies tombstones, and isolates accounts', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'foeflow-sync-test-'));
  const server = createMailServer({ dbPath: join(folder, 'sync.sqlite'), key: randomBytes(32), origin: 'https://foeflow.test' });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); rmSync(folder, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}`;
  async function register(username) {
    const response = await fetch(base + '/foeflow/mail/register', { method: 'POST', headers: { Origin: 'https://foeflow.test', 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password: 'fixture-password-only' }) });
    return response.headers.getSetCookie()[0].split(';')[0];
  }
  const a = await register('sync-a');
  const login = await fetch(base + '/foeflow/mail/login', { method: 'POST', headers: { Origin: 'https://foeflow.test', 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'sync-a', password: 'fixture-password-only' }) });
  const b = login.headers.getSetCookie()[0].split(';')[0];
  const c = await register('sync-c');
  const request = (path, { cookie, method = 'POST', body } = {}) => fetch(base + path, { method, headers: { Origin: 'https://foeflow.test', 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const change = (id, text, baseRev = 0, deleted = false) => ({ table: 'generated_drafts', id, baseRev, data: { id, content_text: text, mode: 'generator-draft' }, deleted });
  const first = await (await request('/foeflow/sync/push', { cookie: a, body: { batchId: 'batch-a-0001', deviceId: 'device-a', changes: [change('draft-shared', 'A version')] } })).json();
  assert.equal(first.changes[0].rev, 1);
  const second = await (await request('/foeflow/sync/push', { cookie: b, body: { batchId: 'batch-b-0001', deviceId: 'device-b', changes: [change('draft-shared', 'B version')] } })).json();
  assert.equal(second.copies.length, 1);
  assert.notEqual(second.copies[0].id, 'draft-shared');
  assert.equal(second.changes.find(item => item.id === 'draft-shared').rev, 2);
  assert.equal(second.changes.find(item => item.id === 'draft-shared').data.content_text, 'A version');
  assert.equal(second.changes.find(item => item.id === second.copies[0].id).rev, 1);
  const crossDevice = await (await request('/foeflow/sync/push', { cookie: b, body: { batchId: 'batch-b-offline', deviceId: 'device-b', changes: [change('draft-shared', 'B offline', 2)] } })).json();
  assert.equal(crossDevice.copies.length, 1);
  assert.equal(crossDevice.changes.find(item => item.id === 'draft-shared').data.content_text, 'A version');
  assert.equal(crossDevice.changes.find(item => item.id === 'draft-shared').rev, 3);
  assert.equal(crossDevice.changes.find(item => item.id === crossDevice.copies[0].id).rev, 1);
  const retry = await (await request('/foeflow/sync/push', { cookie: a, body: { batchId: 'batch-a-0001', deviceId: 'device-a', changes: [change('draft-shared', 'A version')] } })).json();
  assert.deepEqual(retry, first);
  const mismatched = await request('/foeflow/sync/push', { cookie: a, body: { batchId: 'batch-a-0001', changes: [change('draft-shared', 'different payload')] } });
  assert.equal(mismatched.status, 409);
  const pulled = await (await request('/foeflow/sync/pull?cursor=0', { cookie: b, method: 'GET' })).json();
  assert.equal(pulled.changes.length, 3);
  await request('/foeflow/sync/push', { cookie: a, body: { batchId: 'batch-a-delete', deviceId: 'device-a', changes: [change('draft-shared', 'A version', 3, true)] } });
  const afterDelete = await (await request('/foeflow/sync/pull?cursor=0', { cookie: b, method: 'GET' })).json();
  assert.equal(afterDelete.changes.find(item => item.id === 'draft-shared').deleted, true);
  const otherAccount = await (await request('/foeflow/sync/pull?cursor=0', { cookie: c, method: 'GET' })).json();
  assert.equal(otherAccount.changes.length, 0);
  const secret = await request('/foeflow/sync/push', { cookie: a, body: { batchId: 'batch-a-secret', changes: [{ table: 'settings', id: 'apiKey', baseRev: 0, data: { key: 'apiKey', value: 'must-not-sync' }, deleted: false }] } });
  assert.equal(secret.status, 400);
  const wrongId = await request('/foeflow/sync/push', { cookie: a, body: { batchId: 'batch-a-wrong-id', changes: [{ table: 'generated_drafts', id: 'expected-id', baseRev: 0, data: { id: 'other-id', mode: 'generator-draft' }, deleted: false }] } });
  assert.equal(wrongId.status, 400);
  const publicRows = await (await request('/foeflow/sync/pull?cursor=0', { cookie: b, method: 'GET' })).json();
  assert.equal(publicRows.changes.some(item => item.table === 'settings' && item.id === 'apiKey'), false);
  const runtime = await request('/foeflow/sync/push', { cookie: a, body: { batchId: 'batch-a-runtime', changes: [{ table: 'settings', id: 'agentRuntime', baseRev: 0, data: { key: 'agentRuntime', value: 'loop' }, deleted: false }] } });
  assert.equal(runtime.status, 200);
  const badCol = await request('/foeflow/sync/push', { cookie: a, body: { batchId: 'batch-a-badcol', changes: [{ table: 'generated_drafts', id: 'd-bad', baseRev: 0, data: { id: 'd-bad', 'bad-col!': 'x', mode: 'generator-draft' }, deleted: false }] } });
  assert.equal(badCol.status, 400);
  const syncedRuntime = await (await request('/foeflow/sync/pull?cursor=0', { cookie: b, method: 'GET' })).json();
  assert.equal(syncedRuntime.changes.find(item => item.table === 'settings' && item.id === 'agentRuntime').data.value, 'loop');
});

test('sync quota counts UTF-8 bytes rather than character length for multi-byte content', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'foeflow-sync-quota-'));
  const server = createMailServer({ dbPath: join(folder, 'sync.sqlite'), key: randomBytes(32), origin: 'https://foeflow.test' });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); rmSync(folder, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const reg = await fetch(base + '/foeflow/mail/register', {
    method: 'POST',
    headers: { Origin: 'https://foeflow.test', 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'quota-utf8', password: 'fixture-password-only' }),
  });
  const cookie = reg.headers.getSetCookie()[0].split(';')[0];
  const push = (batchId, id, text) => fetch(base + '/foeflow/sync/push', {
    method: 'POST',
    headers: { Origin: 'https://foeflow.test', 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      batchId,
      changes: [{ table: 'generated_drafts', id, baseRev: 0, data: { id, content_text: text, mode: 'generator-draft' }, deleted: false }],
    }),
  });
  // Each row is ~6.6 MB in UTF-8 (2.2M 3-byte CJK chars), so 7 rows (~46.2 MB) fit in 50 MB
  // while an 8th (~52.8 MB UTF-8 bytes, only ~17.6M chars) must trigger 413 storage_quota_exceeded.
  const chunk = '中'.repeat(2_200_000);
  for (let i = 0; i < 7; i++) {
    const res = await push(`quota-batch-${i}`, `draft-utf8-${i}`, chunk);
    assert.equal(res.status, 200);
  }
  const overQuota = await push('quota-batch-overflow', 'draft-utf8-overflow', chunk);
  assert.equal(overQuota.status, 413);
  assert.deepEqual(await overQuota.json(), { error: 'storage_quota_exceeded' });
});

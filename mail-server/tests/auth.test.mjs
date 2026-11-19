import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createMailServer } from '../server.mjs';

test('protected routes reject expired sessions and sync forgery without internal details', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'foeflow-auth-test-'));
  const dbPath = join(folder, 'mail.sqlite');
  const server = createMailServer({
    dbPath, key: randomBytes(32), origin: 'https://foeflow.test', modelApiKey: 'server-only-key',
    fetchMail: async (config, page) => ({ total: 1, page, pageSize: 30, uidValidity: '19', messages: [{ uid: 7, subject: config.email, sender: 'Mock', date: null }] }),
    openMail: async (config, reference) => ({ uid: reference.uid, subject: config.email, isRead: true, body: { format: 'text', content: 'owner body' }, attachments: [] }),
    fetchAttachment: async () => ({ bytes: Buffer.from('owner attachment'), name: 'owner.txt' }),
    modelFetch: async () => { throw new Error('upstream must not be called'); },
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); rmSync(folder, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (path, { method = 'POST', body = {}, cookie, workspace } = {}) => fetch(base + path, {
    method,
    headers: { Origin: 'https://foeflow.test', 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...(workspace ? { 'X-FoeFlow-Workspace': workspace } : {}) },
    ...(method === 'GET' || method === 'DELETE' ? {} : { body: JSON.stringify(body) }),
  });

  assert.equal((await request('/foeflow/mail/auth', { method: 'GET' })).status, 401);
  assert.equal((await request('/foeflow/mail/mailbox', { method: 'DELETE' })).status, 401);
  assert.equal((await request('/foeflow/mail/inbox', { body: { page: 1 } })).status, 401);
  assert.equal((await request('/foeflow/sync/pull?cursor=0', { method: 'GET' })).status, 401);
  assert.equal((await request('/foeflow/sync/push', { body: { batchId: 'anonymous-batch', changes: [] } })).status, 401);
  assert.equal((await request('/foeflow/model/images/generations')).status, 401);

  const registered = await request('/foeflow/mail/register', { body: { username: 'expired-user', password: 'fixture-password-only' } });
  const expiredCookie = registered.headers.getSetCookie()[0].split(';')[0];
  const db = new DatabaseSync(dbPath);
  db.prepare('UPDATE sessions SET expires = 0').run();
  db.close();
  const protectedRoutes = [
    ['/foeflow/mail/auth', { method: 'GET' }],
    ['/foeflow/mail/mailbox', { body: { email: 'expired@163.com', authCode: 'expired-code' } }],
    ['/foeflow/mail/mailbox', { method: 'DELETE' }],
    ['/foeflow/mail/sync', {}],
    ['/foeflow/mail/inbox', { body: { page: 1 } }],
    ['/foeflow/mail/message', {}],
    ['/foeflow/mail/attachment', {}],
    ['/foeflow/sync/pull?cursor=0', { method: 'GET' }],
    ['/foeflow/sync/push', { body: { batchId: 'expired-batch', changes: [] } }],
    ['/foeflow/model/chat/completions', {}],
    ['/foeflow/model/images/generations', {}],
  ];
  for (const [path, options] of protectedRoutes) {
    const response = await request(path, { ...options, cookie: expiredCookie });
    assert.equal(response.status, 401, path);
    assert.deepEqual(await response.json(), { error: 'sign_in_required' }, path);
  }

  const attackerResponse = await request('/foeflow/mail/register', { body: { username: 'attacker-user', password: 'fixture-password-only' } });
  const attacker = attackerResponse.headers.getSetCookie()[0].split(';')[0];
  assert.equal((await request('/foeflow/sync/pull?cursor=0', { method: 'GET', cookie: attacker, workspace: '0'.repeat(32) })).status, 401);
  const push = (body) => request('/foeflow/sync/push', { cookie: attacker, body });
  const draft = (id, extra = {}) => ({ table: 'generated_drafts', id, baseRev: 0, data: { id, mode: 'generator-draft', ...extra }, deleted: false });
  const attacks = [
    { batchId: 'forged-account', accountId: 1, changes: [] },
    { batchId: 'forged-table', changes: [{ table: 'accounts', id: '1', baseRev: 0, data: { id: '1' }, deleted: false }] },
    { batchId: 'invalid-row-id', changes: [draft('')] },
    { batchId: 'forged-row-owner', changes: [draft('draft-1', { account_id: 1 })] },
    { batchId: 'forbidden-secret', changes: [draft('draft-2', { imapAuthCode: 'must-not-sync' })] },
  ];
  for (const body of attacks) {
    const response = await push(body);
    assert.equal(response.status, 400, body.batchId);
    const data = await response.json();
    assert.ok(['invalid_batch', 'invalid_change', 'forbidden_field'].includes(data.error));
    assert.doesNotMatch(JSON.stringify(data), /must-not-sync|SQLITE|password_hash/);
  }

  const ownerResponse = await request('/foeflow/mail/register', { body: { username: 'owner-user', password: 'fixture-password-only' } });
  const owner = ownerResponse.headers.getSetCookie()[0].split(';')[0];
  const ownerSession = await (await request('/foeflow/mail/session', { method: 'GET', cookie: owner })).json();
  assert.equal((await request('/foeflow/mail/mailbox', { cookie: owner, body: { email: 'owner@163.com', authCode: 'owner-code' } })).status, 200);
  assert.equal((await request('/foeflow/mail/mailbox', { cookie: attacker, body: { email: 'attacker@163.com', authCode: 'attacker-code' } })).status, 200);
  const ownerInbox = (await (await request('/foeflow/mail/inbox', { cookie: owner, body: { page: 1 } })).json()).inbox;
  const ownerReference = { uid: 7, uidValidity: ownerInbox.uidValidity, mailboxVersion: ownerInbox.mailboxVersion };
  assert.equal((await request('/foeflow/mail/message', { cookie: attacker, body: ownerReference })).status, 409);
  assert.equal((await request('/foeflow/mail/attachment', { cookie: attacker, body: { ...ownerReference, part: '2' } })).status, 409);
  assert.equal((await request('/foeflow/mail/mailbox', { method: 'DELETE', cookie: attacker, workspace: ownerSession.workspaceId })).status, 401);
  assert.equal((await request('/foeflow/mail/sync', { cookie: owner })).status, 200);
  assert.equal((await request('/foeflow/mail/message', { cookie: owner, body: ownerReference })).status, 200);

  const ownerChange = draft('owner-draft', { content_text: 'owner unchanged' });
  assert.equal((await request('/foeflow/sync/push', { cookie: owner, body: { batchId: 'owner-only-batch', changes: [ownerChange] } })).status, 200);
  const attackerPull = await (await request('/foeflow/sync/pull?cursor=0', { method: 'GET', cookie: attacker })).json();
  assert.equal(attackerPull.changes.some(change => change.id === 'owner-draft'), false);
  assert.equal((await request('/foeflow/sync/pull?cursor=0', { method: 'GET', cookie: attacker, workspace: ownerSession.workspaceId })).status, 401);
  assert.equal((await request('/foeflow/sync/push', { cookie: attacker, workspace: ownerSession.workspaceId, body: { batchId: 'stolen-row-batch', changes: [{ ...ownerChange, baseRev: 1, data: { ...ownerChange.data, content_text: 'stolen' } }] } })).status, 401);
  const ownerPull = await (await request('/foeflow/sync/pull?cursor=0', { method: 'GET', cookie: owner })).json();
  assert.equal(ownerPull.changes.find(change => change.id === 'owner-draft').data.content_text, 'owner unchanged');
});

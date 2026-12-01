import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { createMailServer } from '../server.mjs';
import { digest, openMailbox, openStore } from '../store.mjs';

test('registration, account-scoped mailbox, encrypted storage, and logout', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'foeflow-mail-test-'));
  const dbPath = join(folder, 'mail.sqlite');
  const key = randomBytes(32);
  const db = openStore(dbPath);
  const calls = [];
  const details = [];
  const origin = 'https://foeflow.test';
  const server = createMailServer({ dbPath, key, origin, fetchMail: async (config, page) => {
    calls.push(config);
    if (config.authCode === 'invalid-test-code') throw new Error('provider error that must not escape');
    return { total: 1, ...(page === null ? {} : { page, pageSize: 30, uidValidity: '19' }), messages: [{ uid: 7, subject: config.email, sender: 'Mock Sender', date: null }] };
  }, openMail: async (config, reference, canMark) => {
    details.push({ email: config.email, reference });
    return { uid: reference.uid, subject: config.email, isRead: canMark(), body: { format: 'text', content: 'Mailbox detail' }, attachments: [] };
  }, fetchAttachment: async (_config, reference) => ({ bytes: Buffer.from('attachment-fixture'), name: reference.part + '-稿件.txt' }) });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    rmSync(folder, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}/foeflow/mail/`;
  const request = (route, { method = 'POST', body, cookie, requestOrigin = origin, workspace } = {}) => fetch(base + route, {
    method, headers: { Origin: requestOrigin, ...(workspace ? { 'X-FoeFlow-Workspace': workspace } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const account = { username: 'alice', password: 'fixture-password-only' };
  const config = { email: 'alice@163.com', authCode: 'fixture-mail-code' };
  assert.equal((await request('sync')).status, 401);
  assert.equal((await request('message', { body: { uid: 7 } })).status, 401);
  assert.equal((await request('attachment', { body: { uid: 7 } })).status, 401);
  assert.equal((await request('mailbox', { body: config })).status, 401);
  const signup = await request('register', { body: account });
  assert.equal(signup.status, 200);
  const header = signup.headers.getSetCookie()[0];
  assert.match(header, /Path=\/foeflow\/; HttpOnly; SameSite=Strict; Secure;/);
  const alice = header.split(';')[0];
  assert.equal((await request('register', { body: account })).status, 409);
  const bobResponse = await request('register', { body: { ...account, username: 'bob' } });
  const bob = bobResponse.headers.getSetCookie()[0].split(';')[0];

  assert.equal((await request('mailbox', { cookie: alice, body: config, requestOrigin: 'https://foreign.example' })).status, 403);
  assert.equal((await request('mailbox', { cookie: alice, body: { ...config, email: 'alice@other.example' } })).status, 400);
  assert.equal(calls.length, 0);
  const connected = await request('mailbox', { cookie: alice, body: { ...config, host: 'localhost', accountId: 2 } });
  assert.equal(connected.status, 200);
  const connectedText = await connected.text();
  assert.match(connectedText, /alice@163\.com/);
  assert.doesNotMatch(connectedText, /fixture-mail-code/);
  assert.deepEqual(calls, [config]);
  const rows = db.prepare('SELECT * FROM accounts ORDER BY id').all();
  const mailboxRows = db.prepare('SELECT * FROM mailboxes ORDER BY account_id').all();
  assert.equal(rows[0].mailbox, null);
  assert.equal(rows[1].mailbox, null);
  assert.equal(mailboxRows.length, 1);
  assert.equal(mailboxRows[0].email, 'alice@163.com');
  assert.deepEqual(openMailbox(key, rows[0].id, mailboxRows[0].sealed_config), config);
  assert.throws(() => openMailbox(key, rows[1].id, mailboxRows[0].sealed_config));

  const bobSession = await request('session', { method: 'GET', cookie: bob });
  assert.equal(bobSession.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await bobSession.json(), { username: 'bob', workspaceId: rows[1].workspace_id, email: null });
  assert.notEqual(rows[0].workspace_id, rows[1].workspace_id);
  assert.equal((await request('auth', { method: 'GET' })).status, 401);
  assert.equal((await request('auth', { method: 'GET', cookie: alice, workspace: rows[0].workspace_id })).status, 204);
  assert.equal((await request('auth', { method: 'GET', cookie: bob, workspace: rows[0].workspace_id })).status, 401);
  assert.equal((await request('inbox', { cookie: alice, body: { page: -1 } })).status, 400);
  assert.equal((await request('inbox', { cookie: bob, workspace: rows[0].workspace_id, body: { page: 1 } })).status, 401);
  assert.equal((await (await request('inbox', { cookie: alice, body: { page: 2 } })).json()).inbox.page, 2);
  assert.equal((await request('sync', { cookie: bob, body: { accountId: rows[0].id } })).status, 409);
  const bobConfig = { email: 'bob@163.com', authCode: 'bob-only-code' };
  assert.equal((await request('mailbox', { cookie: bob, body: bobConfig })).status, 200);
  assert.deepEqual((await (await request('sync', { cookie: bob })).json()).inbox.messages.map((m) => m.subject), ['bob@163.com']);
  const failed = await request('mailbox', { cookie: alice, body: { email: 'replacement@163.com', authCode: 'invalid-test-code' } });
  assert.equal(failed.status, 502);
  assert.deepEqual(await failed.json(), { error: 'imap_failed' });
  assert.deepEqual((await (await request('sync', { cookie: alice })).json()).inbox.messages.map((m) => m.subject), ['alice@163.com']);

  const inbox = (await (await request('inbox', { cookie: alice, body: { page: 1 } })).json()).inbox;
  const reference = { uid: 7, uidValidity: inbox.uidValidity, mailboxVersion: inbox.mailboxVersion };
  assert.equal((await request('message', { cookie: bob, body: reference })).status, 409);
  assert.equal((await request('attachment', { cookie: bob, body: { ...reference, part: '2' } })).status, 409);
  assert.equal((await request('message', { cookie: alice, body: reference, requestOrigin: 'https://foreign.example' })).status, 403);
  assert.equal(details.length, 0);
  const detail = await (await request('message', { cookie: alice, body: reference })).json();
  assert.equal(detail.message.body.content, 'Mailbox detail');
  assert.equal(detail.message.isRead, true);
  assert.deepEqual(details, [{ email: 'alice@163.com', reference: { uid: 7, uidValidity: '19' } }]);
  assert.equal((await request('attachment', { cookie: alice, body: { ...reference, part: '2.HEADER' } })).status, 400);
  const attachment = await request('attachment', { cookie: alice, body: { ...reference, part: '2' } });
  assert.equal(attachment.headers.get('Content-Type'), 'application/octet-stream');
  assert.equal(attachment.headers.get('Cache-Control'), 'no-store');
  assert.match(attachment.headers.get('Content-Disposition'), /filename\*=UTF-8''2-%E7%A8%BF/);
  assert.equal(await attachment.text(), 'attachment-fixture');
  assert.equal((await request('mailbox', { method: 'DELETE', cookie: bob })).status, 200);
  assert.equal((await request('sync', { cookie: bob })).status, 409);
  assert.equal((await request('logout', { cookie: alice })).status, 200);
  assert.equal((await request('sync', { cookie: alice })).status, 401);
  assert.equal((await request('login', { body: { ...account, password: 'wrong-password-fixture' } })).status, 401);
  assert.equal((await request('login', { body: account })).status, 200);
});

test('upgrade keeps existing credentials and migrates the mail-only session cookie', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'foeflow-mail-upgrade-'));
  const dbPath = join(folder, 'legacy.sqlite');
  const old = new DatabaseSync(dbPath);
  old.exec(`CREATE TABLE accounts (id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, mailbox TEXT) STRICT;
    CREATE TABLE sessions (hash TEXT PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES accounts(id), expires INTEGER NOT NULL) STRICT;
    INSERT INTO accounts VALUES (1, 'legacy_user', 'legacy-password-hash', NULL);`);
  const token = randomBytes(32).toString('base64url');
  old.prepare('INSERT INTO sessions VALUES (?, 1, ?)').run(digest(token), Date.now() + 100_000);
  old.close();
  const server = createMailServer({ dbPath, key: randomBytes(32), origin: 'https://foeflow.test' });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    rmSync(folder, { recursive: true, force: true });
  });
  const response = await fetch(`http://127.0.0.1:${server.address().port}/foeflow/mail/session`, {
    headers: { Cookie: 'foeflow_mail_session=' + token },
  });
  const data = await response.json();
  assert.equal(data.username, 'legacy_user');
  assert.match(data.workspaceId, /^[a-f0-9]{32}$/);
  assert.equal(data.email, null);
  const cookies = response.headers.getSetCookie();
  assert.ok(cookies[0].startsWith('foeflow_session=' + token + '; Path=/foeflow/;'));
  assert.match(cookies[1], /^foeflow_mail_session=; Path=\/foeflow\/mail\/;.*Max-Age=0/);
});

test('research search route accepts query strings and returns structured results', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'foeflow-research-test-'));
  const dbPath = join(folder, 'mail.sqlite');
  const origin = 'https://foeflow.test';
  const server = createMailServer({ dbPath, key: randomBytes(32), origin });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    rmSync(folder, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const signup = await fetch(`${base}/foeflow/mail/register`, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'researcher', password: 'fixture-password-only' }),
  });
  assert.equal(signup.status, 200);
  const cookie = signup.headers.getSetCookie()[0].split(';')[0];
  const response = await fetch(`${base}/foeflow/research/search?q=%E5%B0%8F%E9%9B%AA%E8%8A%82%E6%B0%94`, {
    headers: { Cookie: cookie },
  });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.query, '小雪节气');
  assert.ok(Array.isArray(data.results) && data.results.length > 0);
});

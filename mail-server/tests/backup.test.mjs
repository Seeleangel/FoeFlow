import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createMailServer } from '../server.mjs';

const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const close = server => new Promise(resolve => server.close(resolve));

test('backup restores login, encrypted mailbox, and synced drafts into a clean directory', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'foeflow-backup-test-'));
  const sourceDirectory = join(root, 'source');
  const backupDirectory = join(root, 'backup');
  const restoreDirectory = join(root, 'restore');
  mkdirSync(sourceDirectory);
  const key = randomBytes(32);
  const keyPath = join(sourceDirectory, 'mail-key');
  writeFileSync(keyPath, key.toString('hex'), { mode: 0o600 });
  const options = {
    key,
    origin: 'https://foeflow.test',
    fetchMail: async () => ({ total: 0, messages: [] }),
  };
  let source = createMailServer({ ...options, dbPath: join(sourceDirectory, 'mail.sqlite') });
  let restored;
  t.after(async () => {
    if (source?.listening) await close(source);
    if (restored?.listening) await close(restored);
    rmSync(root, { recursive: true, force: true });
  });
  await listen(source);
  const sourceBase = `http://127.0.0.1:${source.address().port}`;
  const post = (base, path, body, cookie) => fetch(base + path, {
    method: 'POST',
    headers: { Origin: 'https://foeflow.test', 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body),
  });
  const registered = await post(sourceBase, '/foeflow/mail/register', { username: 'backup-user', password: 'fixture-password-only' });
  assert.equal(registered.status, 200);
  const cookie = registered.headers.getSetCookie()[0].split(';')[0];
  assert.equal((await post(sourceBase, '/foeflow/mail/mailbox', { email: 'backup@163.com', authCode: 'backup-auth-code' }, cookie)).status, 200);
  assert.equal((await post(sourceBase, '/foeflow/sync/push', {
    batchId: 'backup-batch-1', deviceId: 'backup-device',
    changes: [{ table: 'generated_drafts', id: 'backup-draft', baseRev: 0, data: { id: 'backup-draft', content_text: 'restored body', mode: 'generator-draft' }, deleted: false }],
  }, cookie)).status, 200);

  execFileSync(process.execPath, [fileURLToPath(new URL('../backup.mjs', import.meta.url)), join(sourceDirectory, 'mail.sqlite'), keyPath, backupDirectory], { stdio: 'pipe' });
  await close(source);
  source = undefined;
  mkdirSync(restoreDirectory);
  copyFileSync(join(backupDirectory, 'mail.sqlite'), join(restoreDirectory, 'mail.sqlite'));
  copyFileSync(join(backupDirectory, 'mail-key'), join(restoreDirectory, 'mail-key'));
  restored = createMailServer({ ...options, dbPath: join(restoreDirectory, 'mail.sqlite') });
  await listen(restored);
  const restoredBase = `http://127.0.0.1:${restored.address().port}`;
  const login = await post(restoredBase, '/foeflow/mail/login', { username: 'backup-user', password: 'fixture-password-only' });
  assert.equal(login.status, 200);
  const restoredCookie = login.headers.getSetCookie()[0].split(';')[0];
  const pulled = await (await fetch(restoredBase + '/foeflow/sync/pull?cursor=0', { headers: { Cookie: restoredCookie } })).json();
  assert.equal(pulled.changes.find(change => change.id === 'backup-draft').data.content_text, 'restored body');
  const mailbox = await post(restoredBase, '/foeflow/mail/sync', {}, restoredCookie);
  assert.equal(mailbox.status, 200);
  assert.equal((await mailbox.json()).email, 'backup@163.com');
});

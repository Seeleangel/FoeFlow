import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { openMailbox, openStore, sealMailbox } from '../store.mjs';

test('mailbox migration preserves sealed config and adds decoupled mail event schema', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'foeflow-store-migrate-'));
  const path = join(folder, 'legacy.sqlite');
  const key = randomBytes(32);
  const config = { email: 'legacy@163.com', authCode: 'fixture-only' };
  const sealed = sealMailbox(key, 1, config);
  const old = new DatabaseSync(path);
  old.exec(`CREATE TABLE accounts (id INTEGER PRIMARY KEY, username TEXT UNIQUE, password_hash TEXT, mailbox TEXT, workspace_id TEXT) STRICT;
    INSERT INTO accounts VALUES (1, 'legacy', 'hash', '${sealed}', 'workspace')`);
  old.close();
  const db = openStore(path);
  t.after(() => { db.close(); rmSync(folder, { recursive: true, force: true }); });
  assert.equal(db.prepare('SELECT mailbox FROM accounts WHERE id=1').get().mailbox, null);
  const row = db.prepare('SELECT * FROM mailboxes WHERE account_id=1').get();
  assert.equal(row.email, '');
  assert.deepEqual(openMailbox(key, 1, row.sealed_config), config);
  db.prepare('INSERT INTO mail_events VALUES (?, ?, ?, ?, ?, ?)').run('event', 1, '9', 7, 'delivered', 1);
  assert.throws(() => db.prepare('INSERT INTO mail_events VALUES (?, ?, ?, ?, ?, ?)').run('event-2', 1, '9', 7, 'delivered', 2), /UNIQUE/);
});

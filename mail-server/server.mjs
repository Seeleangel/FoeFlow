import { createServer } from 'node:http';
import { isIP } from 'node:net';
import { randomBytes } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { Readable } from 'node:stream';
import { finished } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { digest, hashPassword, openMailbox, openStore, passwordMatches, sealMailbox, SESSION_SECONDS } from './store.mjs';
import { downloadAttachment163, fetchInbox163, MailboxError, openMessage163 } from './imap.mjs';

const PREFIX = '/foeflow/mail/';
const MODEL_PREFIX = '/foeflow/model/';
const SYNC_PREFIX = '/foeflow/sync/';
const RESEARCH_PREFIX = '/foeflow/research/';
const COOKIE = 'foeflow_session';
const LEGACY_COOKIE = 'foeflow_mail_session';

class HttpError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
  }
}
const fail = (status, code) => { throw new HttpError(status, code); };
const SYNC_IDS = Object.freeze({
  user_articles: 'id', generated_drafts: 'id', audit_records: 'id', style_templates: 'id',
  golden_candidates: 'audit_id', analytics_events: 'event_id', agent_runs: 'run_id', settings: 'key',
});
const SETTING_KEYS = new Set(['modelName', 'brandColor', 'enabledAuditRules', 'hasSeenWelcome', 'pricingJson', 'agentRuntime', 'fastModelName', 'layoutModelName', 'editorialProfileMd']);
const FORBIDDEN_SYNC_KEYS = new Set(['apiKey', 'imapAuthCode', 'audit_draft', 'generator-session', 'imap_emails', 'account_id', 'accountId', 'workspace_id', 'workspaceId', 'authCode', 'password_hash', 'sealed_config']);
const LOOPBACK_IPS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

const MAX_PROXY_IMAGE_BYTES = 10 * 1024 * 1024;

function isBlockedImageHost(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '').split('%')[0].replace(/\.+$/, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return true;
  const isPrivateV4 = (a, b) => a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
  const ipVersion = isIP(host);
  if (ipVersion === 4) {
    const [a, b] = host.split('.').map(Number);
    return isPrivateV4(a, b);
  }
  if (ipVersion === 6) {
    const parts = host.split('::');
    if (parts.length > 2) return true;
    const parseGroups = (arr) => arr.flatMap((g) => {
      if (g.includes('.')) {
        const [a, b, c, d] = g.split('.').map(Number);
        return [(a << 8) | b, (c << 8) | d];
      }
      return [parseInt(g, 16)];
    });
    const leftGroups = parts[0] ? parseGroups(parts[0].split(':')) : [];
    const rightGroups = parts[1] ? parseGroups(parts[1].split(':')) : [];
    const missing = 8 - (leftGroups.length + rightGroups.length);
    if (missing < 0 || (parts.length === 1 && missing !== 0)) return true;
    const words = [...leftGroups, ...Array(missing).fill(0), ...rightGroups];
    if (words.slice(0, 7).every((w) => w === 0) && (words[7] === 0 || words[7] === 1)) return true;
    if (words.slice(0, 5).every((w) => w === 0) && words[5] === 0xffff) {
      return isPrivateV4(words[6] >> 8, words[6] & 0xff);
    }
    if ((words[0] & 0xfe00) === 0xfc00) return true;
    if ((words[0] & 0xffc0) === 0xfe80) return true;
    if ((words[0] & 0xff00) === 0xff00) return true;
  }
  return false;
}

async function fetchSafeImageAsBase64(rawUrl, modelFetch, parentSignal) {
  let parsed;
  try { parsed = new URL(rawUrl); } catch { return null; }
  if (parsed.protocol !== 'https:' || isBlockedImageHost(parsed.hostname)) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  const onParentAbort = () => controller.abort();
  parentSignal?.addEventListener('abort', onParentAbort, { once: true });
  try {
    if (parentSignal?.aborted) return null;
    const res = await modelFetch(parsed.href, { method: 'GET', redirect: 'error', signal: controller.signal });
    if (!res || !res.ok) return null;
    const declaredLen = Number(res.headers?.get?.('content-length') || 0);
    if (declaredLen > MAX_PROXY_IMAGE_BYTES) { controller.abort(); return null; }
    let buf;
    if (res.body && typeof res.body.getReader === 'function') {
      const reader = res.body.getReader();
      const chunks = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_PROXY_IMAGE_BYTES) {
          await reader.cancel().catch(() => {});
          return null;
        }
        chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
      }
      buf = Buffer.concat(chunks, total);
    } else {
      const ab = await res.arrayBuffer();
      if (ab.byteLength > MAX_PROXY_IMAGE_BYTES) return null;
      buf = Buffer.from(ab);
    }
    return buf.length > 0 ? buf.toString('base64') : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    parentSignal?.removeEventListener('abort', onParentAbort);
  }
}

function clientIp(req) {
  const socketIp = req.socket?.remoteAddress || 'local';
  if (LOOPBACK_IPS.has(socketIp)) {
    const forwarded = req.headers['x-foeflow-client'];
    if (typeof forwarded === 'string') {
      const candidate = forwarded.trim();
      if (candidate.length <= 64 && isIP(candidate) > 0) return candidate;
    }
  }
  return socketIp;
}

async function jsonBody(req, maxBytes = 8192) {
  if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') fail(415, 'json_required');
  if (Number(req.headers['content-length']) > maxBytes) fail(413, 'too_large');
  let size = 0;
  const parts = [];
  for await (const part of req) {
    size += part.length;
    if (size > maxBytes) fail(413, 'too_large');
    parts.push(part);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { fail(400, 'invalid_request'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, 'invalid_request');
  return body;
}

export function createMailServer({ dbPath, key, origin, fetchMail = fetchInbox163, openMail = openMessage163, fetchAttachment = downloadAttachment163, modelApiKey = process.env.ECNU_API_KEY, modelFetch = fetch }) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new Error('A 32-byte mailbox encryption key is required');
  let site;
  try {
    site = new URL(origin);
  } catch {
    throw new Error('Set an HTTPS origin (HTTP is only allowed on loopback for development)');
  }
  if (site.origin !== origin || (site.protocol !== 'https:' && !(site.protocol === 'http:' && site.hostname === '127.0.0.1'))) {
    throw new Error('Set an HTTPS origin (HTTP is only allowed on loopback for development)');
  }
  const db = openStore(dbPath);
  const rate = new Map();
  const researchCache = new Map();
  let nextSweep = 0;
  let authInFlight = 0;
  let attachmentsInFlight = 0;
  let largeBodiesInFlight = 0;
  const mailboxInFlight = new Set();

  function takeRate(key, count, window) {
    const now = Date.now();
    if (now >= nextSweep) {
      for (const [id, bucket] of rate) if (bucket.until <= now) rate.delete(id);
      nextSweep = now + 60_000;
    }
    let bucket = rate.get(key);
    if (!bucket || bucket.until <= now) {
      if (rate.size >= 2048 && !bucket) fail(429, 'slow_down');
      rate.set(key, bucket = { used: 0, until: now + window });
    }
    if (++bucket.used > count) fail(429, 'slow_down');
  }

  function session(req) {
    const cookies = req.headers.cookie?.split(/; */) ?? [];
    const findToken = (name) => cookies.find((item) => item.startsWith(name + '='))?.slice(name.length + 1);
    const currentToken = findToken(COOKIE);
    const token = currentToken ?? findToken(LEGACY_COOKIE);
    if (!token || !/^[\w-]{43}$/.test(token)) return null;
    const account = db.prepare(`SELECT a.*, s.hash AS session_hash, s.expires AS session_expires FROM sessions s
      JOIN accounts a ON a.id = s.account_id WHERE s.hash = ? AND s.expires > ?`).get(digest(token), Date.now());
    if (!account) return null;
    return { ...account, legacyToken: currentToken ? null : token };
  }

  function resolveApiKey(req) {
    const raw = typeof req.headers['x-foeflow-api-key'] === 'string' ? req.headers['x-foeflow-api-key'].trim() : '';
    if (raw && (raw.length > 512 || /[\r\n\x00-\x1f\x7f]/.test(raw))) fail(400, 'invalid_api_key');
    return raw || modelApiKey || '';
  }

  function sessionCookie(res, value, age) {
    const flags = 'HttpOnly; SameSite=Strict' + (site.protocol === 'https:' ? '; Secure' : '');
    res.setHeader('Set-Cookie', [
      `${COOKIE}=${value}; Path=/foeflow/; ${flags}; Max-Age=${age}`,
      `${LEGACY_COOKIE}=; Path=${PREFIX}; ${flags}; Max-Age=0`,
    ]);
  }

  function startSession(res, accountId) {
    const token = randomBytes(32).toString('base64url');
    db.prepare('DELETE FROM sessions WHERE expires <= ?').run(Date.now());
    // Keep only the five most recent sessions per account after issuing one.
    db.prepare(`DELETE FROM sessions WHERE account_id=? AND hash NOT IN (
      SELECT hash FROM sessions WHERE account_id=? ORDER BY expires DESC LIMIT 4
    )`).run(accountId, accountId);
    db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(digest(token), accountId, Date.now() + SESSION_SECONDS * 1000);
    sessionCookie(res, token, SESSION_SECONDS);
  }

  function mailboxConfig(account) {
    const row = db.prepare('SELECT * FROM mailboxes WHERE account_id=?').get(account.id);
    if (!row) return null;
    const config = openMailbox(key, account.id, row.sealed_config);
    if (row.email !== config.email) db.prepare('UPDATE mailboxes SET email=?, updated_at=? WHERE account_id=?').run(config.email, Date.now(), account.id);
    return { config, sealed: row.sealed_config };
  }

  function saveMailbox(account, sealed) {
    const config = openMailbox(key, account.id, sealed);
    db.prepare(`INSERT INTO mailboxes (account_id,email,sealed_config,updated_at) VALUES (?,?,?,?)
      ON CONFLICT(account_id) DO UPDATE SET email=excluded.email,sealed_config=excluded.sealed_config,updated_at=excluded.updated_at`)
      .run(account.id, config.email, sealed, Date.now());
  }

  async function runMailbox(account, kind, operation) {
    if (mailboxInFlight.has(account.id)) fail(409, 'mailbox_busy');
    if (mailboxInFlight.size >= 8 || (kind === 'attachment' && attachmentsInFlight >= 2)) fail(429, 'slow_down');
    takeRate('mail-' + kind + ':' + account.id, { config: 6, read: 20, attachment: 10 }[kind], 60_000);
    mailboxInFlight.add(account.id);
    if (kind === 'attachment') attachmentsInFlight++;
    try {
      return await operation();
    } catch (error) {
      if (error instanceof HttpError) throw error;
      if (error instanceof MailboxError) fail(error.status, error.message);
      fail(502, 'imap_failed');
    } finally {
      mailboxInFlight.delete(account.id);
      if (kind === 'attachment') attachmentsInFlight--;
    }
  }

  async function readMailbox(account, config, page = null, isConfiguration = false) {
    return { ...await runMailbox(account, isConfiguration ? 'config' : 'read', () => fetchMail(config, page)), syncedAt: new Date().toISOString() };
  }

  function messageReference(body, mailbox) {
    if (!Number.isInteger(body.uid) || body.uid < 1 || body.uid > 0xffffffff ||
        typeof body.uidValidity !== 'string' || !/^[1-9]\d{0,9}$/.test(body.uidValidity) || Number(body.uidValidity) > 0xffffffff ||
        typeof body.mailboxVersion !== 'string' || !/^[a-f0-9]{64}$/.test(body.mailboxVersion)) fail(400, 'invalid_message');
    if (body.mailboxVersion !== digest(mailbox)) fail(409, 'stale_message');
    return { uid: body.uid, uidValidity: body.uidValidity };
  }

  function syncPull(accountId, url) {
    const cursor = Number(url.searchParams.get('cursor') ?? 0);
    const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('limit') ?? 500)));
    if (!Number.isSafeInteger(cursor) || cursor < 0 || !Number.isSafeInteger(limit)) fail(400, 'invalid_cursor');
    const rows = db.prepare('SELECT table_name,row_id,rev,cursor,data_json,deleted FROM sync_rows WHERE account_id=? AND cursor>? ORDER BY cursor LIMIT ?').all(accountId, cursor, limit + 1);
    const hasMore = rows.length > limit;
    try {
      return { changes: rows.slice(0, limit).map(row => ({ table: row.table_name, id: row.row_id, rev: row.rev, cursor: row.cursor, data: JSON.parse(row.data_json), deleted: Boolean(row.deleted) })), cursor: rows.length ? rows[Math.min(rows.length, limit) - 1].cursor : cursor, hasMore };
    } catch {
      fail(500, 'service_error');
    }
  }

  const MAX_ACCOUNT_SYNC_BYTES = 50 * 1024 * 1024;
  function syncPush(accountId, body) {
    if (typeof body.batchId !== 'string' || !/^[a-zA-Z0-9_-]{8,80}$/.test(body.batchId) || !Array.isArray(body.changes) || body.changes.length > 500 ||
        body.accountId !== undefined || body.account_id !== undefined || body.workspaceId !== undefined || body.workspace_id !== undefined ||
        (body.deviceId !== undefined && (typeof body.deviceId !== 'string' || !/^[a-zA-Z0-9_-]{8,80}$/.test(body.deviceId)))) fail(400, 'invalid_batch');
    const requestHash = digest(JSON.stringify(body.changes));
    db.exec('BEGIN IMMEDIATE');
    try {
      const cached = db.prepare('SELECT response_json,request_hash FROM sync_batches WHERE account_id=? AND batch_id=?').get(accountId, body.batchId);
      if (cached) {
        db.exec('COMMIT');
        if (cached.request_hash !== requestHash) fail(409, 'batch_conflict');
        try {
          return JSON.parse(cached.response_json);
        } catch {
          fail(500, 'service_error');
        }
      }
      const currentUsage = Number(db.prepare('SELECT COALESCE(SUM(LENGTH(CAST(data_json AS BLOB))), 0) AS total FROM sync_rows WHERE account_id=?').get(accountId)?.total ?? 0);
      let projectedUsage = currentUsage;
      const response = { batchId: body.batchId, changes: [], conflicts: [], copies: [], cursor: db.prepare('SELECT cursor FROM sync_state WHERE account_id=?').get(accountId)?.cursor ?? 0 };
      for (let change of body.changes) {
        const idKey = SYNC_IDS[change.table];
        if (!idKey || !change.data || typeof change.data !== 'object' || Array.isArray(change.data) || typeof change.id !== 'string' ||
            change.id.length < 1 || change.id.length > 200 || /[\x00-\x1f\x7f]/.test(change.id) || !Number.isSafeInteger(change.baseRev) || change.baseRev < 0) fail(400, 'invalid_change');
        if (change.table === 'settings' && !SETTING_KEYS.has(change.id) && !String(change.id).startsWith('prompt.')) {
          if (FORBIDDEN_SYNC_KEYS.has(change.id)) fail(400, 'forbidden_field');
          continue;
        }
        if (change.data[idKey] !== change.id) fail(400, 'id_mismatch');
        if (Object.keys(change.data).some(key => FORBIDDEN_SYNC_KEYS.has(key) || !/^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/.test(key))) fail(400, 'forbidden_field');
        if (change.data.source_type === 'built-in' || change.data.mode === 'generator-session') continue;
        const current = db.prepare('SELECT rev,cursor,data_json,deleted,device_id FROM sync_rows WHERE account_id=? AND table_name=? AND row_id=?').get(accountId, change.table, change.id);
        let baseRev = current?.rev ?? 0;
        let isUpdate = Boolean(current);
        const crossDeviceDraft = change.table === 'generated_drafts' && body.deviceId && current?.device_id && current.device_id !== body.deviceId;
        if (current && (baseRev !== change.baseRev || crossDeviceDraft) && !change.force) {
          if (change.table === 'analytics_events') continue;
          if (change.table === 'generated_drafts') {
            const originalCursor = ++response.cursor;
            const original = JSON.parse(current.data_json);
            db.prepare(`INSERT INTO sync_rows (account_id,table_name,row_id,rev,cursor,data_json,deleted,updated_at,device_id) VALUES (?,?,?,?,?,?,?,?,?)
              ON CONFLICT(account_id,table_name,row_id) DO UPDATE SET rev=excluded.rev,cursor=excluded.cursor,data_json=excluded.data_json,deleted=excluded.deleted,updated_at=excluded.updated_at,device_id=excluded.device_id`)
              .run(accountId, change.table, change.id, baseRev + 1, originalCursor, current.data_json, current.deleted, Date.now(), current.device_id);
            response.changes.push({ table: change.table, id: change.id, rev: baseRev + 1, cursor: originalCursor, data: original, deleted: Boolean(current.deleted) });
            const copyId = crypto.randomUUID();
            const copy = { ...change.data, [idKey]: copyId };
            response.copies.push({ table: change.table, from: change.id, id: copyId, data: copy, deleted: Boolean(change.deleted) });
            change = { ...change, id: copyId, data: copy, baseRev: 0 };
            baseRev = 0;
            isUpdate = false;
          } else {
            response.conflicts.push({ table: change.table, id: change.id, cloud: JSON.parse(current.data_json), baseRev, deleted: Boolean(current.deleted) });
            continue;
          }
        }
        const serialized = JSON.stringify(change.data);
        const existingBytes = isUpdate ? Buffer.byteLength(current.data_json, 'utf8') : 0;
        projectedUsage += Buffer.byteLength(serialized, 'utf8') - existingBytes;
        if (projectedUsage > MAX_ACCOUNT_SYNC_BYTES) fail(413, 'storage_quota_exceeded');
        const cursor = ++response.cursor;
        const deleted = change.deleted ? 1 : 0;
        db.prepare(`INSERT INTO sync_rows (account_id,table_name,row_id,rev,cursor,data_json,deleted,updated_at,device_id) VALUES (?,?,?,?,?,?,?,?,?)
          ON CONFLICT(account_id,table_name,row_id) DO UPDATE SET rev=excluded.rev,cursor=excluded.cursor,data_json=excluded.data_json,deleted=excluded.deleted,updated_at=excluded.updated_at,device_id=excluded.device_id`)
          .run(accountId, change.table, change.id, baseRev + 1, cursor, serialized, deleted, Date.now(), body.deviceId ?? null);
        db.prepare('INSERT INTO sync_state (account_id,cursor) VALUES (?,?) ON CONFLICT(account_id) DO UPDATE SET cursor=excluded.cursor').run(accountId, cursor);
        response.changes.push({ table: change.table, id: change.id, rev: baseRev + 1, cursor, data: change.data, deleted: Boolean(deleted) });
      }
      db.prepare('INSERT INTO sync_batches (account_id,batch_id,response_json,request_hash) VALUES (?,?,?,?)').run(accountId, body.batchId, JSON.stringify(response), requestHash);
      db.prepare(`DELETE FROM sync_batches WHERE account_id=? AND rowid NOT IN (
        SELECT rowid FROM sync_batches WHERE account_id=? ORDER BY rowid DESC LIMIT 50
      )`).run(accountId, accountId);
      db.exec('COMMIT');
      return response;
    } catch (error) {
      try { db.exec('ROLLBACK'); } catch { /* already committed or rolled back */ }
      throw error;
    }
  }

  const server = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    const reply = (status, body) => { res.writeHead(status); res.end(JSON.stringify(body)); };
    try {
      const path = req.url;
      if (typeof path !== 'string') fail(404, 'not_found');
      const parsedUrl = new URL(path, 'http://localhost');
      const pathname = parsedUrl.pathname;
      if (!pathname.startsWith(PREFIX) && !pathname.startsWith(MODEL_PREFIX) && !pathname.startsWith(SYNC_PREFIX) && !pathname.startsWith(RESEARCH_PREFIX)) fail(404, 'not_found');
      if (!['GET', 'POST', 'DELETE'].includes(req.method)) fail(405, 'method_not_allowed');
      if (req.method !== 'GET' && req.headers.origin !== origin) fail(403, 'origin_denied');
      const account = session(req);

      const expectedWorkspace = req.headers['x-foeflow-workspace'];
      if (expectedWorkspace && expectedWorkspace !== account?.workspace_id) fail(401, 'sign_in_required');

      if (pathname.startsWith(PREFIX)) {
        const action = pathname.slice(PREFIX.length);
        if (req.method === 'GET' && action === 'auth') {
          if (!account) fail(401, 'sign_in_required');
          res.writeHead(204);
          return res.end();
        }

        if (req.method === 'GET' && action === 'session') {
          if (account?.legacyToken) sessionCookie(res, account.legacyToken, Math.ceil((account.session_expires - Date.now()) / 1000));
          return reply(200, {
            username: account?.username ?? null,
            workspaceId: account?.workspace_id ?? null,
            email: account ? mailboxConfig(account)?.config.email ?? null : null,
          });
        }

        if (req.method === 'POST' && (action === 'login' || action === 'register')) {
          takeRate('auth:all', 48, 60_000);
          const ip = clientIp(req);
          takeRate('auth:ip:' + ip, 10, 60_000);
          const body = await jsonBody(req);
          const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
          const password = typeof body.password === 'string' ? body.password : '';
          if (!/^[a-z0-9][a-z0-9_-]{2,31}$/.test(username) || password.length < 12 || password.length > 128) fail(400, 'invalid_login');
          if (authInFlight >= 4) fail(429, 'slow_down');
          authInFlight++;
          try {
            let id;
            if (action === 'register') {
              takeRate('signup:all', 80, 60 * 60_000);
              takeRate('signup:ip:' + ip, 4, 60 * 60_000);
              const passwordHash = await hashPassword(password);
              const created = db.prepare(`INSERT INTO accounts (username,password_hash,workspace_id)
                VALUES (?,?,?) ON CONFLICT(username) DO NOTHING RETURNING id`).get(username, passwordHash, randomBytes(16).toString('hex'));
              if (!created) fail(409, 'username_taken');
              id = created.id;
            } else {
              takeRate('auth:user:' + username, 10, 60_000);
              const saved = db.prepare('SELECT id, password_hash FROM accounts WHERE username=?').get(username);
              if (!await passwordMatches(password, saved?.password_hash)) fail(401, 'login_failed');
              id = saved.id;
            }
            if (account) db.prepare('DELETE FROM sessions WHERE hash=?').run(account.session_hash);
            startSession(res, id);
            return reply(200, { username });
          } finally {
            authInFlight--;
          }
        }

        if (req.method === 'POST' && action === 'logout') {
          if (account) db.prepare('DELETE FROM sessions WHERE hash=?').run(account.session_hash);
          sessionCookie(res, '', 0);
          return reply(200, { ok: true });
        }

        if (!account) fail(401, 'sign_in_required');

        if (action === 'mailbox' && req.method === 'DELETE') {
          if (mailboxInFlight.has(account.id)) fail(409, 'mailbox_busy');
          db.prepare('DELETE FROM mailboxes WHERE account_id=?').run(account.id);
          return reply(200, { ok: true });
        }

        if (action === 'mailbox' && req.method === 'POST') {
          const body = await jsonBody(req);
          const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
          const authCode = typeof body.authCode === 'string' ? body.authCode.trim() : '';
          if (email.length > 120 || !/^[a-z0-9][a-z0-9._-]*@163\.com$/.test(email) ||
              !/^[\x21-\x7e]{6,128}$/.test(authCode)) fail(400, 'invalid_mailbox');
          const config = { email, authCode };
          const inbox = await readMailbox(account, config, body.view === 'all' ? 1 : null, true);
          if (!session(req)) fail(401, 'sign_in_required');
          const sealed = sealMailbox(key, account.id, config);
          saveMailbox(account, sealed);
          return reply(200, { email, inbox: { ...inbox, mailboxVersion: digest(sealed) } });
        }

        if ((action === 'sync' || action === 'inbox') && req.method === 'POST') {
          let page = null;
          if (action === 'inbox') {
            const body = await jsonBody(req);
            if (!Number.isSafeInteger(body.page) || body.page < 1) fail(400, 'invalid_page');
            page = body.page;
          }
          const mailbox = mailboxConfig(account);
          if (!mailbox) fail(409, 'mailbox_required');
          const inbox = await readMailbox(account, mailbox.config, page);
          if (!session(req)) fail(401, 'sign_in_required');
          return reply(200, { email: mailbox.config.email, inbox: { ...inbox, mailboxVersion: digest(mailbox.sealed) } });
        }
        if ((action === 'message' || action === 'attachment') && req.method === 'POST') {
          const mailbox = mailboxConfig(account);
          if (!mailbox) fail(409, 'mailbox_required');
          const config = mailbox.config;
          const body = await jsonBody(req);
          const reference = messageReference(body, mailbox.sealed);
          const authorized = () => !res.destroyed && mailboxConfig(account)?.sealed === mailbox.sealed;
          if (action === 'message') {
            const message = await runMailbox(account, 'read', () => openMail(config, reference, authorized));
            if (!authorized()) fail(401, 'sign_in_required');
            return reply(200, { message });
          }
          if (typeof body.part !== 'string' || body.part.length > 120 || !/^[1-9]\d*(?:\.[1-9]\d*)*$/.test(body.part)) fail(400, 'invalid_message');
          await runMailbox(account, 'attachment', async () => {
            const { bytes, name } = await fetchAttachment(config, { ...reference, part: body.part });
            if (!authorized()) fail(401, 'sign_in_required');
            const filename = encodeURIComponent(name).replace(/['()*]/g, (character) => '%' + character.charCodeAt(0).toString(16).toUpperCase());
            res.setHeader('Content-Type', 'application/octet-stream');
            res.setHeader('Content-Disposition', `attachment; filename="attachment"; filename*=UTF-8''${filename}`);
            res.setHeader('Content-Length', bytes.length);
            res.setTimeout(65_000, () => res.destroy());
            res.writeHead(200);
            res.end(bytes);
            await finished(res, { cleanup: true }).catch(() => { /* Interrupted downloads do not leave data on disk. */ });
          });
          return;
        }
        fail(404, 'not_found');
      }

      if (!account) fail(401, 'sign_in_required');

      if (pathname.startsWith(SYNC_PREFIX)) {
        const action = pathname.slice(SYNC_PREFIX.length);
        const ip = clientIp(req);
        if (req.method === 'GET' && action === 'pull') {
          takeRate('sync:pull:' + account.id, 60, 60_000);
          takeRate('sync:ip:' + ip, 90, 60_000);
          return reply(200, syncPull(account.id, parsedUrl));
        }
        if (req.method === 'POST' && action === 'push') {
          takeRate('sync:push:' + account.id, 30, 60_000);
          takeRate('sync:ip:' + ip, 90, 60_000);
          if (largeBodiesInFlight >= 3) fail(429, 'slow_down');
          largeBodiesInFlight++;
          try {
            const body = await jsonBody(req, 8 * 1024 * 1024);
            return reply(200, syncPush(account.id, body));
          } finally {
            largeBodiesInFlight--;
          }
        }
        fail(404, 'not_found');
      }
      if (pathname === '/foeflow/research/search') {
        if (req.method !== 'GET') fail(405, 'method_not_allowed');
        takeRate('research:account:' + account.id, 30, 60_000);
        takeRate('research:ip:' + clientIp(req), 60, 60_000);
        const q = (parsedUrl.searchParams.get('q') || '').trim().slice(0, 200);
        const focus = (parsedUrl.searchParams.get('focus') || '').trim().slice(0, 100);
        if (!q) fail(400, 'missing_query');
        const cacheKey = `${account.id}::${q}::${focus}`;
        const cachedResearch = researchCache.get(cacheKey);
        if (cachedResearch && cachedResearch.expiresAt > Date.now()) {
          return reply(200, { query: q, results: cachedResearch.results });
        }
        const results = [];
        const stripTags = (s) => s.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
        const fetchWithTimeout = async (targetUrl, init = {}, ms = 4500) => {
          const ac = new AbortController();
          const timer = setTimeout(() => ac.abort(), ms);
          try { return await fetch(targetUrl, { ...init, signal: ac.signal }); }
          finally { clearTimeout(timer); }
        };
        const activeApiKey = resolveApiKey(req);
        if (activeApiKey) {
          try {
            const llmRes = await modelFetch('https://chat.ecnu.edu.cn/open/api/v1/chat/completions', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${activeApiKey}` },
              body: JSON.stringify({
                model: 'ecnu-max',
                stream: false,
                messages: [
                  {
                    role: 'system',
                    content: '你是高校公众号编辑部的专题调研助手。请针对用户的调研关键词，提供 3 条高相关性、可直接用于公众号推文写作的背景知识、文化/节气典故、校园典型场景细节或事实参考。只输出纯 JSON 数组，格式为：[{"title":"调研子主题标题","snippet":"100-180字的具体背景知识、物候数据、文化典故或校园鲜活场景细节","source":"专题知识库"}]，不要输出任何代码块标记或解释。',
                  },
                  {
                    role: 'user',
                    content: `调研主题：${q}${focus ? `\n调研侧重：${focus}` : ''}`,
                  },
                ],
              }),
              signal: AbortSignal.timeout(8000),
            });
            if (llmRes.ok) {
              const llmJson = await llmRes.json();
              const rawText = String(llmJson?.choices?.[0]?.message?.content ?? '').trim()
                .replace(/```json\s*/gi, '').replace(/```\s*/g, '');
              const first = rawText.indexOf('[');
              const last = rawText.lastIndexOf(']');
              if (first !== -1 && last > first) {
                const arr = JSON.parse(rawText.slice(first, last + 1));
                if (Array.isArray(arr)) {
                  for (const item of arr) {
                    if (item && typeof item.title === 'string' && typeof item.snippet === 'string' && item.title.trim() && item.snippet.trim()) {
                      results.push({ title: item.title.trim(), snippet: item.snippet.trim(), source: String(item.source || '专题知识库'), url: '' });
                    }
                  }
                }
              }
            }
          } catch { /* fallback to Wiki / Bing / curated */ }
        }
        const cjkChars = q.match(/[\u4e00-\u9fa5]{2,}/g) ?? [];
        const isRelevantTitle = (title) => {
          if (!cjkChars.length) return true;
          return cjkChars.some(seg => {
            for (let i = 0; i <= seg.length - 2; i++) {
              if (title.includes(seg.slice(i, i + 2))) return true;
            }
            return false;
          });
        };
        if (results.length === 0) {
          try {
            const wikiRes = await fetchWithTimeout(`https://zh.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q)}&utf8=1&format=json&srlimit=4`, { headers: { 'User-Agent': 'FoeFlow-Research/1.0' } });
            if (wikiRes.ok) {
              const wikiJson = await wikiRes.json();
              for (const item of wikiJson?.query?.search ?? []) {
                const snippet = stripTags(item.snippet || '');
                if (item.title && snippet && isRelevantTitle(item.title)) {
                  results.push({ title: item.title, snippet, source: '中文维基百科', url: `https://zh.wikipedia.org/wiki/${encodeURIComponent(item.title)}` });
                }
              }
            }
          } catch { /* fallback to Bing / curated */ }
        }
        if (results.length < 3) {
          try {
            const bingRes = await fetchWithTimeout(`https://cn.bing.com/search?q=${encodeURIComponent(q)}&format=rss`, { headers: { 'User-Agent': 'FoeFlow-Research/1.0' } });
            if (bingRes.ok) {
              const xml = await bingRes.text();
              const itemRe = /<item>([\s\S]*?)<\/item>/g;
              let m;
              while ((m = itemRe.exec(xml)) !== null && results.length < 4) {
                const block = m[1];
                const titleM = block.match(/<title>([\s\S]*?)<\/title>/);
                const descM = block.match(/<description>([\s\S]*?)<\/description>/);
                const linkM = block.match(/<link>([\s\S]*?)<\/link>/);
                const title = stripTags(titleM?.[1] || '');
                const snippet = stripTags(descM?.[1] || '');
                const link = stripTags(linkM?.[1] || '');
                if (title && snippet && isRelevantTitle(title)) results.push({ title, snippet, source: '必应搜索', url: link });
              }
            }
          } catch { /* fallback to curated */ }
        }
        if (results.length === 0) {
          const fullQuery = `${q} ${focus}`.trim();
          if (/教育学部|团委|团校|影子校长|五个一百|佛年|青蓝茶叙|E生引领|文附楼|文科大楼|田家炳|孟宪承/.test(fullQuery)) {
            results.push(
              { title: '华东师范大学教育学部「未来教育引领者」育人品牌矩阵', snippet: '以“追求卓越，引领未来”为核心精神，构建“影子校长”基础教育沉浸式研修、“五个一百”学生实践项目、“E生引领”党员先锋工程、“青蓝茶叙”辅导员工作室与“佛年教育学讲坛”等标志性品牌活动。', source: '教育学部知识库', url: '' },
              { title: '校园空间与学术传统锚点', snippet: '普陀校区文科大楼、文附楼218室、田家炳教育书院、丽娃河畔与孟宪承书院是教育学部团学活动、学术沙龙与读书会的常见举办场所；赓续刘佛年老校长等先贤教育文脉。', source: '教育学部知识库', url: '' },
              { title: '「未来教育引领者」(ecnujyxz) 推文叙事范式', snippet: '标题常采用“栏目名 | 主标题”或四字对仗前缀；开篇点明育人立意并交代时间、地点与出席嘉宾；中段以凝练四字/七字小标题串联环节；文末升华“追求卓越，引领未来”并附标准四行留空落款（教育学部团委宣传媒体部 / 文案｜ / 排版｜ / 指导教师｜，具体人名默认留空）。', source: '编辑部方法论', url: '' },
            );
          } else if (/感恩|致敬|守护者|师恩|同窗/.test(fullQuery)) {
            results.push(
              { title: '校园幕后守护者：日常坚守细节', snippet: '清晨五点半食堂窗口蒸腾的第一笼热气、宿管阿姨深夜值班室留着的一盏暖灯、保洁叔叔秋风中清扫银杏落叶的背影，都是校园最动人的无声守护。', source: '专题知识库', url: '' },
              { title: '同窗情谊：共度微光时刻', snippet: '图书馆闭馆音乐响起时并肩收拾书包的默契、考前互相划重点与分享热饮的温暖、雨天共撑一把伞走过林荫道，构成校园记忆最珍贵的情感底色。', source: '专题知识库', url: '' },
              { title: '叙事结构建议', snippet: '以清晨到深夜的时间轴串联校园幕后坚守者，中段转入同窗相伴的细碎日常，文末用“向身边默默付出的人道一声谢谢”发起互动征集。', source: '编辑部方法论', url: '' },
            );
          } else if (/节气|小雪|大雪|冬至|立冬|小寒|大寒|立春|雨水|惊蛰|春分|清明|谷雨|立夏|小满|芒种|夏至|小暑|大暑|立秋|处暑|白露|秋分|寒露|霜降/.test(fullQuery)) {
            results.push(
              { title: `${q}：节气物候与三候意象`, snippet: `梳理「${q}」的传统物候特征与经典诗词意象，结合气候转折与自然光影变化，营造细腻的节气氛围感。`, source: '节气知识库', url: '' },
              { title: `${q}：校园生活与暖心贴士`, snippet: `在校园场景下融入图书馆夜读、食堂时令热饮、宿舍防寒保暖与适度运动等贴近师生的实用建议。`, source: '校园传播指南', url: '' },
              { title: `${q}：图文排版与互动设计`, snippet: '采用“物候引言 + 校园生活三景 + 暖心贴士”三段式结构，文末邀请读者留言分享专属校园记忆。', source: '编辑部方法论', url: '' },
            );
          } else {
            const focusLabel = focus || '背景知识与校园传播';
            results.push(
              { title: `${q}：核心背景与文化脉络`, snippet: `围绕「${q}」的${focusLabel}展开时，可重点梳理其时间节点、代表性物候或历史渊源，结合师生日常体验增强画面感。`, source: '知识库参考', url: '' },
              { title: `${q}：高校校园场景关联`, snippet: `在校园公众号语境下，建议将「${q}」与图书馆、教学楼、食堂热饮或社团活动等真实生活切面结合，提升读者共鸣。`, source: '校园传播指南', url: '' },
              { title: `${q}：推文结构与互动建议`, snippet: `开头以细节或节气/场景金句破题，中段分 2-3 个小节展开故事或实用贴士，文末设置轻量互动提问引导留言。`, source: '编辑部方法论', url: '' },
            );
          }
        }
        const finalResults = results.slice(0, 4);
        if (finalResults.length > 0) {
          if (researchCache.size >= 128) {
            const firstKey = researchCache.keys().next().value;
            if (firstKey !== undefined) researchCache.delete(firstKey);
          }
          researchCache.set(cacheKey, { results: finalResults, expiresAt: Date.now() + 30 * 60_000 });
        }
        return reply(200, { query: q, results: finalResults });
      }
      if (pathname.startsWith(MODEL_PREFIX)) {
        const action = pathname.slice(MODEL_PREFIX.length);
        if (req.method === 'GET' && action === 'config') {
          return reply(200, { configured: Boolean(modelApiKey) });
        }
        if (req.method !== 'POST') fail(405, 'method_not_allowed');
        if (!['chat/completions', 'images/generations'].includes(action)) fail(404, 'not_found');
        const activeApiKey = resolveApiKey(req);
        if (!activeApiKey) fail(503, 'model_not_configured');
        const ip = clientIp(req);
        takeRate('model:account:' + account.id, 40, 60_000);
        takeRate('model:ip:' + ip, 240, 60_000);
        req.setTimeout(120_000);
        res.setTimeout(120_000, () => res.destroy());
        const isLargeBody = Number(req.headers['content-length'] || 0) > 1024 * 1024;
        if (isLargeBody) {
          if (largeBodiesInFlight >= 3) fail(429, 'slow_down');
          largeBodiesInFlight++;
        }
        let body;
        try {
          body = await jsonBody(req, 20 * 1024 * 1024);
        } finally {
          if (isLargeBody) largeBodiesInFlight--;
        }
        const upstreamController = new AbortController();
        const upstreamTimeout = setTimeout(() => upstreamController.abort(), 120_000);
        let stream;
        const disconnect = () => { upstreamController.abort(); stream?.destroy(); };
        req.once('aborted', disconnect);
        res.once('close', disconnect);
        try {
          const upstream = await modelFetch('https://chat.ecnu.edu.cn/open/api/v1/' + action, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${activeApiKey}` },
            body: JSON.stringify(body), signal: upstreamController.signal,
          });
          if (upstream.status < 200 || upstream.status >= 300) { upstreamController.abort(); return reply(upstream.status, { error: 'model_upstream_error' }); }
          if (action === 'images/generations' && upstream.status === 200) {
            const rawText = await upstream.text();
            let parsed;
            try { parsed = JSON.parse(rawText); } catch { parsed = null; }
            if (parsed && typeof parsed === 'object' && Array.isArray(parsed.data)) {
              const convertedData = await Promise.all(parsed.data.map(async (item) => {
                if (!item || typeof item !== 'object' || item.b64_json || typeof item.url !== 'string') return item;
                const b64 = await fetchSafeImageAsBase64(item.url, modelFetch, upstreamController.signal);
                return b64 ? { ...item, b64_json: b64 } : item;
              }));
              return reply(200, { ...parsed, data: convertedData });
            }
            res.writeHead(200, { 'Content-Type': upstream.headers?.get?.('content-type') || 'application/json; charset=utf-8' });
            return res.end(rawText);
          }
          const contentType = upstream.headers?.get?.('content-type') || 'text/event-stream';
          res.writeHead(upstream.status, { 'Content-Type': contentType, 'X-Accel-Buffering': 'no', 'Cache-Control': 'no-cache' });
          if (!upstream.body) { upstreamController.abort(); return res.end(); }
          stream = Readable.fromWeb(upstream.body);
          stream.on('error', disconnect);
          stream.pipe(res);
          await finished(res);
          return;
        } finally {
          clearTimeout(upstreamTimeout);
          req.off('aborted', disconnect);
          res.off('close', disconnect);
        }
      }
      fail(404, 'not_found');
    } catch (err) {
      if (res.headersSent || res.destroyed) return;
      if (err instanceof HttpError) return reply(err.status, { error: err.message });
      // Do not print request fields, SQL bindings or errors from upstream providers.
      console.error('Mail request failed unexpectedly');
      return reply(500, { error: 'service_error' });
    }
  });
  server.requestTimeout = 125_000;
  server.headersTimeout = 8000;
  server.on('close', () => db.close());
  return server;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  const { FOEFLOW_MAIL_DB, FOEFLOW_MAIL_ORIGIN, FOEFLOW_MAIL_PORT, FOEFLOW_MAIL_KEY_FILE, CREDENTIALS_DIRECTORY } = process.env;
  const port = Number(FOEFLOW_MAIL_PORT);
  if (!FOEFLOW_MAIL_DB || !Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Set the database path and an available loopback port');
  const keyFile = FOEFLOW_MAIL_KEY_FILE || (CREDENTIALS_DIRECTORY && CREDENTIALS_DIRECTORY + '/mail-key');
  if (!keyFile) throw new Error('A separate mailbox encryption key file is required');
  const keyText = readFileSync(keyFile, 'utf8').trim();
  if (!/^[0-9a-f]{64}$/i.test(keyText)) throw new Error('Expected a 32-byte hex key');
  createMailServer({ dbPath: FOEFLOW_MAIL_DB, key: Buffer.from(keyText, 'hex'), origin: FOEFLOW_MAIL_ORIGIN })
    .listen(port, '127.0.0.1', () => process.stdout.write('FoeFlow mail service ready\n'));
}

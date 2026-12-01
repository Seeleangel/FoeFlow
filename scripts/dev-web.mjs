import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

const dbPath = process.env.FOEFLOW_MAIL_DB || join(process.cwd(), '.foeflow', 'mail.sqlite');
mkdirSync(dirname(dbPath), { recursive: true });

const defaultEcnuKeyFile = join(homedir(), '.foeflow', 'ecnu-key');
const ecnuApiKey = process.env.ECNU_API_KEY || (existsSync(defaultEcnuKeyFile) ? readFileSync(defaultEcnuKeyFile, 'utf8').trim() : '');

const env = {
  ...process.env,
  FOEFLOW_MAIL_DB: dbPath,
  FOEFLOW_MAIL_ORIGIN: process.env.FOEFLOW_MAIL_ORIGIN || 'http://127.0.0.1:5173',
  FOEFLOW_MAIL_PORT: process.env.FOEFLOW_MAIL_PORT || '3000',
  FOEFLOW_MAIL_KEY_FILE: process.env.FOEFLOW_MAIL_KEY_FILE || join(homedir(), '.foeflow', 'mail-key'),
  FOEFLOW_MAIL_DEV_TARGET: process.env.FOEFLOW_MAIL_DEV_TARGET || 'http://127.0.0.1:3000',
};
if (ecnuApiKey) env.ECNU_API_KEY = ecnuApiKey;
const mail = spawn(process.execPath, ['mail-server/server.mjs'], { env, stdio: 'inherit' });
const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--mode', 'web', '--host', '127.0.0.1'], { env, stdio: 'inherit' });
const stop = () => { mail.kill(); vite.kill(); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
mail.on('exit', stop);
vite.on('exit', stop);

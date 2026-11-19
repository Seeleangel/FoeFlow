import { chmodSync, copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const [source, key, output] = process.argv.slice(2);
if (!source || !key || !output) throw new Error('Usage: node backup.mjs <mail.sqlite> <mail-key> <new-backup-directory>');
const directory = resolve(output);
if (existsSync(directory)) throw new Error('Backup directory must not exist');
mkdirSync(directory, { recursive: true, mode: 0o700 });

const database = new DatabaseSync(resolve(source), { readOnly: true });
try {
  const destination = join(directory, 'mail.sqlite');
  database.exec(`VACUUM INTO '${destination.replaceAll("'", "''")}'`);
} finally {
  database.close();
}
chmodSync(join(directory, 'mail.sqlite'), 0o600);
copyFileSync(resolve(key), join(directory, 'mail-key'));
chmodSync(join(directory, 'mail-key'), 0o600);
console.log(`Backup written to ${directory}`);

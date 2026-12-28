// Server-only: AES-256-GCM für Geheimnisse (Passwörter, Tokens) im aktiven Datenstore.
// Schlüssel: ADMIN_SECRET_KEY (64 Hex-Zeichen) aus der Umgebung, sonst einmalig
// generiert und in data/.key (chmod 600) abgelegt. Niemals ins Repo committen.
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { loadLegacyDB } from './store';
import { mariaRequested } from './mariadb-store';

const DATA_DIR = path.join(process.cwd(), 'data');
const KEY_FILE = path.join(DATA_DIR, '.key');

let cachedKey: Buffer | null = null;

function getKey(): Buffer {
  if (cachedKey) return cachedKey;
  const env = process.env.ADMIN_SECRET_KEY;
  if (env !== undefined) {
    if (!/^[0-9a-fA-F]{64}$/.test(env.trim())) throw new Error('Ungültiger ADMIN_SECRET_KEY');
    cachedKey = Buffer.from(env.trim(), 'hex');
    return cachedKey;
  }
  if (mariaRequested()) throw new Error('MariaDB benötigt ADMIN_SECRET_KEY');
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  if (!fs.existsSync(KEY_FILE)) {
    const { telegram, smtp, mariadb, stripe } = loadLegacyDB().settings;
    if (telegram.botToken || smtp.pass || mariadb.pass || stripe?.secretKey) throw new Error('Schlüssel für gespeicherte Geheimnisse fehlt');
    try {
      fs.writeFileSync(KEY_FILE, crypto.randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw new Error('Schlüsseldatei kann nicht angelegt werden');
    }
  }
  const stat = fs.lstatSync(KEY_FILE);
  if (!stat.isFile() || (stat.mode & 0o077) !== 0) throw new Error('Ungültige Schlüsseldatei');
  const hex = fs.readFileSync(KEY_FILE, 'utf8').trim();
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) {
    throw new Error('Ungültige Schlüsseldatei');
  }
  cachedKey = Buffer.from(hex, 'hex');
  return cachedKey;
}

export function encryptSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString('base64');
}

export function decryptSecret(value: string): string {
  const buf = Buffer.from(value, 'base64');
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const data = buf.subarray(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', getKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

export function sha256(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function randomToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

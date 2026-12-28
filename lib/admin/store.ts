// Server-only storage with a local source and a transactional MariaDB backend.
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { SECTIONS, PRODUCTS, ZONES, type SeedGroup } from '../data';
import type { PoolConnection } from 'mysql2/promise';
import { UPLOAD_DIR, MAX_IMAGE_BYTES, MAX_VIDEO_BYTES } from './uploads';
import { insertMariaAsset, mariaConfig, mariaKeyProof, mariaPool, mariaRequested, readMariaAsset, readMariaState } from './mariadb-store';
import { DEFAULT_HOURS, type WeekHours, type SpecialHours, type Vacation } from './hours';

export type Role = 'webmaster' | 'admin' | 'staff';

export interface UserRec {
  id: string; username: string; name: string; role: Role; active: boolean;
  demo?: boolean; passwordHash: string; createdAt: string; updatedAt: string;
}
export interface SessionRec {
  tokenHash: string; csrf: string; userId: string; createdAt: string; expiresAt: string; masterUntil: string | null; masterVersion?: 2;
}
export interface CategoryRec {
  id: string; name: string; nav: string; title: string; note: string; active: boolean; sort: number;
}
export interface OptionDef { label: string; price: number; codes?: string; desc?: string; active: boolean }
export interface GroupDef {
  id: string; label: string; type: 'single' | 'multi'; required: boolean;
  min: number; max: number; def: string[]; note?: string; absolute?: boolean;
  options: OptionDef[];
}
export interface ProductRec {
  id: string; sec: string; name: string; desc: string; codes: string; base: number;
  from?: number; deposit?: number; img?: string; video?: string; tag?: string; active: boolean; sort: number;
  groups: GroupDef[]; launch?: string;
}
export interface ZoneRec {
  id: number; name: string; places: string[]; plz: string[]; min: number; fee: number; active: boolean; sort: number;
}
export interface OrderItem {
  pid: string; name: string; qty: number; unitPrice: number; total: number;
  selections: { group: string; label: string; price: number }[]; note?: string;
}
export type PaymentStatus = 'offen' | 'bezahlt' | 'teilweise_erstattet' | 'erstattet';
export interface OrderRec {
  id: string; code: string; mode: 'Abholung' | 'Lieferung'; status: string; version: number;
  createdAt: string; updatedAt: string; promisedAt: string | null; promisedMinutes: number | null; promiseSetAt?: string; request: boolean; test: boolean;
  customer: { name: string; phone: string; email?: string; note: string };
  emailConfirmed?: boolean;
  submission?: { keyHash: string; fingerprint: string };
  trackingToken?: string;
  address: { ort: string; street: string; hnr: string; plz: string } | null;
  items: OrderItem[]; subtotal: number; fee: number; deposit: number; total: number;
  pay: string; paymentStatus?: PaymentStatus; paymentIntentId?: string; checkout?: { keyHash: string; fingerprint: string; live: boolean; sessionId?: string; refunded?: number }; when: string; history: { ts: string; by: string; from: string; to: string; note?: string }[];
}
export interface LogEntry {
  ts: string; user: string; action: string; object: string; detail: string; ok: boolean; prev: string; hash: string; format?: 2;
}
export interface Settings {
  hours: { pickup: WeekHours; delivery: WeekHours };
  specialHours?: { pickup: SpecialHours; delivery: SpecialHours };
  vacations?: Vacation[];
  manualOff: { pickup: { until: string; by: string; reason: string } | null; delivery: { until: string; by: string; reason: string } | null };
  manualOn: { pickup: { until: string; by: string; reason: string } | null; delivery: { until: string; by: string; reason: string } | null };
  telegram: { enabled: boolean; botToken: string; chatId: string; chats: { orders: { enabled: boolean; chatId: string }; driver: { enabled: boolean; chatId: string } } };
  smtp: { enabled: boolean; host: string; port: number; secure: boolean; user: string; pass: string; from: string; orderEmail: string };
  mariadb: { enabled: boolean; host: string; port: number; database: string; user: string; pass: string; ssl: 'none' | 'required' | 'verify-ca' };
  masterHash: string | null;
  stripe: { enabled: boolean; secretKey: string; publishableKey?: string };
  demoEnabled: boolean;
  acceptingOrders: boolean;
  onlineOrders: boolean;
  requestEnabled: boolean;
  allowPrivateHosts: boolean;
}
export interface EmailToken {
  email: string; tokenHash: string; expiresAt: string; verified?: boolean;
  checkoutKeyHash?: string; lastOrderId?: string;
}

export interface MailJob {
  id: string;
  kind: string;
  orderCode?: string;
  payload?: { to: string; subject: string; text: string; html: string };
  state: 'pending' | 'sent' | 'failed';
  attempts: number;
  dueAt: number;
  createdAt: number;
  sentAt?: number;
  lease?: { token: string; until: number };
}
export interface DB {
  version: number;
  users: UserRec[]; sessions: SessionRec[];
  categories: CategoryRec[]; products: ProductRec[]; zones: ZoneRec[];
  emailTokens: EmailToken[];
  groupTemplates?: GroupDef[];
  mailQueue?: MailJob[];
  orders: OrderRec[]; log: LogEntry[];
  settings: Settings;
  counters: { order: number; dailyOrders?: Partial<Record<'production' | 'demo', { day: string; sequence: number }>> };
}

const DATA_DIR = path.join(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const KEY_FILE = path.join(DATA_DIR, '.key');
const uploadName = /^[a-f0-9]{32}\.(?:webp|mp4|webm)$/;
const byteHash = (data: Buffer) => crypto.createHash('sha256').update(data).digest('hex');

function serializeGroup(g: SeedGroup): GroupDef {
  const opts: OptionDef[] = (typeof g.options === 'function' ? g.options() : []).map((o) => ({
    label: String(o.label), price: +o.price || 0, codes: o.codes || undefined, desc: o.desc || undefined, active: true,
  }));
  const def = Array.isArray(g.def) ? g.def : (g.def ? [g.def] : []);
  return {
    id: String(g.id), label: String(g.label), type: g.type === 'single' ? 'single' : 'multi',
    required: g.type === 'single',
    min: g.type === 'single' ? 1 : 0,
    max: g.type === 'single' ? 1 : Math.max(opts.length, 1),
    def, note: g.note || undefined, absolute: !!g.absolute, options: opts,
  };
}

function seed(): DB {
  const categories: CategoryRec[] = SECTIONS.map((s, i) => ({
    id: s.id, name: s.title, nav: s.nav, title: s.title, note: s.note || '', active: true, sort: i,
  }));
  const products: ProductRec[] = PRODUCTS.map((p, i) => ({
    id: p.id, sec: p.sec, name: p.name, desc: p.desc || '', codes: p.codes || '',
    base: p.base, deposit: p.dep, from: p.from ? +p.from : undefined, img: p.img || undefined,
    tag: p.tag || undefined, active: true, sort: i,
    groups: (p.groups || []).map(serializeGroup),
    launch: p.launch || undefined,
  }));
  const zones: ZoneRec[] = ZONES.map((z, i) => ({
    id: z.id, name: 'Zone ' + z.id, places: [...z.places], plz: [...z.plz],
    min: +z.min, fee: +z.fee, active: true, sort: i,
  }));
  return {
    version: 1, users: [], sessions: [], categories, products, zones, orders: [], log: [], emailTokens: [], groupTemplates: [],
    settings: {
      hours: JSON.parse(JSON.stringify(DEFAULT_HOURS)),
      manualOff: { pickup: null, delivery: null },
      manualOn: { pickup: null, delivery: null },
      vacations: [],
      telegram: { enabled: false, botToken: '', chatId: '', chats: { orders: { enabled: false, chatId: '' }, driver: { enabled: false, chatId: '' } } },
      smtp: { enabled: false, host: '', port: 587, secure: false, user: '', pass: '', from: '', orderEmail: 'orders@doenerstation-hoexter.de' },
      mariadb: { enabled: false, host: '', port: 3306, database: '', user: '', pass: '', ssl: 'required' },
      masterHash: null,
      stripe: { enabled: false, secretKey: '', publishableKey: '' }, demoEnabled: false, acceptingOrders: true, onlineOrders: true,
      requestEnabled: true, allowPrivateHosts: false,
    },
    counters: { order: 1000 },
  };
}

function readLocalFile(file: string, maxSize = Number.MAX_SAFE_INTEGER): Buffer | null {
  let fd: number;
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw new Error('Lokale Datei kann nicht geöffnet werden');
  }
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.size > maxSize || (process.platform !== 'win32' && (stat.mode & 0o077) !== 0)) {
      throw new Error('Unsichere oder zu große lokale Datei');
    }
    return fs.readFileSync(fd);
  } finally { fs.closeSync(fd); }
}

function parseState(raw: Buffer): DB {
  let parsed: DB;
  try { parsed = JSON.parse(raw.toString('utf8')); } catch { throw new Error('Ungültiger Datenstore'); }
  if (parsed?.version !== 1 || !parsed.settings || !parsed.counters ||
      ![parsed.users, parsed.sessions, parsed.categories, parsed.products, parsed.zones, parsed.orders, parsed.log].every(Array.isArray)) {
    throw new Error('Ungültiger Datenstore');
  }
  return parsed;
}

function assertLocalStoreSelected() {
  if (process.env.NODE_ENV === 'production' && process.env.ADMIN_STORE !== 'json' && !fs.existsSync(DB_FILE)) {
    throw new Error('Datenstore für den Produktionsbetrieb fehlt. ADMIN_STORE und Datenumgebung prüfen.');
  }
}

export function loadLegacyDB(): DB {
  const source = readLocalFile(DB_FILE);
  if (!source) {
    if (process.env.NODE_ENV === 'production') {
      console.warn('Keine data/db.json gefunden – lege neuen Datenbestand an. ADMIN_STORE=json empfohlen.');
    }
    return seed();
  }
  return parseState(source);
}

function assertLocalDirectory(directory: string) {
  try {
    if (!fs.lstatSync(directory).isDirectory()) throw new Error('Lokales Datenverzeichnis ist kein regulärer Ordner');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

function localAssets() {
  assertLocalDirectory(UPLOAD_DIR);
  try { return fs.readdirSync(UPLOAD_DIR).filter((name) => uploadName.test(name)).sort(); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

function assetBytes(name: string) {
  return readLocalFile(path.join(UPLOAD_DIR, name), name.endsWith('.webp') ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES);
}

async function migrate(connection: PoolConnection) {
  const keyProof = mariaKeyProof();
  assertLocalDirectory(DATA_DIR);
  const source = readLocalFile(DB_FILE);
  const sourceHash = source ? byteHash(source) : null;
  const localKey = readLocalFile(KEY_FILE, 128);
  if (localKey && localKey.toString('utf8').trim().toLowerCase() !== process.env.ADMIN_SECRET_KEY?.trim().toLowerCase()) {
    throw new Error('ADMIN_SECRET_KEY stimmt nicht mit dem lokalen Schlüssel überein');
  }
  const names = localAssets();
  let stored = await readMariaState(connection);
  if (!stored && !source && process.env.DS_MARIADB_INITIALIZE !== '1') throw new Error('Keine lokale oder vorhandene MariaDB-Datenbank gefunden');
  let expected: Buffer | undefined;
  if (!stored || !stored.verified) {
    const config = mariaConfig();
    const db = source ? parseState(source) : seed();
    const { decryptSecret } = await import('./crypto');
    for (const encrypted of [db.settings.smtp.pass, db.settings.telegram.botToken, db.settings.stripe?.secretKey]) {
      if (encrypted) decryptSecret(encrypted);
    }
    db.settings.mariadb = { enabled: true, host: config.host, port: config.port, database: config.database, user: config.user, pass: '', ssl: 'verify-ca' };
    expected = Buffer.from(JSON.stringify(db));
  }
  if (!stored) {
    await connection.beginTransaction();
    try {
      await connection.execute('INSERT INTO ds_store (id, payload, source_hash, key_proof) VALUES (1, ?, ?, ?)', [expected!, sourceHash, keyProof]);
      for (const name of names) {
        const bytes = assetBytes(name);
        if (!bytes) throw new Error('Lokaler Upload fehlt');
        await insertMariaAsset(connection, name, bytes);
      }
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    }
    stored = await readMariaState(connection);

  }
  if (!stored || (expected && !stored.payload.equals(expected))) throw new Error('MariaDB-Kopie konnte nicht bestätigt werden');
  if (stored.key_proof !== keyProof) throw new Error('MariaDB benötigt den ursprünglichen ADMIN_SECRET_KEY');
  parseState(stored.payload);
  if (sourceHash && stored.source_hash !== sourceHash) throw new Error('Lokaler Datenbestand gehört zu einer anderen Migration');
  for (const name of names) {
    const bytes = assetBytes(name);
    const copy = await readMariaAsset(connection, name);
    if (!bytes || !copy?.equals(bytes)) throw new Error('Migrierter Upload konnte nicht bestätigt werden');
  }
  if (source && !readLocalFile(DB_FILE)?.equals(source)) throw new Error('Lokaler Datenbestand wurde während der Migration geändert');
  if (!stored.verified) await connection.execute('UPDATE ds_store SET verified = 1 WHERE id = 1');
  for (const name of names) fs.unlinkSync(path.join(UPLOAD_DIR, name));
  if (localKey) fs.unlinkSync(KEY_FILE);
  if (source) fs.unlinkSync(DB_FILE);
  if (fs.existsSync(DATA_DIR)) {
    for (const name of fs.readdirSync(DATA_DIR)) {
      if (/^db\.json\.[a-f0-9]{16}\.tmp$/.test(name)) fs.unlinkSync(path.join(DATA_DIR, name));
    }
  }
}

export async function loadDB(): Promise<DB> {
  if (!mariaRequested()) return loadLegacyDB();
  try {
    const pool = await mariaPool(migrate);
    const row = await readMariaState(pool);
    if (!row?.verified) throw new Error('MariaDB-Datenbestand fehlt oder ist noch nicht geprüft');
    return parseState(row.payload);
  } catch (error) {
    if (error instanceof Error && !('code' in error)) throw error;
    throw new Error('MariaDB-Datenbestand ist nicht verfügbar');
  }
}

function saveLocalDB(db: DB) {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  const tmp = DB_FILE + '.' + newId() + '.tmp';
  try {
    fs.writeFileSync(tmp, JSON.stringify(db, null, 1), { mode: 0o600, flag: 'wx', flush: true });
    fs.renameSync(tmp, DB_FILE);
  } catch {
    throw new Error('Datenstore kann nicht gespeichert werden');
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

async function transact<T>(operation: (db: DB, connection: PoolConnection) => Promise<T> | T): Promise<T> {
  let connection: PoolConnection | undefined;
  try {
    connection = await (await mariaPool(migrate)).getConnection();
    await connection.beginTransaction();
    const row = await readMariaState(connection, true);
    if (!row?.verified) throw new Error('MariaDB-Datenbestand fehlt oder ist noch nicht geprüft');
    const db = parseState(row.payload);
    const result = await operation(db, connection);
    const payload = Buffer.from(JSON.stringify(db));
    if (!payload.equals(row.payload)) {
      await connection.execute({ sql: 'UPDATE ds_store SET payload = ? WHERE id = 1', timeout: 15_000 }, [payload]);
    }
    await connection.commit();
    connection.release();
    return result;
  } catch (error) {
    connection?.destroy();
    if (error instanceof Error && !('code' in error)) throw error;
    throw new Error('MariaDB-Datenbestand ist nicht verfügbar');
  }
}

export async function mutate<T>(fn: (db: DB) => T): Promise<T> {
  if (mariaRequested()) return transact(fn);
  const db = loadLegacyDB();
  const result = fn(db);
  saveLocalDB(db);
  return result;
}

export async function getStoredAsset(name: string): Promise<Buffer | null> {
  if (!uploadName.test(name)) return null;
  if (!mariaRequested()) {
    assertLocalStoreSelected();
    return assetBytes(name);
  }
  try { return await readMariaAsset(await mariaPool(migrate), name); }
  catch { throw new Error('MariaDB-Upload ist nicht verfügbar'); }
}

export async function storeAsset(name: string, data: Buffer, authorize: (db: DB) => boolean): Promise<boolean> {
  if (!uploadName.test(name)) throw new Error('Ungültiger interner Dateiname');
  if (mariaRequested()) return transact(async (db, connection) => {
    if (!authorize(db)) return false;
    await insertMariaAsset(connection, name, data);
    return true;
  });
  const db = loadLegacyDB();
  if (!authorize(db)) return false;
  const file = path.join(UPLOAD_DIR, name);
  assertLocalDirectory(UPLOAD_DIR);
  fs.mkdirSync(UPLOAD_DIR, { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, data, { mode: 0o600, flag: 'wx', flush: true });
  try { saveLocalDB(db); }
  catch (error) { fs.unlinkSync(file); throw error; }
  return true;
}

export function newId(prefix = ''): string {
  return prefix + crypto.randomBytes(8).toString('hex');
}

export function nowISO(): string { return new Date().toISOString(); }

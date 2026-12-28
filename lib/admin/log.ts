import { mutate, nowISO, type DB, type LogEntry } from './store';
import { sha256 } from './crypto';

const RETENTION_DAYS = 180;
const MAX_ENTRIES = 5000;

function entryHash(entry: Omit<LogEntry, 'hash'>): string {
  const { prev, ts, user, action, object, detail, ok } = entry;
  return sha256(entry.format === 2 ? JSON.stringify([prev, ts, user, action, object, detail, ok]) :
    [prev, ts, user, action, object, detail, ok ? '1' : '0'].join('|'));
}

export function appendLog(db: DB, user: string, action: string, object: string, detail: string, ok = true): void {
  const prev = db.log.at(-1)?.hash ?? 'GENESIS';
  const entry = { ts: nowISO(), user, action, object, detail, ok, prev, format: 2 as const };
  db.log.push({ ...entry, hash: entryHash(entry) });
  const cutoff = Date.now() - RETENTION_DAYS * 86400000;
  const firstRetained = db.log.findIndex((e) => new Date(e.ts).getTime() > cutoff);
  db.log = db.log.slice(Math.max(firstRetained, db.log.length - MAX_ENTRIES));
}

export async function addLog(user: string, action: string, object: string, detail: string, ok = true): Promise<void> {
  await mutate((db) => appendLog(db, user, action, object, detail, ok));
}

export function verifyLogChain(db: DB): { ok: boolean; brokenAt?: number } {
  // Retention removes a prefix. Verify the retained entries and their links.
  let prev = db.log[0]?.prev ?? 'GENESIS';
  for (const [i, entry] of db.log.entries()) {
    if (entry.prev !== prev || entryHash(entry) !== entry.hash) return { ok: false, brokenAt: i };
    prev = entry.hash;
  }
  return { ok: true };
}

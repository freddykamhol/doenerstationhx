import { timingSafeEqual } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import { cookies } from 'next/headers';
import { loadDB, mutate, nowISO, type UserRec, type OrderRec, type DB } from './store';
import { sha256, randomToken } from './crypto';
import { appendLog } from './log';
import { sameOrigin } from './request';

export const COOKIE = process.env.NODE_ENV === 'production' ? '__Host-ds_admin' : 'ds_admin';
export const SESSION_TTL_MS = 12 * 3600 * 1000;
export const MASTER_TTL_MS = 10 * 60 * 1000;
const cookieOptions = { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/' } as const;

export async function hashPassword(pw: string): Promise<string> {
  return hash(pw, { algorithm: 2, memoryCost: 19456, timeCost: 2, parallelism: 1 });
}

export async function verifyPassword(pw: string, hashed: string): Promise<boolean> {
  try { return await verify(hashed, pw); } catch { return false; }
}

export function validNewPassword(value: unknown): value is string {
  return typeof value === 'string' && Array.from(value).length >= 15 && value.length <= 256;
}

export function isDemo(user: UserRec): boolean {
  return user.demo === true || user.username.toLowerCase() === 'demo';
}

function activeUser(user: UserRec, db: DB): boolean {
  return user.active && ['staff', 'admin', 'webmaster'].includes(user.role) && (!isDemo(user) || db.settings.demoEnabled);
}

export async function createSession(user: UserRec): Promise<{ csrf: string } | null> {
  const jar = await cookies();
  const oldToken = jar.get(COOKIE)?.value;
  const token = randomToken(32);
  const csrf = randomToken(16);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  const created = await mutate((db) => {
    const current = db.users.find((u) => u.id === user.id);
    if (!current || !activeUser(current, db) || current.passwordHash !== user.passwordHash || current.role !== user.role) return false;
    const oldHash = oldToken ? sha256(oldToken) : null;
    db.sessions = db.sessions.filter((s) => s.expiresAt > nowISO() && s.tokenHash !== oldHash);
    db.sessions.push({ tokenHash: sha256(token), csrf, userId: user.id, createdAt: nowISO(), expiresAt, masterUntil: null });
    if (!isDemo(current)) appendLog(db, user.username, 'login', 'user:' + user.id, 'Anmeldung erfolgreich');
    return true;
  });
  if (!created) return null;
  jar.set(COOKIE, token, { ...cookieOptions, maxAge: SESSION_TTL_MS / 1000 });
  return { csrf };
}

export interface Session { user: UserRec; csrf: string; masterUntil: string | null; tokenHash: string }

export function sessionInDB(db: DB, tokenHash: string): Session | null {
  const session = db.sessions.find((s) => s.tokenHash === tokenHash);
  if (!session || !(Date.parse(session.expiresAt) > Date.now())) return null;
  const user = db.users.find((u) => u.id === session.userId);
  if (!user || !activeUser(user, db)) return null;
  const safeUser = isDemo(user) ? { ...user, role: 'staff' as const } : user;
  return { user: safeUser, csrf: session.csrf, masterUntil: session.masterVersion === 2 ? session.masterUntil : null, tokenHash };
}

export async function getSessionUser(): Promise<Session | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  return token && /^[a-f0-9]{64}$/.test(token) ? sessionInDB(await loadDB(), sha256(token)) : null;
}

export async function destroySession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await mutate((db) => {
    const tokenHash = sha256(token);
    const current = sessionInDB(db, tokenHash);
    db.sessions = db.sessions.filter((s) => s.tokenHash !== tokenHash);
    if (current && !isDemo(current.user)) appendLog(db, current.user.username, 'logout', 'user:' + current.user.id, 'Abmeldung');
  });
  jar.set(COOKIE, '', { ...cookieOptions, maxAge: 0 });
}

export function checkCsrf(req: Request, csrf: string): boolean {
  const token = req.headers.get('x-csrf-token') || '';
  if (!sameOrigin(req) || !/^[a-f0-9]{32}$/.test(token)) return false;
  const expected = Buffer.from(csrf);
  const supplied = Buffer.from(token);
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

export function canSeeOrder(user: UserRec, order: OrderRec): boolean { return isDemo(user) === (order.test === true); }
export function canManageCatalog(user: UserRec): boolean { return !isDemo(user) && (user.role === 'admin' || user.role === 'webmaster'); }
export const canManageUsers = canManageCatalog;
export function canAccessSettings(user: UserRec): boolean { return !isDemo(user) && user.role === 'webmaster'; }
export const canReadLog = canManageCatalog;

export function masterActive(masterUntil: string | null): boolean {
  return !!masterUntil && new Date(masterUntil).getTime() > Date.now();
}

export async function setMasterUntil(session: Session, until: string, verifiedHash: string): Promise<boolean> {
  return mutate((db) => {
    const current = sessionInDB(db, session.tokenHash);
    if (!current || !canAccessSettings(current.user) || db.settings.masterHash !== verifiedHash) return false;
    const record = db.sessions.find((s) => s.tokenHash === session.tokenHash)!;
    record.masterUntil = until;
    record.masterVersion = 2;
    appendLog(db, current.user.username, 'master.unlocked', 'settings', 'Webmaster-Bereich freigegeben');
    return true;
  });
}

import { NextResponse } from 'next/server';
import { ensureInit } from '@/lib/admin/init';
import { createSession, verifyPassword, isDemo } from '@/lib/admin/auth';
import { loadDB } from '@/lib/admin/store';
import { addLog } from '@/lib/admin/log';
import { consumeLimit, resetLimit } from '@/lib/admin/rate-limit';
import { readJson, invalidRequest } from '@/lib/admin/request';

// Fixed Argon2id hash for uniform verification when no account exists.
const DUMMY_HASH = '$argon2id$v=19$m=19456,t=2,p=1$NnuWkwrOYoaTQyqCZbXShQ$Hv438PkbjAyL8bNrHi9CbE40nmFof6y86phY2vZIMlE';

let activeVerifications = 0;

export async function POST(req: Request) {
  let body;
  try { body = await readJson(req, 4096); } catch (error) { return invalidRequest(error); }
  const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
  const password = body.password;
  if (!username || username.length > 64 || typeof password !== 'string' || !password || password.length > 256) {
    return NextResponse.json({ error: 'Benutzername und Passwort erforderlich' }, { status: 400 });
  }
  if (!consumeLimit('login', 60, 60_000)) return limited(60);
  let db;
  try {
    await ensureInit();
    db = await loadDB();
  } catch {
    return NextResponse.json({ error: 'Anmeldung derzeit nicht möglich. Der Datenspeicher ist nicht verfügbar.' }, { status: 503 });
  }
  const user = db.users.find((u) => u.username.toLowerCase() === username);
  const key = 'account:' + (user?.id || 'unknown');
  if (activeVerifications >= 4) return limited(1);
  if (!consumeLimit(key, 5, 900_000)) return limited(900);
  activeVerifications++;
  let valid: boolean;
  try { valid = await verifyPassword(password, user?.passwordHash || DUMMY_HASH); }
  finally { activeVerifications--; }
  if (!valid || !user?.active || (isDemo(user) && !db.settings.demoEnabled)) {
    if (!user || !isDemo(user)) await addLog('anonymous', 'login.failed', user && !isDemo(user) ? 'user:' + user.id : 'user', 'Fehlgeschlagener Anmeldeversuch', false);
    return NextResponse.json({ error: 'Benutzername oder Passwort falsch' }, { status: 401 });
  }
  const session = await createSession(user);
  if (!session) return NextResponse.json({ error: 'Anmeldung bitte wiederholen' }, { status: 401 });
  resetLimit(key);
  return NextResponse.json({ user: { id: user.id, username: user.username, name: user.name, role: isDemo(user) ? 'staff' : user.role, demo: isDemo(user) }, csrf: session.csrf });
}

function limited(seconds: number) {
  return NextResponse.json({ error: 'Zu viele Anmeldeversuche' }, { status: 429, headers: { 'Retry-After': String(seconds) } });
}

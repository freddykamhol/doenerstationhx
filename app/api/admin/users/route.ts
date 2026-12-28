import { NextResponse } from 'next/server';
import { loadDB, mutate, newId, nowISO, type UserRec } from '@/lib/admin/store';
import { getSessionUser, sessionInDB, checkCsrf, canManageUsers, hashPassword, isDemo, masterActive, validNewPassword } from '@/lib/admin/auth';
import { consumeLimit } from '@/lib/admin/rate-limit';
import { appendLog } from '@/lib/admin/log';
import { readJson, invalidRequest } from '@/lib/admin/request';

export async function GET() {
  const s = await getSessionUser();
  if (!s) return NextResponse.json({ error: 'Nicht angemeldet' }, { status: 401 });
  if (!canManageUsers(s.user)) return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 });
  return NextResponse.json({
    users: (await loadDB()).users.map((u) => ({ id: u.id, username: u.username, name: u.name, role: isDemo(u) ? 'staff' : u.role, demo: isDemo(u), active: u.active, createdAt: u.createdAt })),
  });
}

export async function POST(req: Request) {
  const s = await getSessionUser();
  if (!s) return NextResponse.json({ error: 'Nicht angemeldet' }, { status: 401 });
  if (!canManageUsers(s.user) || !checkCsrf(req, s.csrf)) return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 });
  let body;
  try { body = await readJson(req, 4096); } catch (error) { return invalidRequest(error); }
  const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
  const name = typeof body.name === 'string' ? body.name.trim() || username : username;
  const role = body.role ?? 'staff';
  if (!/^[a-z0-9_.-]{1,64}$/.test(username) || username === 'demo' || name.length > 100 ||
      !validNewPassword(body.password) || (role !== 'staff' && role !== 'admin' && role !== 'webmaster')) {
    return NextResponse.json({ error: 'Kontodaten ungültig. Passwort mit mindestens 15 Zeichen erforderlich.' }, { status: 400 });
  }
  if (role !== 'staff' && (s.user.role !== 'webmaster' || !masterActive(s.masterUntil))) {
    return NextResponse.json({ error: 'Webmaster mit Master-Freigabe erforderlich' }, { status: 403 });
  }
  if (!consumeLimit('user-create:' + s.user.id, 12, 60_000)) return NextResponse.json({ error: 'Zu viele Anfragen' }, { status: 429 });
  const passwordHash = await hashPassword(body.password);
  return mutate((db) => {
    const actor = sessionInDB(db, s.tokenHash);
    if (!actor || !canManageUsers(actor.user) || (role !== 'staff' && (actor.user.role !== 'webmaster' || !masterActive(actor.masterUntil)))) {
      return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 });
    }
    if (db.users.some((u) => u.username.toLowerCase() === username)) return NextResponse.json({ error: 'Benutzername existiert bereits' }, { status: 409 });
    const user: UserRec = { id: newId('u_'), username, name, role, active: true, passwordHash, createdAt: nowISO(), updatedAt: nowISO() };
    db.users.push(user);
    appendLog(db, actor.user.username, 'user.create', 'user:' + user.id, 'Konto angelegt (' + role + ')');
    return NextResponse.json({ user: { id: user.id, username, name, role, active: true } }, { status: 201 });
  });
}

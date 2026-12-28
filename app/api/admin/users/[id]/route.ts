import { NextResponse } from 'next/server';
import { loadDB, mutate, nowISO, type UserRec } from '@/lib/admin/store';
import { getSessionUser, sessionInDB, checkCsrf, canManageUsers, hashPassword, isDemo, masterActive, validNewPassword, verifyPassword, type Session } from '@/lib/admin/auth';
import { consumeLimit } from '@/lib/admin/rate-limit';
import { addLog, appendLog } from '@/lib/admin/log';
import { readJson, invalidRequest } from '@/lib/admin/request';

function mayChange(actor: Session, target: UserRec, role = target.role) {
  if (!canManageUsers(actor.user) || isDemo(target)) return false;
  if (actor.user.id === target.id && actor.user.role === 'admin') return true;
  if (target.role === 'staff' && role === 'staff') return true;
  return actor.user.role === 'webmaster' && masterActive(actor.masterUntil);
}

const denied = () => NextResponse.json({ error: 'Keine Berechtigung. Für privilegierte Konten ist eine Master-Freigabe erforderlich.' }, { status: 403 });

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = await getSessionUser();
  if (!s) return NextResponse.json({ error: 'Nicht angemeldet' }, { status: 401 });
  if (!canManageUsers(s.user) || !checkCsrf(req, s.csrf)) return denied();
  const { id } = await params;
  let body;
  try { body = await readJson(req, 4096); } catch (error) { return invalidRequest(error); }
  const { role, active, password, currentPassword, name } = body;
  if ((role !== undefined && role !== 'staff' && role !== 'admin' && role !== 'webmaster') ||
      (active !== undefined && typeof active !== 'boolean') ||
      (name !== undefined && (typeof name !== 'string' || !name.trim() || name.length > 100)) ||
      (password !== undefined && !validNewPassword(password))) {
    return NextResponse.json({ error: 'Kontodaten ungültig. Neues Passwort mit mindestens 15 Zeichen erforderlich.' }, { status: 400 });
  }
  const original = (await loadDB()).users.find((u) => u.id === id);
  if (!original) return NextResponse.json({ error: 'Nutzer nicht gefunden' }, { status: 404 });
  const ownAccount = s.user.id === id;
  if (!mayChange(s, original, role) || (ownAccount && (active === false || (role && role !== original.role)))) return denied();
  if (password !== undefined && !consumeLimit('password-change:' + s.user.id, 8, 900_000)) {
    return NextResponse.json({ error: 'Zu viele Passwortversuche' }, { status: 429 });
  }
  if (ownAccount && password !== undefined &&
      (typeof currentPassword !== 'string' || currentPassword.length > 256 || !await verifyPassword(currentPassword, original.passwordHash))) {
    await addLog(s.user.username, 'user.password_rejected', 'user:' + id, 'Aktuelles Passwort nicht bestätigt', false);
    return NextResponse.json({ error: 'Aktuelles Passwort erforderlich oder falsch' }, { status: 403 });
  }
  const passwordHash = typeof password === 'string' ? await hashPassword(password) : undefined;
  return mutate((db) => {
    const actor = sessionInDB(db, s.tokenHash);
    const user = db.users.find((u) => u.id === id);
    if (!actor || !user || !mayChange(actor, user, role) || user.passwordHash !== original.passwordHash ||
        user.role !== original.role || user.active !== original.active) return denied();
    if (user.role === 'webmaster' && user.active && (active === false || (role && role !== 'webmaster')) &&
        !db.users.some((u) => u.id !== id && u.role === 'webmaster' && u.active && !isDemo(u))) {
      return NextResponse.json({ error: 'Das letzte aktive Webmaster-Konto muss erhalten bleiben' }, { status: 409 });
    }
    const invalidate = !!passwordHash || (role !== undefined && role !== user.role) || (active !== undefined && active !== user.active);
    const changes = [passwordHash && 'Passwort zurückgesetzt', role !== undefined && 'Rolle ' + role,
      active !== undefined && (active ? 'aktiviert' : 'deaktiviert'), name !== undefined && 'Anzeigename geändert'].filter(Boolean);
    if (typeof name === 'string') user.name = name.trim();
    if (typeof active === 'boolean') user.active = active;
    if (role) user.role = role;
    if (passwordHash) user.passwordHash = passwordHash;
    user.updatedAt = nowISO();
    if (invalidate) db.sessions = db.sessions.filter((x) => x.userId !== id);
    appendLog(db, actor.user.username, 'user.update', 'user:' + id, changes.join(', '));
    return NextResponse.json({ user: { id, username: user.username, name: user.name, role: user.role, active: user.active } });
  });
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = await getSessionUser();
  if (!s) return NextResponse.json({ error: 'Nicht angemeldet' }, { status: 401 });
  if (!canManageUsers(s.user) || !checkCsrf(req, s.csrf)) return denied();
  const { id } = await params;
  return mutate((db) => {
    const actor = sessionInDB(db, s.tokenHash);
    const target = db.users.find((u) => u.id === id);
    if (!actor || !canManageUsers(actor.user)) return denied();
    if (!target) return NextResponse.json({ error: 'Nutzer nicht gefunden' }, { status: 404 });
    if (actor.user.id === id || !mayChange(actor, target)) return denied();
    if (target.role === 'webmaster' && target.active &&
        !db.users.some((u) => u.id !== id && u.role === 'webmaster' && u.active && !isDemo(u))) {
      return NextResponse.json({ error: 'Das letzte aktive Webmaster-Konto muss erhalten bleiben' }, { status: 409 });
    }
    db.users = db.users.filter((u) => u.id !== id);
    db.sessions = db.sessions.filter((x) => x.userId !== id);
    appendLog(db, actor.user.username, 'user.delete', 'user:' + id, 'Konto gelöscht');
    return NextResponse.json({ ok: true });
  });
}

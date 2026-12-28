import { NextResponse } from 'next/server';
import { readJson, invalidRequest } from '@/lib/admin/request';
import { mutate } from '@/lib/admin/store';
import { getSessionUser, sessionInDB, checkCsrf, canManageCatalog } from '@/lib/admin/auth';
import { appendLog } from '@/lib/admin/log';
import { validCategory } from '@/lib/admin/catalog';

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = await getSessionUser();
  if (!s) return NextResponse.json({ error: 'Nicht angemeldet' }, { status: 401 });
  if (!canManageCatalog(s.user) || !checkCsrf(req, s.csrf)) return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 });
  const { id } = await params;
  let b;
  try { b = await readJson(req); } catch (error) { return invalidRequest(error); }
  return mutate((db) => {
    const current = sessionInDB(db, s.tokenHash);
    if (!current || !canManageCatalog(current.user)) return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 });
    const index = db.categories.findIndex((item) => String(item.id) === id);
    if (index < 0) return NextResponse.json({ error: 'Datensatz nicht gefunden' }, { status: 404 });
    const updated = { ...db.categories[index] };
    for (const key of ['name', 'nav', 'note', 'active', 'sort'] as const) {
      if (Object.hasOwn(b, key)) Object.assign(updated, { [key]: b[key] });
    }
    updated.title = updated.name;
    if (!validCategory(updated)) return NextResponse.json({ error: 'Ungültige Katalogdaten' }, { status: 400 });
    db.categories[index] = updated;
    appendLog(db, s.user.username, 'category.update', 'category:' + id, updated.active ? 'Datensatz aktualisiert' : 'Datensatz deaktiviert');
    return NextResponse.json({ category: updated });
  });
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = await getSessionUser();
  if (!s) return NextResponse.json({ error: 'Nicht angemeldet' }, { status: 401 });
  if (!canManageCatalog(s.user) || !checkCsrf(req, s.csrf)) return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 });
  const { id } = await params;
  return mutate((db) => {
    const current = sessionInDB(db, s.tokenHash);
    if (!current || !canManageCatalog(current.user)) return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 });
    const index = db.categories.findIndex((item) => String(item.id) === id);
    if (index < 0) return NextResponse.json({ error: 'Datensatz nicht gefunden' }, { status: 404 });
    if (db.products.some((p) => p.sec === id)) return NextResponse.json({ error: 'Kategorie enthält noch Produkte' }, { status: 409 });
    db.categories.splice(index, 1);
    appendLog(db, s.user.username, 'category.delete', 'category:' + id, 'Datensatz gelöscht');
    return NextResponse.json({ ok: true });
  });
}

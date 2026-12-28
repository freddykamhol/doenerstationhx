import { NextResponse } from 'next/server';
import { readJson, invalidRequest } from '@/lib/admin/request';
import { mutate } from '@/lib/admin/store';
import { getSessionUser, sessionInDB, checkCsrf, canManageCatalog } from '@/lib/admin/auth';
import { appendLog } from '@/lib/admin/log';
import { validProduct, copyGroups } from '@/lib/admin/catalog';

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
    const index = db.products.findIndex((item) => String(item.id) === id);
    if (index < 0) return NextResponse.json({ error: 'Datensatz nicht gefunden' }, { status: 404 });
    const updated = { ...db.products[index] };
    for (const key of ['name', 'sec', 'desc', 'codes', 'base', 'deposit', 'from', 'img', 'video', 'tag', 'active', 'sort', 'groups'] as const) {
      if (Object.hasOwn(b, key)) Object.assign(updated, { [key]: b[key] });
    }
    if (b.img === '') updated.img = undefined;
    if (b.video === '') updated.video = undefined;
    if (b.tag === '') updated.tag = undefined;
    if (b.from === null) updated.from = undefined;
    if (!validProduct(updated) || !db.categories.some((c) => c.id === updated.sec)) return NextResponse.json({ error: 'Ungültige Katalogdaten' }, { status: 400 });
    updated.groups = copyGroups(updated.groups);
    db.products[index] = updated;
    appendLog(db, s.user.username, 'product.update', 'product:' + id, updated.active ? 'Datensatz aktualisiert' : 'Datensatz deaktiviert');
    return NextResponse.json({ product: updated });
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
    const index = db.products.findIndex((item) => String(item.id) === id);
    if (index < 0) return NextResponse.json({ error: 'Datensatz nicht gefunden' }, { status: 404 });
    db.products.splice(index, 1);
    appendLog(db, s.user.username, 'product.delete', 'product:' + id, 'Datensatz gelöscht');
    return NextResponse.json({ ok: true });
  });
}

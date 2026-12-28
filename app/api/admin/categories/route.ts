import { NextResponse } from 'next/server';
import { readJson, invalidRequest } from '@/lib/admin/request';
import { loadDB, mutate, newId, type CategoryRec } from '@/lib/admin/store';
import { getSessionUser, sessionInDB, checkCsrf, canManageCatalog } from '@/lib/admin/auth';
import { appendLog } from '@/lib/admin/log';
import { validCategory } from '@/lib/admin/catalog';

export async function GET() {
  const s = await getSessionUser();
  if (!s) return NextResponse.json({ error: 'Nicht angemeldet' }, { status: 401 });
  if (!canManageCatalog(s.user)) return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 });
  return NextResponse.json({ categories: [...(await loadDB()).categories].sort((a, b) => a.sort - b.sort) });
}

export async function POST(req: Request) {
  const s = await getSessionUser();
  if (!s) return NextResponse.json({ error: 'Nicht angemeldet' }, { status: 401 });
  if (!canManageCatalog(s.user) || !checkCsrf(req, s.csrf)) return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 });
  let b;
  try { b = await readJson(req); } catch (error) { return invalidRequest(error); }
  return mutate((db) => {
    const current = sessionInDB(db, s.tokenHash);
    if (!current || !canManageCatalog(current.user)) return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 });
    const category = {
      id: newId('cat_'), name: b.name, title: b.name, nav: b.nav || (typeof b.name === 'string' ? b.name.slice(0, 40) : ''),
      note: b.note ?? '', active: b.active ?? true, sort: b.sort ?? 99,
    } as CategoryRec;
    if (!validCategory(category)) return NextResponse.json({ error: 'Ungültige Katalogdaten' }, { status: 400 });
    db.categories.push(category);
    appendLog(db, s.user.username, 'category.create', 'category:' + category.id, 'Datensatz angelegt');
    return NextResponse.json({ category }, { status: 201 });
  });
}

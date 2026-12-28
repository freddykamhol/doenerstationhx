import { NextResponse } from 'next/server';
import { readJson, invalidRequest } from '@/lib/admin/request';
import { loadDB, mutate, newId, type ProductRec } from '@/lib/admin/store';
import { getSessionUser, sessionInDB, checkCsrf, canManageCatalog } from '@/lib/admin/auth';
import { appendLog } from '@/lib/admin/log';
import { validProduct, copyGroups } from '@/lib/admin/catalog';

export async function GET(req: Request) {
  const s = await getSessionUser();
  if (!s) return NextResponse.json({ error: 'Nicht angemeldet' }, { status: 401 });
  if (!canManageCatalog(s.user)) return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 });
  const url = new URL(req.url);
  const sec = url.searchParams.get('sec');
  let products = [...(await loadDB()).products].sort((a, b) => a.sort - b.sort);
  if (sec) products = products.filter((p) => p.sec === sec);
  return NextResponse.json({ products });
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
    const product = {
      id: newId('p_'), name: b.name, sec: b.sec ?? 'klassik', desc: b.desc ?? '', codes: b.codes ?? '',
      base: b.base ?? 0, deposit: b.deposit ?? undefined, from: b.from ?? undefined, img: b.img || undefined, video: b.video || undefined, tag: b.tag || undefined,
      active: b.active ?? true, sort: b.sort ?? 99, groups: b.groups ?? [],
    } as ProductRec;
    if (!validProduct(product) || !db.categories.some((c) => c.id === product.sec)) return NextResponse.json({ error: 'Ungültige Katalogdaten' }, { status: 400 });
    product.groups = copyGroups(product.groups);
    db.products.push(product);
    appendLog(db, s.user.username, 'product.create', 'product:' + product.id, 'Datensatz angelegt');
    return NextResponse.json({ product }, { status: 201 });
  });
}

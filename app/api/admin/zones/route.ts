import { NextResponse } from 'next/server';
import { readJson, invalidRequest } from '@/lib/admin/request';
import { loadDB, mutate, type ZoneRec } from '@/lib/admin/store';
import { getSessionUser, sessionInDB, checkCsrf, canManageCatalog } from '@/lib/admin/auth';
import { appendLog } from '@/lib/admin/log';
import { validZone } from '@/lib/admin/catalog';

export async function GET() {
  const s = await getSessionUser();
  if (!s) return NextResponse.json({ error: 'Nicht angemeldet' }, { status: 401 });
  if (!canManageCatalog(s.user)) return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 });
  return NextResponse.json({ zones: [...(await loadDB()).zones].sort((a, b) => a.sort - b.sort) });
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
    const zone = {
      id: db.zones.reduce((max, zone) => Math.max(max, zone.id), 0) + 1,
      name: b.name || 'Neue Zone', places: b.places, plz: b.plz,
      min: b.min ?? 0, fee: b.fee ?? 0, sort: b.sort ?? 99, active: b.active ?? true,
    } as ZoneRec;
    if (!validZone(zone) || (zone.active && db.zones.some((other) => other.id !== zone.id && other.active && zone.places.some((place) => other.places.includes(place))))) return NextResponse.json({ error: 'Ungültige Katalogdaten' }, { status: 400 });
    db.zones.push(zone);
    appendLog(db, s.user.username, 'zone.create', 'zone:' + zone.id, 'Datensatz angelegt');
    return NextResponse.json({ zone }, { status: 201 });
  });
}

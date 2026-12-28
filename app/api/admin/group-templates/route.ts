import { NextResponse } from 'next/server';
import { readJson, invalidRequest } from '@/lib/admin/request';
import { loadDB, mutate, newId } from '@/lib/admin/store';
import { getSessionUser, sessionInDB, checkCsrf, canManageCatalog } from '@/lib/admin/auth';
import { appendLog } from '@/lib/admin/log';
import { validGroup, copyGroups } from '@/lib/admin/catalog';
import type { GroupDef } from '@/lib/admin/store';

export async function GET() {
  const s = await getSessionUser();
  if (!s) return NextResponse.json({ error: 'Nicht angemeldet' }, { status: 401 });
  if (!canManageCatalog(s.user)) return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 });
  return NextResponse.json({ templates: (await loadDB()).groupTemplates ?? [] });
}

export async function POST(req: Request) {
  const s = await getSessionUser();
  if (!s) return NextResponse.json({ error: 'Nicht angemeldet' }, { status: 401 });
  if (!canManageCatalog(s.user) || !checkCsrf(req, s.csrf)) return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 });
  let b;
  try { b = await readJson(req, 16_384); } catch (error) { return invalidRequest(error); }
  return mutate((db) => {
    const current = sessionInDB(db, s.tokenHash);
    if (!current || !canManageCatalog(current.user)) return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 });
    const group = { ...b, id: newId('gt_') } as GroupDef;
    if (!validGroup(group)) return NextResponse.json({ error: 'Ungültige Auswahlgruppe' }, { status: 400 });
    db.groupTemplates = db.groupTemplates ?? [];
    const template = copyGroups([group])[0];
    db.groupTemplates.push(template);
    appendLog(db, current.user.username, 'group-template.create', 'template:' + template.id, template.label);
    return NextResponse.json({ template }, { status: 201 });
  });
}

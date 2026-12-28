import { NextResponse } from 'next/server';
import { mutate } from '@/lib/admin/store';
import { getSessionUser, sessionInDB, checkCsrf, canManageCatalog } from '@/lib/admin/auth';
import { appendLog } from '@/lib/admin/log';

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = await getSessionUser();
  if (!s) return NextResponse.json({ error: 'Nicht angemeldet' }, { status: 401 });
  if (!canManageCatalog(s.user) || !checkCsrf(req, s.csrf)) return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 });
  const { id } = await params;
  return mutate((db) => {
    const current = sessionInDB(db, s.tokenHash);
    if (!current || !canManageCatalog(current.user)) return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 });
    const before = db.groupTemplates?.length ?? 0;
    db.groupTemplates = (db.groupTemplates ?? []).filter((g) => g.id !== id);
    if (db.groupTemplates.length === before) return NextResponse.json({ error: 'Vorlage nicht gefunden' }, { status: 404 });
    appendLog(db, current.user.username, 'group-template.delete', 'template:' + id, 'Vorlage gelöscht');
    return NextResponse.json({ ok: true });
  });
}

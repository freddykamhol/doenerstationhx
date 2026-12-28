import { NextResponse } from 'next/server';
import { loadDB } from '@/lib/admin/store';
import { getSessionUser, canReadLog } from '@/lib/admin/auth';
import { verifyLogChain } from '@/lib/admin/log';


export async function GET(req: Request) {
  const s = await getSessionUser();
  if (!s) return NextResponse.json({ error: 'Nicht angemeldet' }, { status: 401 });
  if (!canReadLog(s.user)) return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 });
  const url = new URL(req.url);
  const q = (url.searchParams.get('q') || '').toLowerCase();
  const user = url.searchParams.get('user') || '';
  const action = url.searchParams.get('action') || '';
  const okOnly = url.searchParams.get('ok');
  const db = await loadDB();
  let entries = [...db.log].reverse();
  if (q) entries = entries.filter((e) => (e.action + ' ' + e.object + ' ' + e.detail).toLowerCase().includes(q));
  if (user) entries = entries.filter((e) => e.user === user);
  if (action) entries = entries.filter((e) => e.action.startsWith(action));
  if (okOnly === '1') entries = entries.filter((e) => e.ok);
  if (okOnly === '0') entries = entries.filter((e) => !e.ok);
  return NextResponse.json({ entries: entries.slice(0, 200), chain: verifyLogChain(db) });
}

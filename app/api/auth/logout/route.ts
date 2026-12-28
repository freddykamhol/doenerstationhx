import { NextResponse } from 'next/server';
import { checkCsrf, destroySession, getSessionUser } from '@/lib/admin/auth';
import { sameOrigin } from '@/lib/admin/request';

export async function POST(req: Request) {
  const s = await getSessionUser();
  if (!sameOrigin(req) || (s && !checkCsrf(req, s.csrf))) {
    return NextResponse.json({ error: 'CSRF-Prüfung fehlgeschlagen' }, { status: 403 });
  }
  await destroySession();
  return NextResponse.json({ ok: true });
}

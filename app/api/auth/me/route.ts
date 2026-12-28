import { NextResponse } from 'next/server';
import { getSessionUser, isDemo } from '@/lib/admin/auth';

export async function GET() {
  const s = await getSessionUser();
  if (!s) return NextResponse.json({ user: null }, { status: 401 });
  return NextResponse.json({
    user: { id: s.user.id, username: s.user.username, name: s.user.name, role: s.user.role, demo: isDemo(s.user) },
    csrf: s.csrf,
    masterActive: !!s.masterUntil && new Date(s.masterUntil).getTime() > Date.now(),
  });
}

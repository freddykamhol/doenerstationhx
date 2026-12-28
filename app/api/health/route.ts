import { connection } from 'next/server';
import { loadDB } from '@/lib/admin/store';

export async function GET() {
  await connection();
  const headers = { 'Cache-Control': 'no-store' };
  try {
    await loadDB();
    return Response.json({ ok: true }, { headers });
  } catch {
    return Response.json({ ok: false }, { headers, status: 503 });
  }
}

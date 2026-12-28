import { sha256 } from '@/lib/admin/crypto';
import { consumeLimit } from '@/lib/admin/rate-limit';
import { invalidRequest, readJson } from '@/lib/admin/request';
import { loadDB } from '@/lib/admin/store';

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let body;
  try { body = await readJson(req, 1024); } catch (error) { return invalidRequest(error); }
  if (typeof body.checkoutKey !== 'string' || !/^[a-f0-9]{32}$/.test(body.checkoutKey)) return Response.json({ error: 'Ungültige Anfrage' }, { status: 400 });
  if (!consumeLimit('stripe-status:' + id, 40, 60_000)) return Response.json({ error: 'Bitte kurz warten' }, { status: 429 });
  const tokenHash = sha256(body.checkoutKey);
  const order = (await loadDB()).orders.find((entry) => entry.id === id && !entry.test && entry.checkout?.keyHash === tokenHash);
  if (!order) return Response.json({ error: 'Zahlungsvorgang nicht gefunden' }, { status: 404 });
  return Response.json({ status: order.status, paymentStatus: order.paymentStatus });
}

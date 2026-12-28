import { readJson, invalidRequest } from '@/lib/admin/request';
import { consumeLimit } from '@/lib/admin/rate-limit';
import { loadDB } from '@/lib/admin/store';
import { orderDueAt } from '@/lib/admin/order-workflow';

export async function POST(req: Request) {
  let body;
  try { body = await readJson(req, 2048); } catch (error) { return invalidRequest(error); }
  if (typeof body.token !== 'string' || !/^[a-f0-9]{64}$/.test(body.token)) return invalidRequest(null);
  if (!consumeLimit('tracking', 900, 60_000)) return Response.json({ error: 'Bitte später erneut versuchen.' }, { status: 429 });
  const order = (await loadDB()).orders.find((entry) => !entry.test && entry.trackingToken === body.token &&
    Date.now() - Date.parse(entry.createdAt) < 30 * 86_400_000);
  if (!order) return Response.json({ error: 'Der Bestelllink ist ungültig oder abgelaufen.' }, { status: 404 });
  const due = orderDueAt(order);
  return Response.json({
    code: order.code, mode: order.mode, status: order.status, pay: order.pay, paymentStatus: order.paymentStatus ?? 'offen',
    total: order.total, request: order.request, promisedAt: due === null ? null : new Date(due).toISOString(),
  }, { headers: { 'Cache-Control': 'private, no-store' } });
}

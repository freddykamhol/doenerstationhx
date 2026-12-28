import { NextResponse } from 'next/server';
import { loadDB } from '@/lib/admin/store';
import { getSessionUser, canManageCatalog } from '@/lib/admin/auth';
import { berlinParts } from '@/lib/admin/hours';

const dayKey = (iso: string) => berlinParts(new Date(iso)).dateStr;

export async function GET() {
  const s = await getSessionUser();
  if (!s) return NextResponse.json({ error: 'Nicht angemeldet' }, { status: 401 });
  if (!canManageCatalog(s.user)) return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 });
  const db = await loadDB();
  const orders = db.orders.filter((o) => !o.test);
  const now = new Date();
  const today = berlinParts(now).dateStr;
  const inRange = (o: typeof orders[number], days: number) => {
    const d = new Date(now.getTime() - days * 86_400_000);
    return new Date(o.createdAt) >= d;
  };
  const summarize = (list: typeof orders) => ({
    count: list.length,
    revenue: list.filter((o) => o.status !== 'storniert').reduce((sum, o) => sum + o.total, 0),
    avgTicket: list.length ? Math.round(list.reduce((sum, o) => sum + o.total, 0) / list.length) : 0,
    cancelled: list.filter((o) => o.status === 'storniert').length,
    pickup: list.filter((o) => o.mode === 'Abholung').length,
    delivery: list.filter((o) => o.mode === 'Lieferung').length,
    online: list.filter((o) => o.pay === 'Online').length,
    cash: list.filter((o) => o.pay === 'Bar').length,
    ec: list.filter((o) => o.pay === 'EC-Karte').length,
    requests: list.filter((o) => o.request).length,
    items: list.reduce((sum, o) => sum + o.items.reduce((n, i) => n + i.qty, 0), 0),
  });
  const byStatus: Record<string, number> = {};
  for (const o of orders) byStatus[o.status] = (byStatus[o.status] ?? 0) + 1;
  const topProducts: Record<string, { qty: number; revenue: number }> = {};
  for (const o of orders) if (o.status !== 'storniert') for (const item of o.items) {
    const entry = topProducts[item.name] ??= { qty: 0, revenue: 0 };
    entry.qty += item.qty; entry.revenue += item.total;
  }
  const hours: Record<string, number> = {};
  for (const o of orders) { const h = berlinParts(new Date(o.createdAt)).minutes; hours[String(Math.floor(h / 60)).padStart(2, '0')] = (hours[String(Math.floor(h / 60)).padStart(2, '0')] ?? 0) + 1; }
  const last7: { day: string; count: number; revenue: number }[] = [];
  for (let d = 6; d >= 0; d--) {
    const day = new Date(now.getTime() - d * 86_400_000);
    const key = berlinParts(day).dateStr;
    const list = orders.filter((o) => dayKey(o.createdAt) === key);
    last7.push({ day: key, count: list.length, revenue: list.filter((o) => o.status !== 'storniert').reduce((sum, o) => sum + o.total, 0) });
  }
  const mail = { total: db.mailQueue?.length ?? 0, sent: db.mailQueue?.filter((j) => j.state === 'sent').length ?? 0, failed: db.mailQueue?.filter((j) => j.state === 'failed').length ?? 0, pending: db.mailQueue?.filter((j) => j.state === 'pending').length ?? 0 };
  return NextResponse.json({
    generatedAt: now.toISOString(), todayDate: today,
    today: summarize(orders.filter((o) => dayKey(o.createdAt) === today)),
    last7d: summarize(orders.filter((o) => inRange(o, 7))),
    last30d: summarize(orders.filter((o) => inRange(o, 30))),
    all: summarize(orders),
    byStatus, topProducts: Object.entries(topProducts).sort((a, b) => b[1].qty - a[1].qty).slice(0, 12).map(([name, v]) => ({ name, ...v })),
    hours, last7, mail,
    catalog: { products: db.products.length, activeProducts: db.products.filter((p) => p.active).length, categories: db.categories.length, zones: db.zones.length, users: db.users.length },
  });
}

import { checkCsrf, getSessionUser, isDemo, sessionInDB } from '@/lib/admin/auth';
import { allocateOrderCode } from '@/lib/admin/order-workflow';
import { consumeLimit } from '@/lib/admin/rate-limit';
import { invalidRequest, readJson } from '@/lib/admin/request';
import { mutate, newId, nowISO, type OrderRec } from '@/lib/admin/store';

export async function POST(req: Request) {
  const session = await getSessionUser();
  if (!session) return Response.json({ error: 'Nicht angemeldet' }, { status: 401 });
  const denied = () => Response.json({ error: 'Nur für aktive Demo-Sitzungen' }, { status: 403 });
  if (!isDemo(session.user) || !checkCsrf(req, session.csrf)) return denied();
  let mode: OrderRec['mode'] = 'Abholung';
  if (req.body && req.headers.get('content-length') !== '0') {
    let body;
    try { body = await readJson(req, 1024); } catch (error) { return invalidRequest(error); }
    if (body.mode !== undefined && body.mode !== 'Abholung' && body.mode !== 'Lieferung') {
      return Response.json({ error: 'Ungültige Bestellart' }, { status: 400 });
    }
    mode = body.mode ?? mode;
  }
  const delivery = mode === 'Lieferung';
  const fee = delivery ? 300 : 0;
  if (!consumeLimit('demo-orders:' + session.user.id, 10, 60_000)) {
    return Response.json({ error: 'Zu viele Testbestellungen. Bitte kurz warten.' }, { status: 429 });
  }
  return mutate((db) => {
    const current = sessionInDB(db, session.tokenHash);
    if (!current || !isDemo(current.user)) return denied();
    const id = newId('o_');
    const ts = nowISO();
    const code = allocateOrderCode(db, true, new Date(ts));
    if (!code) return Response.json({ error: 'Das Tageslimit für Testbestellungen ist erreicht.' }, { status: 409 });
    const order: OrderRec = {
      id, code, mode, status: 'neu', version: 1,
      createdAt: ts, updatedAt: ts, promisedAt: null, promisedMinutes: null, request: false, test: true,
      customer: { name: 'Demo-Kunde', phone: '', note: 'Synthetische Bestellung für die Abfertigung.' },
      address: delivery ? { street: 'Demo-Straße (fiktiv)', hnr: '1', plz: '37671', ort: 'Höxter' } : null,
      items: [
        { pid: 'demo-kebab', name: 'Klassik Kebab', qty: 2, unitPrice: 800, total: 1600,
          selections: [{ group: 'Soße', label: 'Kräuter', price: 0 }], note: 'Soße separat' },
        { pid: 'demo-fries', name: 'Pommes', qty: 1, unitPrice: 300, total: 300, selections: [] },
      ],
      subtotal: 1900, fee, deposit: 0, total: 1900 + fee, pay: 'Bar', paymentStatus: 'offen', when: '',
      history: [{ ts, by: current.user.username, from: '', to: 'neu' }],
    };
    db.orders.push(order);
    return Response.json({ order }, { status: 201 });
  });
}

import { after } from 'next/server';
import { appendLog } from '@/lib/admin/log';
import { notifyTelegram, queueNewOrder, queueOrderMail } from '@/lib/admin/notify';
import { boundedBody, invalidRequest } from '@/lib/admin/request';
import { mutate, nowISO, type OrderRec } from '@/lib/admin/store';
import { verifyStripeEvent, webhookSecret } from '@/lib/admin/stripe';

type Outcome = { status: 200 | 400 | 503; notify?: OrderRec };

export async function POST(req: Request) {
  const secret = webhookSecret();
  const signature = req.headers.get('stripe-signature');
  if (!secret) return new Response(null, { status: 503 });
  if (!signature || signature.length > 1024) return new Response(null, { status: 400 });
  let raw;
  try { raw = await boundedBody(req, 256 * 1024); } catch (error) { return invalidRequest(error); }
  let event;
  try { event = verifyStripeEvent(Buffer.from(raw), signature, secret); }
  catch { return new Response(null, { status: 400 }); }

  if (event.type !== 'payment_intent.succeeded' && event.type !== 'payment_intent.payment_failed' &&
      event.type !== 'payment_intent.canceled' && event.type !== 'charge.refunded') return new Response(null, { status: 200 });
  const entity = event.data.object;
  const orderId = entity.metadata?.order_id;
  if (entity.metadata?.checkout !== 'doenerstation' || !orderId) return new Response(null, { status: 200 });

  const result = await mutate<Outcome>((db) => {
    const order = db.orders.find((entry) => entry.id === orderId && !entry.test && entry.pay === 'Online');
    if (!order?.checkout) return { status: 200 };
    if (entity.livemode !== order.checkout.live || event.livemode !== order.checkout.live) return { status: 400 };

    if (event.type === 'charge.refunded') {
      const charge = event.data.object;
      if (!order.paymentIntentId) return { status: 503 };
      if (charge.payment_intent !== order.paymentIntentId || charge.amount !== order.total || charge.currency !== 'eur' ||
          !Number.isSafeInteger(charge.amount_refunded) || charge.amount_refunded > order.total) return { status: 400 };
      if (charge.amount_refunded <= (order.checkout.refunded ?? 0)) return { status: 200 };
      order.checkout.refunded = charge.amount_refunded;
      order.paymentStatus = charge.amount_refunded === order.total ? 'erstattet' : 'teilweise_erstattet';
      const ts = nowISO();
      if (order.paymentStatus === 'erstattet' && order.status !== 'abgeschlossen' && order.status !== 'storniert') {
        order.history.push({ ts, by: 'Stripe', from: order.status, to: 'storniert' });
        order.status = 'storniert';
      }
      order.updatedAt = ts;
      order.version++;
      appendLog(db, 'stripe', 'order.refund', 'order:' + order.code, order.paymentStatus);
      queueOrderMail(db, order, 'refunded');
      return { status: 200 };
    }

    const intent = event.data.object;
    if (!order.paymentIntentId || intent.id !== order.paymentIntentId || intent.amount !== order.total || intent.currency !== 'eur') return { status: 400 };
    if (order.status !== 'zahlung_ausstehend') return { status: 200 };
    const ts = nowISO();
    if (event.type === 'payment_intent.payment_failed') {
      appendLog(db, 'stripe', 'order.payment_failed', 'order:' + order.code, 'Zahlung fehlgeschlagen');
      return { status: 200 };
    }
    if (event.type === 'payment_intent.canceled') {
      if (intent.status !== 'canceled') return { status: 400 };
      order.status = 'zahlung_abgebrochen';
      order.history.push({ ts, by: 'Stripe', from: 'zahlung_ausstehend', to: 'zahlung_abgebrochen' });
      order.updatedAt = ts;
      order.version++;
      appendLog(db, 'stripe', 'order.payment_canceled', 'order:' + order.code, 'Zahlung abgebrochen');
      return { status: 200 };
    }
    if (intent.status !== 'succeeded') return { status: 200 };
    if (db.orders.some((entry) => entry.id !== order.id && entry.paymentIntentId === intent.id)) return { status: 400 };
    order.paymentStatus = 'bezahlt';
    order.status = 'neu';
    order.history.push({ ts, by: 'Stripe', from: 'zahlung_ausstehend', to: 'neu' });
    order.updatedAt = ts;
    order.version++;
    appendLog(db, 'stripe', 'order.payment', 'order:' + order.code, 'Online-Zahlung bestätigt');
    queueNewOrder(db, order);
    return { status: 200, notify: order };
  });
  if (result.notify) {
    const order = result.notify;
    after(() => notifyTelegram(order));
  }
  return new Response(null, { status: result.status });
}

import { after, NextResponse } from 'next/server';
import { readJson, invalidRequest } from '@/lib/admin/request';
import { loadDB, mutate, nowISO, type OrderRec } from '@/lib/admin/store';
import { getSessionUser, sessionInDB, checkCsrf, canSeeOrder, isDemo } from '@/lib/admin/auth';
import { appendLog } from '@/lib/admin/log';

import { isArchived, nextOrderStep } from '@/lib/admin/order-workflow';
import { notifyTelegram, queueOrderMail } from '@/lib/admin/notify';
import type { OrderMailEvent } from '@/lib/admin/mail-templates';

const notFound = () => NextResponse.json({ error: 'Bestellung nicht gefunden' }, { status: 404 });

function adminOrder(order: OrderRec) {
  const visible = { ...order };
  delete visible.checkout;
  delete visible.paymentIntentId;
  delete visible.submission;
  delete visible.trackingToken;
  // Older on-disk records contain a legacy verification token.
  delete (visible as OrderRec & { emailToken?: string }).emailToken;
  return visible;
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await getSessionUser();
  if (!s) return NextResponse.json({ error: 'Nicht angemeldet' }, { status: 401 });
  const order = (await loadDB()).orders.find((o) => canSeeOrder(s.user, o) && (o.id === id || o.code === id));
  return order && !['zahlung_ausstehend', 'zahlung_abgebrochen'].includes(order.status) ? NextResponse.json({ order: adminOrder(order) }) : notFound();
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = await getSessionUser();
  if (!s) return NextResponse.json({ error: 'Nicht angemeldet' }, { status: 401 });
  if (!checkCsrf(req, s.csrf)) return NextResponse.json({ error: 'CSRF-Prüfung fehlgeschlagen' }, { status: 403 });
  const { id } = await params;
  let body;
  try { body = await readJson(req, 4096); } catch (error) { return invalidRequest(error); }
  const { status, promisedAt, promisedMinutes, paymentStatus, version } = body;
  if ((promisedAt !== undefined && promisedMinutes !== undefined) || (status === undefined && paymentStatus === undefined && promisedAt === undefined && promisedMinutes === undefined) || (paymentStatus !== undefined && paymentStatus !== 'offen' && paymentStatus !== 'bezahlt') || !Number.isSafeInteger(version) || (status !== undefined && typeof status !== 'string') ||
      (promisedAt !== undefined && promisedAt !== null && (typeof promisedAt !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(promisedAt) || !Number.isFinite(Date.parse(promisedAt)))) ||
      (promisedMinutes !== undefined && promisedMinutes !== null &&
      (typeof promisedMinutes !== 'number' || !Number.isSafeInteger(promisedMinutes) || promisedMinutes < 1 || promisedMinutes > 240))) {
    return NextResponse.json({ error: 'Ungültige Bestelländerung' }, { status: 400 });
  }
  let dispatch: OrderRec | undefined;
  const response = await mutate((db) => {
    const current = sessionInDB(db, s.tokenHash);
    if (!current) return NextResponse.json({ error: 'Nicht angemeldet' }, { status: 401 });
    const order = db.orders.find((o) => canSeeOrder(current.user, o) && (o.id === id || o.code === id));
    if (!order) return notFound();
    if (version !== order.version) {
      return NextResponse.json({ error: 'Diese Bestellung wurde geändert. Bitte neu laden.' }, { status: 409 });
    }
    if (order.pay === 'Online') {
      if (paymentStatus !== undefined || ['zahlung_ausstehend', 'zahlung_abgebrochen'].includes(order.status)) {
        return NextResponse.json({ error: 'Online-Zahlungen werden ausschließlich durch Stripe bestätigt.' }, { status: 422 });
      }
      if (status === 'storniert') {
        return NextResponse.json({ error: 'Bitte die Online-Zahlung zuerst vollständig in Stripe erstatten.' }, { status: 422 });
      }
    }
    if (paymentStatus !== undefined && (isArchived(order.status) || (status && isArchived(status)))) {
      return NextResponse.json({ error: 'Zahlungsstatus stornierter Bestellungen kann hier nicht geändert werden.' }, { status: 422 });
    }
    const timingChanged = promisedMinutes !== undefined || promisedAt !== undefined;
    if (timingChanged && (isArchived(order.status) || (status && isArchived(status)))) {
      return NextResponse.json({ error: 'Die Zeit eines abgeschlossenen oder stornierten Auftrags kann nicht geändert werden.' }, { status: 422 });
    }
    const oldPaymentStatus = order.paymentStatus;
    const oldStatus = order.status;
    if (typeof status === 'string' && status !== oldStatus) {
      const step = nextOrderStep(order);
      if (!step || (status !== 'storniert' && status !== step.status)) {
        return NextResponse.json({ error: 'Ungültiger Statuswechsel' }, { status: 422 });
      }
      order.history.push({ ts: nowISO(), by: current.user.username, from: oldStatus, to: status });
      order.status = status;
    }
    if (order.promisedMinutes && !order.promiseSetAt) order.promiseSetAt = order.updatedAt;
    if (typeof promisedMinutes === 'number' || promisedMinutes === null) {
      order.promiseSetAt = nowISO();
      order.promisedMinutes = promisedMinutes;
      order.promisedAt = order.when && oldStatus !== 'neu' && promisedMinutes !== null
        ? new Date(Date.parse(order.promiseSetAt) + promisedMinutes * 60_000).toISOString()
        : null;
    }
    if (typeof promisedAt === 'string' || promisedAt === null) {
      order.promisedAt = promisedAt;
      delete order.promiseSetAt;
      order.promisedMinutes = null;
    }
    if (paymentStatus !== undefined) order.paymentStatus = paymentStatus;
    order.version += 1;
    order.updatedAt = nowISO();
    if (!isDemo(current.user)) {
      if (paymentStatus !== undefined && oldPaymentStatus !== paymentStatus) {
        appendLog(db, current.user.username, 'order.payment', 'order:' + order.code,
          (oldPaymentStatus ?? 'nicht erfasst') + ' → ' + paymentStatus);
      }
      if (oldStatus !== order.status || promisedMinutes !== undefined || promisedAt !== undefined) {
        appendLog(db, current.user.username, 'order.update', 'order:' + order.code,
          oldStatus + ' → ' + order.status + (promisedMinutes !== undefined ? ' · in ' + (promisedMinutes ?? '–') + ' Minuten' : promisedAt !== undefined ? ' · Zusagezeit geprüft' : ''));
      }
    }
    const changed = oldStatus !== order.status;
    if (changed) {
      const events: Record<string, OrderMailEvent> = {
        in_bearbeitung: 'accepted', bereit: 'ready', unterwegs: 'driving', abgeschlossen: 'completed',
        storniert: oldStatus === 'neu' ? 'rejected' : 'cancelled',
      };
      const event = events[order.status];
      if (event) queueOrderMail(db, order, event);
      if (order.status === 'unterwegs' && !order.test) dispatch = order;
    }
    if (timingChanged && !changed) queueOrderMail(db, order, 'updated');
    if (!changed && paymentStatus === 'bezahlt' && oldPaymentStatus !== 'bezahlt' && order.pay !== 'Online') {
      queueOrderMail(db, order, 'paid');
    }
    return NextResponse.json({ order: adminOrder(order) });
  });
  if (dispatch) {
    const order = dispatch;
    after(() => notifyTelegram(order, true));
  }
  return response;
}

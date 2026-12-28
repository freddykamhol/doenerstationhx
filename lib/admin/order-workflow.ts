import { berlinParts, parseBerlinSlot } from './hours';
import type { DB, OrderRec } from './store';

export const ORDER_STATUSES = ['neu', 'in_bearbeitung', 'bereit', 'unterwegs', 'abgeschlossen', 'storniert'] as const;
export type OrderStatus = typeof ORDER_STATUSES[number];

export function isArchived(status: string) {
  return status === 'abgeschlossen' || status === 'storniert';
}

export function nextOrderStep(order: Pick<OrderRec, 'status' | 'mode' | 'request'>): { status: OrderStatus; label: string } | null {
  switch (order.status) {
    case 'neu':
      return { status: 'in_bearbeitung', label: order.request ? 'Lieferanfrage annehmen' : 'Bestellung annehmen' };
    case 'in_bearbeitung':
      return order.mode === 'Lieferung'
        ? { status: 'unterwegs', label: 'Fahrer unterwegs' }
        : { status: 'bereit', label: 'Abholbereit' };
    case 'bereit':
      return { status: 'abgeschlossen', label: 'Abgeholt' };
    case 'unterwegs':
      return { status: 'abgeschlossen', label: 'Geliefert' };
    default:
      return null;
  }
}

export function allocateOrderCode(db: DB, test: boolean, date: Date): string | null {
  const day = berlinParts(date).dateStr.replaceAll('-', '');
  const scope = test ? 'demo' : 'production';
  const dailyOrders = db.counters.dailyOrders ??= {};
  const counter = dailyOrders[scope];
  let sequence = counter?.day === day ? counter.sequence : 0;
  if (counter?.day !== day) {
    for (const order of db.orders) {
      if ((order.test === true) !== test || !order.code.startsWith(day + '-')) continue;
      const suffix = order.code.slice(day.length + 1);
      if (/^\d{4}$/.test(suffix)) sequence = Math.max(sequence, Number(suffix));
    }
  }
  if (sequence >= 9999) return null;
  sequence++;
  dailyOrders[scope] = { day, sequence };
  return day + '-' + String(sequence).padStart(4, '0');
}

type Timing = Pick<OrderRec, 'when' | 'promisedAt' | 'promisedMinutes' | 'updatedAt' | 'promiseSetAt'>;

export function orderDueAt(order: Timing): number | null {
  if (order.promisedAt) {
    const date = Date.parse(order.promisedAt);
    if (Number.isFinite(date)) return date;
  }
  if (order.when) return parseBerlinSlot(order.when)?.getTime() ?? null;
  if (order.promisedMinutes) {
    const base = Date.parse(order.promiseSetAt ?? order.updatedAt);
    if (Number.isFinite(base)) return base + order.promisedMinutes * 60_000;
  }
  return null;
}

export type OrderSummary = Pick<OrderRec, 'id' | 'code' | 'mode' | 'status' | 'version' | 'total' | 'createdAt' | 'request' | 'when'> & {
  ort: string | null;
  customer: { name: string };
  dueAt: number | null;
  quantity: number;
};

export function summarizeOrder(order: OrderRec): OrderSummary {
  return {
    id: order.id, code: order.code, mode: order.mode, status: order.status, version: order.version,
    total: order.total, createdAt: order.createdAt, request: order.request, when: order.when,
    ort: order.address?.ort ?? null, customer: { name: order.customer.name },
    dueAt: orderDueAt(order), quantity: order.items.reduce((sum, item) => sum + item.qty, 0),
  };
}

export type OrderCard = OrderSummary & Pick<OrderRec, 'address' | 'items' | 'pay' | 'promisedMinutes' | 'paymentStatus' | 'subtotal' | 'fee' | 'deposit'> & {
  customer: OrderRec['customer'];
};

export function toOrderCard(order: OrderRec, summary = summarizeOrder(order)): OrderCard {
  return { ...summary, customer: order.customer, address: order.address, items: order.items, pay: order.pay,
    promisedMinutes: order.promisedMinutes ?? null, paymentStatus: order.paymentStatus,
    subtotal: order.subtotal, fee: order.fee, deposit: order.deposit };
}

export function prioritizeOrders<T extends OrderSummary>(orders: T[], now: number) {
  function rank(order: OrderSummary) {
    if (order.dueAt !== null && order.dueAt <= now + 15 * 60_000) return 0;
    if (order.status === 'neu' && !order.when) return 1;
    return order.dueAt === null ? 2 : 3;
  }
  return orders.sort((a, b) => rank(a) - rank(b) ||
    (a.dueAt ?? 0) - (b.dueAt ?? 0) || a.createdAt.localeCompare(b.createdAt));
}

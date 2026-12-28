'use client';

import { useState } from 'react';
import { isArchived, nextOrderStep, type OrderCard, type OrderStatus } from '@/lib/admin/order-workflow';
import type { OrderRec, PaymentStatus } from '@/lib/admin/store';
import { splitOrderCode } from '@/lib/order-code';
import { api, eur, fmtDate, STATUS_LABEL } from '../_lib';
import { AdminIcon } from '../_icons';
import styles from './orders.module.css';

export type OrderChange = { status: OrderStatus; promisedMinutes?: number } | { paymentStatus: PaymentStatus } | { promisedMinutes: number };

export const clock = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' });
const DURATIONS = [15, 20, 30, 45];

function timingLabel(order: OrderCard, now: number) {
  if (isArchived(order.status)) return { text: fmtDate(order.createdAt), urgent: false };
  if (order.dueAt !== null) {
    const urgent = order.dueAt <= now;
    return { text: (urgent ? 'Fällig seit ' : order.when ? 'Vorbestellt · ' : 'Zusage ') +
      (order.when ? fmtDate(new Date(order.dueAt).toISOString()) : clock.format(order.dueAt)), urgent };
  }
  const elapsed = Math.floor((now - Date.parse(order.createdAt)) / 60_000);
  return { text: order.status === 'neu'
    ? (elapsed < 1 ? 'Gerade eingegangen' : `Wartet seit ${elapsed} Min.`) : fmtDate(order.createdAt), urgent: false };
}

export function Ticket({ order, now, saving, error, onSave }: {
  order: OrderCard;
  now: number;
  saving: boolean;
  error?: string;
  onSave: (change: OrderChange) => Promise<boolean>;
}) {
  const [confirm, setConfirm] = useState(false);
  const [history, setHistory] = useState<OrderRec['history'] | null>(null);
  const [historyError, setHistoryError] = useState(false);
  const step = nextOrderStep(order);
  const number = splitOrderCode(order.code);
  const paid = order.paymentStatus === 'bezahlt';
  const online = order.pay === 'Online';
  const paymentLabel = order.paymentStatus === 'erstattet' ? 'Erstattet' : order.paymentStatus === 'teilweise_erstattet' ? 'Teilweise erstattet' : paid ? 'Bezahlt' : order.status === 'storniert' ? 'Nicht fällig' :
    order.paymentStatus === 'offen' ? 'Offen' : 'Nicht erfasst';
  const timing = timingLabel(order, now);
  const statusText = ({ bereit: 'Abholbereit', unterwegs: 'Fahrer unterwegs',
    abgeschlossen: order.mode === 'Lieferung' ? 'Geliefert' : 'Abgeholt' } as Record<string, string>)[order.status] ?? STATUS_LABEL[order.status];

  async function loadHistory() {
    try {
      const result = await api<{ order: OrderRec }>('/api/orders/' + encodeURIComponent(order.id));
      setHistory(result.order.history);
      setHistoryError(false);
    } catch { setHistoryError(true); }
  }

  return (
    <article id={'ticket-' + order.id} className={styles.ticket} tabIndex={-1} aria-labelledby={'title-' + order.id} aria-busy={saving}>
      <header className={styles.ticketHeader}>
        <div className={styles.ticketTop}>
          <h3 id={'title-' + order.id} aria-label={'#' + order.code}>
            {number.prefix && <small className={styles.orderDate}>{number.prefix}</small>}{number.number}
          </h3>
          <div className={styles.tags}>
            <span className={styles.mode} data-mode={order.mode}>
              <AdminIcon name={order.mode === 'Lieferung' ? 'truck' : 'store'} size={14} />
              {order.request && order.status === 'neu' ? 'Lieferanfrage' : order.mode}
            </span>
            {(order.status === 'bereit' || order.status === 'unterwegs' || isArchived(order.status)) &&
              <span className={styles.ticketStatus}>{statusText}</span>}
          </div>
        </div>
        <p className={styles.timing} data-urgent={timing.urgent}>
          {timing.text}{order.when && order.promisedMinutes && !isArchived(order.status) ? ' · ' + order.promisedMinutes + ' Min.' : ''}
        </p>
      </header>

      <div className={styles.ticketBody}>
        <div className={styles.customer}>
          <strong>{order.customer.name}</strong>
          {order.customer.phone && <a href={'tel:' + order.customer.phone.replace(/[^+\d]/g, '')}>{order.customer.phone}</a>}
          {order.address && <address>{order.address.street} {order.address.hnr} · {order.address.plz} {order.address.ort}</address>}
        </div>

        <ul className={styles.items} aria-label="Artikel">
          {order.items.map((item, index) => (
            <li key={item.pid + ':' + index}>
              <span className={styles.qty}>{item.qty}×</span>
              <div>
                <strong>{item.name}</strong>
                {item.selections.length > 0 && <p className={styles.options}>{item.selections.map(({ group, label }) => group + ': ' + label).join(' · ')}</p>}
                {item.note && <p className={styles.note}>{item.note}</p>}
              </div>
              <div className={styles.itemPrice}>
                <strong>{eur(item.total)}</strong>
                {item.qty > 1 && <small>{eur(item.unitPrice)} / Stk.</small>}
              </div>
            </li>
          ))}
        </ul>
        {order.customer.note && <p className={styles.note}><strong>Hinweis</strong> {order.customer.note}</p>}

        <div className={styles.invoice}>
          <dl className={styles.costs} aria-label="Kostenübersicht">
            <div><dt>Warenwert</dt><dd>{eur(order.subtotal)}</dd></div>
            {(order.fee > 0 || order.mode === 'Lieferung') && <div><dt>Liefergebühr</dt><dd>{eur(order.fee)}</dd></div>}
            {order.deposit > 0 && <div><dt>Pfand</dt><dd>{eur(order.deposit)}</dd></div>}
            <div className={styles.grandTotal}><dt>Gesamt</dt><dd>{eur(order.total)}</dd></div>
          </dl>
          <div className={styles.payment}>
            <div className={styles.paymentInfo}>
              <span>{order.pay === 'Bar' ? 'Barzahlung' : order.pay || 'Zahlungsart nicht erfasst'}</span>
              <span className={styles.paymentStatus} data-paid={paid}>{paymentLabel}</span>
            </div>
            {!online && order.status !== 'storniert' && <button className={styles.paymentAction} type="button" disabled={saving}
              onClick={() => void onSave({ paymentStatus: paid ? 'offen' : 'bezahlt' })}>
              {paid ? 'Zahlung als offen markieren' : 'Als bezahlt markieren'}
            </button>}
          </div>
        </div>
      </div>

      <div className={styles.ticketFooter}>
        {error && <p role="alert" className={styles.urgent}>{error}</p>}
        {step && <div className={styles.actions}>
          {order.status === 'neu' && !order.when ? (
            <div className={styles.presets} role="group" aria-label="Annehmen und Dauer wählen">
              {DURATIONS.map((minutes) => (
                <button key={minutes} type="button" disabled={saving} aria-label={`Mit ${minutes} Minuten annehmen`}
                  onClick={() => void onSave({ status: step.status, promisedMinutes: minutes })}>{minutes} Min</button>
              ))}
            </div>
          ) : (
            <button type="button" className={styles.primary} disabled={saving}
              onClick={() => void onSave({ status: step.status })}>{order.status === 'neu' && order.when ? 'Zum Wunschtermin annehmen' : step.label}</button>
          )}
        </div>}

        <div className={styles.secondary}>
          {order.status === 'in_bearbeitung' && <details>
            <summary>Zeit ändern</summary>
            <div className={styles.presets} role="group" aria-label="Neue Dauer ab jetzt">
              {DURATIONS.map((minutes) => <button key={minutes} type="button" disabled={saving}
                onClick={() => void onSave({ promisedMinutes: minutes })}>{minutes} Min</button>)}
            </div>
          </details>}
          {step && online && <span>Storno per Erstattung in Stripe</span>}
          {step && !online && <button type="button" disabled={saving} aria-expanded={confirm} onClick={() => setConfirm(!confirm)}>{order.status === 'neu' ? 'Ablehnen' : 'Stornieren'}</button>}
          {!step && <details onToggle={(event) => {
            if (event.currentTarget.open && history === null) void loadHistory();
          }}>
            <summary>Verlauf</summary>
            {historyError ? <p>Verlauf konnte nicht geladen werden.</p> : history ? (
              <ol>{[...history].reverse().map((entry, index) => (
                <li key={entry.ts + ':' + index}>{fmtDate(entry.ts)} · {STATUS_LABEL[entry.to] || entry.to} · {entry.by}</li>
              ))}</ol>
            ) : <p>Verlauf wird geladen …</p>}
          </details>}
        </div>
        {confirm && <div className={styles.confirm}>
          <span>{order.status === 'neu' ? 'Bestellung ablehnen?' : 'Bestellung stornieren?'}</span>
          <button type="button" disabled={saving} onClick={async () => {
            if (await onSave({ status: 'storniert' })) setConfirm(false);
          }}>{order.status === 'neu' ? 'Ja, ablehnen' : 'Ja, stornieren'}</button>
          <button type="button" disabled={saving} onClick={() => setConfirm(false)}>Zurück</button>
        </div>}
      </div>
    </article>
  );
}

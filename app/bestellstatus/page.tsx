'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import styles from '../components/PublicOrderPage.module.css';

const statuses: Record<string, string> = {
  neu: 'Eingegangen', in_bearbeitung: 'In Zubereitung', bereit: 'Abholbereit', unterwegs: 'Fahrer unterwegs',
  abgeschlossen: 'Abgeschlossen', storniert: 'Storniert', zahlung_ausstehend: 'Zahlung ausstehend',
  zahlung_abgebrochen: 'Zahlung abgelaufen',
};

const payments: Record<string, string> = {
  offen: 'Offen', bezahlt: 'Bezahlt', teilweise_erstattet: 'Teilweise erstattet', erstattet: 'Erstattet',
};

interface Tracking {
  code: string;
  status: string;
  mode: string;
  pay: string;
  paymentStatus: string;
  promisedAt: string | null;
  total: number;
}

export default function TrackingPage() {
  const [order, setOrder] = useState<Tracking | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const token = window.location.hash.slice(1);
    const controller = new AbortController();
    async function update() {
      if (!/^[a-f0-9]{64}$/.test(token)) {
        setError('Öffne bitte den vollständigen Link zu deiner Bestellung.');
        return;
      }
      try {
        const response = await fetch('/api/orders/tracking', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token }), signal: controller.signal,
        });
        if (response.status === 404) {
          setOrder(null);
          setError('Der Bestelllink ist ungültig oder abgelaufen.');
          return;
        }
        if (!response.ok) throw new Error();
        setOrder(await response.json());
        setError('');
      } catch {
        if (!controller.signal.aborted) setError('Der Status kann gerade nicht aktualisiert werden.');
      }
    }
    void update();
    const timer = setInterval(() => { if (!document.hidden) void update(); }, 15_000);
    return () => { controller.abort(); clearInterval(timer); };
  }, []);
  return <main className={styles.main}>
    <Link href="/" className={styles.home}>← Zur Speisekarte</Link>
    <div className={styles.panel}>
      <h1>Bestellstatus</h1>
      {error && <p role="status">{error}</p>}
      {!order && !error && <p role="status">Status wird geladen …</p>}
      {order && <>
        <p>Bestellung #{order.code} · {order.mode}</p>
        <h2 aria-live="polite">{statuses[order.status] ?? 'Status wird geprüft'}</h2>
        <dl>
          {order.promisedAt && ['neu', 'in_bearbeitung', 'bereit', 'unterwegs'].includes(order.status) && <div>
            <dt>Voraussichtlich</dt>
            <dd>{new Date(order.promisedAt).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'medium', timeStyle: 'short' })} Uhr</dd>
          </div>}
          <div><dt>Zahlung</dt><dd>{order.pay} · {payments[order.paymentStatus]}</dd></div>
          <div><dt>Gesamtbetrag</dt><dd>{(order.total / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' })}</dd></div>
        </dl>
      </>}
      <p>Fragen? <a href="tel:+4952716949020">05271 / 6949020</a></p>
    </div>
  </main>;
}

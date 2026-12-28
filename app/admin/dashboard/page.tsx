'use client';
import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { useSession, api, eur, fmtDate, STATUS_LABEL } from '../_lib';

interface Order { id: string; code: string; mode: string; status: string; total: number; createdAt: string; customer: { name: string } }

export default function DashboardPage() {
  const { user, csrf, loading } = useSession();
  const [orders, setOrders] = useState<Order[]>([]);
  const [counts, setCounts] = useState({ neu: 0, laufend: 0, abgeschlossen: 0, revenue: 0 });
  const [config, setConfig] = useState<any>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [updatedAt, setUpdatedAt] = useState('');

  const load = useCallback(async () => {
    const ordersPromise = api('/api/orders').then((o) => { setOrders(o.orders || []); setCounts(o.counts); });
    const configPromise = fetch('/api/public/config').then((r) => r.json()).then((c) => setConfig(c));
    try { await Promise.allSettled([ordersPromise, configPromise]); setUpdatedAt(new Date().toISOString()); }
    catch (e: any) { setErr(e.message); }
  }, []);

  useEffect(() => { if (!loading && user) { load(); const iv = setInterval(load, 30000); return () => clearInterval(iv); } }, [loading, user, load]);

  async function toggleMode(mode: 'pickup' | 'delivery', action: 'on' | 'off' | 'open') {
    try {
      const r = await api('/api/admin/modes', { method: 'POST', csrf, body: { mode, action } });
      const label = mode === 'delivery' ? 'Lieferung' : 'Abholung';
      setMsg(action === 'off' ? `${label} deaktiviert bis ${r.nextOpening ? fmtDate(r.nextOpening) : '–'}`
        : action === 'open' ? `${label} außerplanmäßig geöffnet bis ${r.nextOpening ? fmtDate(r.nextOpening) : '–'}`
        : 'Wieder aktiviert');
      load();
    } catch (e: any) { setErr(e.message); }
  }

  if (loading || !user) return <div className="adm-loading">Lädt …</div>;
  const today = new Date().toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin' });


  return (
    <div className="adm-page adm-dashboard">
      <div className="adm-banner">
        <div>
          <p>Bestellübersicht · {today}</p>
          <h1>Übersicht</h1>
          <Link className="adm-btn gold" href="/admin/orders">Zu den Bestellungen <span aria-hidden="true">→</span></Link>
        </div>
      </div>
      {msg && <p className="adm-ok" role="status">{msg}</p>}
      {err && <p className="adm-err" role="alert">{err}</p>}

      <dl className="adm-stats">
        <div className="adm-stat adm-stat-priority"><dt>Neue Bestellungen</dt><dd>{updatedAt ? counts.neu : '–'}</dd></div>
        <div className="adm-stat"><dt>Laufende Bestellungen</dt><dd>{updatedAt ? counts.laufend : '–'}</dd></div>
        <div className="adm-stat"><dt>Abgeschlossen gesamt</dt><dd>{updatedAt ? counts.abgeschlossen : '–'}</dd></div>
        <div className="adm-stat"><dt>Bestellwert heute</dt><dd>{updatedAt ? eur(counts.revenue) : '–'}</dd></div>
      </dl>

      <div className="adm-dashboard-grid">
        {!user.demo && <section className="adm-card">
          <h2>Abholung &amp; Lieferung</h2>
          {(['pickup', 'delivery'] as const).map((m) => {
            const label = m === 'delivery' ? 'Lieferung' : 'Abholung';
            const enabled = config ? (m === 'delivery' ? config.delivery_enabled : config.pickup_enabled) : null;
            const manualOff = config ? (m === 'delivery' ? config.delivery_manual_off : config.pickup_manual_off) : false;
            const manualOn = config ? (m === 'delivery' ? config.delivery_manual_on : config.pickup_manual_on) : false;
            const manualOnUntil = config ? (m === 'delivery' ? config.delivery_manual_on_until : config.pickup_manual_on_until) : null;
            const next = config ? (m === 'delivery' ? config.delivery_next_opening : config.pickup_next_opening) : null;
            return (
              <div className="adm-mode" key={m}>
                <div>
                  <b>{label}</b>
                  <span className={'adm-mode-status ' + (enabled ? 'ok' : '')}>
                    <span className="adm-dot" aria-hidden="true" />
                    {enabled === null ? 'Status lädt' : manualOn ? 'Außerplanmäßig geöffnet' : enabled ? 'Aktiv' : manualOff ? 'Pausiert' : 'Geschlossen'}
                  </span>
                  {manualOn && manualOnUntil && <small>Außerplanmäßig geöffnet bis {fmtDate(manualOnUntil)}</small>}
                  {manualOff && next && <small>Wieder aktiv ab {fmtDate(next)}</small>}
                  {!manualOff && !manualOn && !enabled && next && <small>Nächste Öffnung: {fmtDate(next)}</small>}
                </div>
                <div className="adm-row">
                  {manualOn
                    ? <button className="adm-btn" onClick={() => toggleMode(m, 'on')}>Schließen</button>
                    : manualOff
                      ? <button className="adm-btn" onClick={() => toggleMode(m, 'on')}>Wieder aktivieren</button>
                      : enabled
                        ? <button className="adm-btn" disabled={enabled === null} onClick={() => toggleMode(m, 'off')}>Deaktivieren</button>
                        : <button className="adm-btn gold" disabled={enabled === null} onClick={() => toggleMode(m, 'open')}>Außerplanmäßig öffnen</button>}
                </div>
              </div>
            );
          })}
          <p className="adm-fine">Eine manuelle Deaktivierung endet automatisch zur nächsten regulären Öffnung. Kunden sehen die deaktivierte Bestellart im Bestellprozess nicht mehr als verbindliche Auswahl. „Außerplanmäßig öffnen“ schaltet die Bestellart sofort frei – bis zur nächsten regulären Schließzeit.</p>
        </section>}

        <section className="adm-card">
          <div className="adm-card-heading">
            <h2>Neueste Bestellungen</h2>
            {updatedAt && <time dateTime={updatedAt}>Stand {fmtDate(updatedAt)}</time>}
          </div>
          {!updatedAt ? (
            <p className="adm-empty">{err ? 'Bestellungen konnten nicht geladen werden.' : 'Bestellungen werden geladen …'}</p>
          ) : orders.length === 0 ? (
            <p className="adm-empty">Noch keine Bestellungen. Neue Bestellungen erscheinen hier automatisch.</p>
          ) : (
            <ul className="adm-list adm-recent-orders">
              {orders.slice(0, 8).map((o) => (
                <li key={o.id}>
                  <div><Link href="/admin/orders"><b>#{o.code}</b></Link><small>{o.customer.name} · {o.mode}</small></div>
                  <span className={'adm-badge ' + o.status}>{STATUS_LABEL[o.status] || o.status}</span>
                  <div><b>{eur(o.total)}</b><time dateTime={o.createdAt}>{fmtDate(o.createdAt)}</time></div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

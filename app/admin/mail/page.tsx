'use client';

import { useCallback, useEffect, useState } from 'react';
import { api, fmtDate, useSession } from '../_lib';

interface Job {
  id: string;
  kind: string;
  orderCode: string;
  state: 'pending' | 'sent' | 'failed';
  attempts: number;
  createdAt: number;
  sentAt?: number;
}

const labels: Record<string, string> = {
  staff: 'Neue Bestellung für den Betrieb', received: 'Bestelleingang', accepted: 'Annahme', updated: 'Zeitänderung',
  ready: 'Abholbereit', driving: 'Auslieferung', completed: 'Abgeschlossen', rejected: 'Ablehnung',
  cancelled: 'Storno', paid: 'Zahlungsbestätigung', expired: 'Zahlung abgelaufen', refunded: 'Erstattung',
};
const states = { pending: 'Wartet', sent: 'Vom Mailserver angenommen', failed: 'Fehlgeschlagen' };

export default function MailPage() {
  const { user, csrf } = useSession();
  const [data, setData] = useState<{ jobs: Job[]; enabled: boolean } | null>(null);
  const [error, setError] = useState('');
  const [sending, setSending] = useState('');
  const load = useCallback(async () => {
    try { setData(await api('/api/admin/mail')); setError(''); }
    catch (problem) { setError(problem instanceof Error ? problem.message : 'Versandstatus nicht verfügbar.'); }
  }, []);
  useEffect(() => {
    if (!user || user.demo || user.role === 'staff') return;
    const initial = setTimeout(() => void load(), 0);
    const interval = setInterval(() => { if (!document.hidden) void load(); }, 15_000);
    return () => { clearTimeout(initial); clearInterval(interval); };
  }, [user, load]);
  async function retry(id: string) {
    setSending(id);
    try { await api('/api/admin/mail', { method: 'POST', csrf, body: { id } }); await load(); }
    catch (problem) { setError(problem instanceof Error ? problem.message : 'Erneuter Versand nicht verfügbar.'); }
    finally { setSending(''); }
  }
  return <>
    <h1>E-Mail-Versand</h1>
    {error && <p role="alert">{error}</p>}
    {data && !data.enabled && <p>SMTP ist deaktiviert.</p>}
    {data?.jobs.length === 0 && <p>Noch keine Bestellnachrichten erfasst.</p>}
    {user?.demo || user?.role === 'staff' ? <p>Der Versandstatus ist nur für Administratoren sichtbar.</p> : <>
    {!data && !error && <p role="status">Versandstatus lädt …</p>}
    {data && <ul className="mail-jobs">{data.jobs.map((job) => <li key={job.id}>
      <div><strong>{labels[job.kind.replace('order.', '')] ?? 'Bestellnachricht'}</strong>
        <div>#{job.orderCode} · {states[job.state]} · {fmtDate(new Date(job.sentAt ?? job.createdAt).toISOString())}</div>
        <small>{job.attempts} Versandversuche</small></div>
      {data.enabled && job.state === 'failed' && <button type="button" disabled={!!sending} onClick={() => void retry(job.id)}>
        {sending === job.id ? 'Wird eingeplant …' : 'Erneut einplanen'}</button>}
    </li>)}</ul>}</>}
  </>;
}

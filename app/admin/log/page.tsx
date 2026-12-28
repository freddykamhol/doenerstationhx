'use client';
import { useEffect, useState, useCallback } from 'react';
import { useSession, api, fmtDate } from '../_lib';
import { AdminHeading } from '../_ui';

export default function LogPage() {
  const { user, loading } = useSession();
  const [entries, setEntries] = useState<any[]>([]);
  const [chain, setChain] = useState<any>(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [userFilter, setUserFilter] = useState('');
  const [okFilter, setOkFilter] = useState('');

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (q) params.set('q', q);
      if (userFilter) params.set('user', userFilter);
      if (okFilter !== '') params.set('ok', okFilter);
      const d = await api('/api/admin/log?' + params.toString());
      setEntries(d.entries || []);
      setChain(d.chain);
      setError('');
    } catch (e: any) { setError(e.message); }
  }, [q, userFilter, okFilter]);

  useEffect(() => { if (!loading && user && user.role !== 'staff') load(); }, [loading, user, load]);

  if (loading || !user) return <div className="adm-loading">Lädt …</div>;
  if (user.role === 'staff') return <div className="adm-page"><h1>Protokoll</h1><p className="adm-empty">Das Protokoll ist nur für Administratoren und Webmaster.</p></div>;

  return (
    <div className="adm-page">
      <AdminHeading title="Protokoll" description="Anmeldungen und Änderungen nachvollziehen. Einträge bleiben 180 Tage erhalten.">
        <button className="adm-btn" type="button" onClick={load}>Aktualisieren</button>
      </AdminHeading>
      {error && <p className="adm-err" role="alert">{error}</p>}
      <section className="adm-card">
        <div className="adm-card-heading"><h2>Ereignisse</h2>
          {chain && <span className={'adm-badge ' + (chain.ok ? 'abgeschlossen' : 'storniert')}>{chain.ok ? 'Kette intakt' : 'Prüfung fehlgeschlagen bei Eintrag ' + chain.brokenAt}</span>}
        </div>
      <div className="adm-filters">
        <input placeholder="Suche: Aktion, Objekt, Detail …" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Suche" />
        <input placeholder="Nutzer" value={userFilter} onChange={(e) => setUserFilter(e.target.value)} aria-label="Nutzer filtern" />
        <select value={okFilter} onChange={(e) => setOkFilter(e.target.value)} aria-label="Ergebnis filtern">
          <option value="">Alle</option>
          <option value="1">Nur erfolgreich</option>
          <option value="0">Nur Fehler</option>
        </select>
      </div>
        {entries.length === 0 && <p className="adm-empty-state">Keine Einträge gefunden.</p>}
        <ol className="adm-events">
          {entries.map((e, i) => (
            <li key={i}>
              <time dateTime={e.ts}>{fmtDate(e.ts)}</time>
              <div><b>{e.action}</b><p>{e.user}{e.object ? ' · ' + e.object : ''}</p>{e.detail && <p>{e.detail}</p>}</div>
              <span className={'adm-badge ' + (e.ok ? 'abgeschlossen' : 'storniert')}>{e.ok ? 'Erfolgreich' : 'Fehler'}</span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

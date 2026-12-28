'use client';
import { useEffect, useState, useCallback } from 'react';
import { useSession, api } from '../_lib';
import type { DayHours, Mode, SpecialHours, Vacation } from '@/lib/admin/hours';
import { AdminHeading } from '../_ui';

const DAYS = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];

export default function SettingsPage() {
  const { user, csrf, loading } = useSession();
  const [exceptionMode, setExceptionMode] = useState<Mode>('pickup');
  const [exceptionDate, setExceptionDate] = useState('');
  const [vacationFrom, setVacationFrom] = useState('');
  const [vacationTo, setVacationTo] = useState('');
  const [vacationNote, setVacationNote] = useState('');
  const [settings, setSettings] = useState<any>(null);
  const [master, setMaster] = useState('');
  const [newMaster, setNewMaster] = useState('');
  const [currentMaster, setCurrentMaster] = useState('');
  const [needMaster, setNeedMaster] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [testMsg, setTestMsg] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      const d = await api('/api/admin/settings');
      setSettings(d.settings); setNeedMaster(false);
    } catch (e: any) {
      if (e.message.includes('Masterpasswort')) setNeedMaster(true);
      else setErr(e.message);
    }
  }, []);

  useEffect(() => { if (!loading && user) load(); }, [loading, user, load]);

  async function unlock(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api('/api/admin/settings', { method: 'POST', csrf, body: { masterPassword: master } });
      setMaster(''); setNeedMaster(false); load();
    } catch (e: any) { setErr(e.message); }
  }

  async function rotateMaster(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api('/api/admin/settings', { method: 'POST', csrf, body: { masterPassword: currentMaster, newMasterPassword: newMaster } });
      setCurrentMaster(''); setNewMaster(''); setSettings(null); setNeedMaster(true); setErr('');
      setMsg('Masterpasswort geändert. Bitte erneut freigeben.');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Änderung fehlgeschlagen');
    }
  }

  async function save(patch: any, label: string) {
    setErr('');
    try { const d = await api('/api/admin/settings', { method: 'PUT', csrf, body: patch }); setSettings(d.settings); setMsg(label + ' gespeichert'); }
    catch (e: any) { if (e.message.includes('Masterpasswort')) { setSettings(null); setNeedMaster(true); } setErr(e.message); }
  }

  async function test(kind: string, body: any) {
    try {
      const d = await api('/api/admin/integrations', { method: 'POST', csrf, body: { kind, ...body } });
      setTestMsg((m) => ({ ...m, [kind]: d.message || 'OK' }));
    } catch (e: any) { setTestMsg((m) => ({ ...m, [kind]: 'Fehler: ' + e.message })); }
  }

  if (loading || !user) return <div className="adm-loading">Lädt …</div>;
  if (user.role !== 'webmaster') return <div className="adm-page"><h1>Einstellungen</h1><p className="adm-empty">Dieser Bereich ist nur für Webmaster zugänglich.</p></div>;

  if (needMaster || !settings) {
    return (
      <div className="adm-page">
        <AdminHeading title="Einstellungen" description="Öffnungszeiten, Bestelloptionen und Verbindungen verwalten." />
        <form className="adm-card adm-form adm-unlock" onSubmit={unlock}>
          <div><h2>Einstellungen entsperren</h2><p className="adm-fine">Die Freigabe gilt für 10 Minuten.</p></div>
          {msg && <p className="adm-ok" role="status">{msg}</p>}
          <label>Masterpasswort<input type="password" value={master} onChange={(e) => setMaster(e.target.value)} required maxLength={256} autoComplete="current-password" /></label>
          {err && <p className="adm-err" role="alert">{err}</p>}
          <button className="adm-btn gold" type="submit">Freigeben</button>
        </form>
      </div>
    );
  }

  const s = settings;
  const specialHours: Record<Mode, SpecialHours> = s.specialHours ?? { pickup: {}, delivery: {} };
  const vacations: Vacation[] = s.vacations ?? [];
  const setVacations = (next: Vacation[]) => setSettings({ ...s, vacations: next });
  const addVacation = (event: React.FormEvent) => {
    event.preventDefault();
    if (!vacationFrom || !vacationTo || vacationFrom > vacationTo) return;
    setVacations([...vacations, { from: vacationFrom, to: vacationTo, ...(vacationNote.trim() ? { note: vacationNote.trim() } : {}) }].sort((a, b) => a.from.localeCompare(b.from)));
    setVacationFrom(''); setVacationTo(''); setVacationNote('');
  };
  const setException = (mode: Mode, date: string, value: DayHours | undefined) => {
    const next = { ...specialHours[mode] };
    if (value === undefined) delete next[date];
    else next[date] = value;
    setSettings({ ...s, specialHours: { ...specialHours, [mode]: next } });
  };
  return (
    <div className="adm-page">
      <AdminHeading title="Einstellungen" description="Öffnungszeiten, Bestelloptionen und Verbindungen verwalten." />
      <nav className="adm-section-links" aria-label="Einstellungsbereiche">
        <a href="#adm-hours">Öffnungszeiten</a><a href="#adm-general">Bestelloptionen</a>
        <a href="#adm-stripe">Stripe</a>
        <a href="#adm-telegram">Telegram</a><a href="#adm-smtp">E-Mail</a><a href="#adm-db">MariaDB</a>
      </nav>
      {msg && <p className="adm-ok" role="status">{msg}</p>}
      {err && <p className="adm-err" role="alert">{err}</p>}

      <section className="adm-card adm-settings-card" id="adm-hours">
        <h2>Öffnungszeiten</h2>
        <div className="adm-schedule-grid">
        {(['pickup', 'delivery'] as const).map((m) => (
          <div key={m} className="adm-hours">
            <h3>{m === 'delivery' ? 'Lieferung' : 'Abholung'}</h3>
            {DAYS.map((day, d) => {
              const h = s.hours[m][d];
              return (
                <div className="adm-day" key={d}>
                  <span>{day}</span>
                  <label className="check"><input type="checkbox" checked={!!h} onChange={(e) => {
                    const hours = JSON.parse(JSON.stringify(s.hours));
                    hours[m][d] = e.target.checked ? { open: '11:30', close: '21:00' } : null;
                    setSettings({ ...s, hours });
                  }} /> Geöffnet</label>
                  {h && (
                    <>
                      <input type="time" value={h.open} onChange={(e) => setSettings({ ...s, hours: { ...s.hours, [m]: { ...s.hours[m], [d]: { ...h, open: e.target.value } } } })} aria-label={day + ' ab'} />
                      <input type="time" value={h.close} onChange={(e) => setSettings({ ...s, hours: { ...s.hours, [m]: { ...s.hours[m], [d]: { ...h, close: e.target.value } } } })} aria-label={day + ' bis'} />
                    </>
                  )}
                </div>
              );
            })}
          </div>
        ))}
        </div>
        <h3>Sonderöffnungszeiten</h3>
        <p className="adm-fine">Für Feiertage oder abweichende Öffnungszeiten. Diese Einträge haben am jeweiligen Datum Vorrang vor den Wochenzeiten.</p>
        <form className="adm-form grid" onSubmit={(event) => {
          event.preventDefault();
          if (!Object.hasOwn(specialHours[exceptionMode], exceptionDate)) setException(exceptionMode, exceptionDate, null);
          setExceptionDate('');
        }}>
          <label>Bestellart<select value={exceptionMode} onChange={(event) => setExceptionMode(event.target.value === 'delivery' ? 'delivery' : 'pickup')}>
            <option value="pickup">Abholung</option><option value="delivery">Lieferung</option>
          </select></label>
          <label>Datum<input type="date" required value={exceptionDate} onChange={(event) => setExceptionDate(event.target.value)} /></label>
          <button type="submit" className="adm-btn">Datum hinzufügen</button>
        </form>
        {(['pickup', 'delivery'] as const).flatMap((mode) => Object.entries(specialHours[mode]).sort(([a], [b]) => a.localeCompare(b))
          .map(([date, hours]) => <div className="adm-day" key={mode + date}>
            <span>{date} · {mode === 'pickup' ? 'Abholung' : 'Lieferung'}</span>
            <label className="check"><input type="checkbox" checked={!!hours} onChange={(event) => setException(mode, date,
              event.target.checked ? { open: '12:00', close: '20:00' } : null)} /> Geöffnet</label>
            {hours && <>
              <input type="time" aria-label="Sonderöffnung ab" value={hours.open} onChange={(event) => setException(mode, date, { ...hours, open: event.target.value })} />
              <input type="time" aria-label="Sonderöffnung bis" value={hours.close} onChange={(event) => setException(mode, date, { ...hours, close: event.target.value })} />
            </>}
            <button type="button" className="adm-btn" onClick={() => setException(mode, date, undefined)}>Entfernen</button>
          </div>))}
        <h3>Urlaubszeiträume</h3>
        <p className="adm-fine">In Urlaubszeiträumen ist der Shop geschlossen – für Abholung und Lieferung. Ein expliziter Eintrag bei den Sonderöffnungszeiten hat am jeweiligen Datum Vorrang.</p>
        <form className="adm-form grid" onSubmit={addVacation}>
          <label>Von<input type="date" required value={vacationFrom} onChange={(event) => setVacationFrom(event.target.value)} /></label>
          <label>Bis<input type="date" required value={vacationTo} onChange={(event) => setVacationTo(event.target.value)} /></label>
          <label>Hinweis (optional)<input type="text" maxLength={120} value={vacationNote} placeholder="z. B. Betriebsurlaub" onChange={(event) => setVacationNote(event.target.value)} /></label>
          <button type="submit" className="adm-btn">Zeitraum hinzufügen</button>
        </form>
        {vacations.map((v, i) => (
          <div className="adm-day" key={v.from + '-' + v.to + '-' + i}>
            <span>{v.from} bis {v.to}{v.note ? ' · ' + v.note : ''}</span>
            <button type="button" className="adm-btn" onClick={() => setVacations(vacations.filter((_, j) => j !== i))}>Entfernen</button>
          </div>
        ))}
        <button className="adm-btn gold" onClick={() => save({ hours: s.hours, specialHours, vacations }, 'Öffnungszeiten')}>Öffnungszeiten speichern</button>
      </section>

      <section className="adm-card adm-settings-card" id="adm-general">
        <h2>Bestelloptionen</h2>
        <div className="adm-form grid">
          <label className="check"><input type="checkbox" checked={s.acceptingOrders} onChange={(e) => setSettings({ ...s, acceptingOrders: e.target.checked })} /> Bestellungen annehmen</label>
          <label className="check"><input type="checkbox" checked={s.onlineOrders} onChange={(e) => setSettings({ ...s, onlineOrders: e.target.checked })} /> Online-Bestellungen aktiv</label>
          <label className="check"><input type="checkbox" checked={s.requestEnabled} onChange={(e) => setSettings({ ...s, requestEnabled: e.target.checked })} /> Lieferanfragen unter Mindestwert</label>
          <label className="check"><input type="checkbox" checked={s.demoEnabled} onChange={(e) => setSettings({ ...s, demoEnabled: e.target.checked })} /> Demo-Zugang (demo / demo123)</label>
          <label className="check"><input type="checkbox" checked={s.allowPrivateHosts} onChange={(e) => setSettings({ ...s, allowPrivateHosts: e.target.checked })} /> Private Hosts für Schnittstellen erlauben</label>
        </div>
        <button className="adm-btn gold" onClick={() => save({ acceptingOrders: s.acceptingOrders, onlineOrders: s.onlineOrders, requestEnabled: s.requestEnabled, demoEnabled: s.demoEnabled, allowPrivateHosts: s.allowPrivateHosts }, 'Allgemein')}>Speichern</button>
      </section>

      <section className="adm-card adm-settings-card" id="adm-stripe">
        <h2>Stripe (Online-Zahlung)</h2>
        <div className="adm-form grid">
          <label className="check"><input type="checkbox" disabled={!s.stripe?.ready} checked={!!s.stripe?.enabled} onChange={(e) => setSettings({ ...s, stripe: { ...s.stripe, enabled: e.target.checked } })} /> Online-Zahlung aktiv</label>
          <label>Secret Key (leer lassen = behalten)<input type="password" value={s.stripe?.secretKey || ''} placeholder={s.stripe?.hasSecret ? '•••••••• gespeichert' : 'sk_test_… oder rk_test_…'} onChange={(e) => setSettings({ ...s, stripe: { ...s.stripe, secretKey: e.target.value } })} /></label>
          <label>Publishable Key (leer lassen = behalten)<input type="text" value={s.stripe?.publishableKey || ''} placeholder={s.stripe?.hasPublishable ? '•••••••• gespeichert' : 'pk_test_…'} onChange={(e) => setSettings({ ...s, stripe: { ...s.stripe, publishableKey: e.target.value } })} /></label>
        </div>
        <div className="adm-row">
          <button className="adm-btn gold" onClick={() => save({ stripe: s.stripe }, 'Stripe')}>Speichern</button>
        </div>
        <p className="adm-fine">Die Zahlung erfolgt direkt auf der Bestellseite mit Stripe Elements (Karte). Aktiv sobald Secret Key, Publishable Key und Webhook-Geheimnis (<code>STRIPE_WEBHOOK_SECRET</code>) gesetzt sind. Webhook-Events: <code>payment_intent.succeeded</code>, <code>payment_intent.payment_failed</code>, <code>charge.refunded</code>.</p>
        {s.stripeEnv && (!s.stripeEnv.mode || !s.stripeEnv.origin || !s.stripeEnv.webhook) && (
          <p className="adm-fine" role="status">Noch fehlend in der Serverumgebung:{!s.stripeEnv.mode ? ' STRIPE_MODE (test oder live)' : ''}{!s.stripeEnv.origin ? ' ADMIN_ORIGIN' : ''}{!s.stripeEnv.webhook ? ' STRIPE_WEBHOOK_SECRET' : ''}</p>
        )}
      </section>

      <section className="adm-card adm-settings-card" id="adm-telegram">
        <h2>Telegram</h2>
        <div className="adm-form grid">
          <label className="check"><input type="checkbox" checked={s.telegram.enabled} onChange={(e) => setSettings({ ...s, telegram: { ...s.telegram, enabled: e.target.checked } })} /> Aktiv</label>
          <label>Bot-Token (leer lassen = behalten)<input type="password" value={s.telegram.botToken || ''} placeholder={s.telegram.hasToken ? '•••••••• gespeichert' : '123456:ABC…'} onChange={(e) => setSettings({ ...s, telegram: { ...s.telegram, botToken: e.target.value } })} /></label>
          <label>Chat-ID (Standard)<input value={s.telegram.chatId} onChange={(e) => setSettings({ ...s, telegram: { ...s.telegram, chatId: e.target.value } })} /></label>
          <h3 style={{ marginTop: 16 }}>Chat: Bestellungen &amp; Überwachung</h3>
          <label className="check"><input type="checkbox" checked={!!s.telegram.chats?.orders.enabled} onChange={(e) => setSettings({ ...s, telegram: { ...s.telegram, chats: { ...s.telegram.chats, orders: { ...s.telegram.chats?.orders, enabled: e.target.checked } } } })} /> Aktiv</label>
          <label>Chat-ID<input value={s.telegram.chats?.orders.chatId || ''} placeholder="z. B. -1001234567890" onChange={(e) => setSettings({ ...s, telegram: { ...s.telegram, chats: { ...s.telegram.chats, orders: { ...s.telegram.chats?.orders, chatId: e.target.value } } } })} /></label>
          <h3 style={{ marginTop: 16 }}>Chat: Fahrer / Lieferanten</h3>
          <label className="check"><input type="checkbox" checked={!!s.telegram.chats?.driver.enabled} onChange={(e) => setSettings({ ...s, telegram: { ...s.telegram, chats: { ...s.telegram.chats, driver: { ...s.telegram.chats?.driver, enabled: e.target.checked } } } })} /> Aktiv</label>
          <label>Chat-ID<input value={s.telegram.chats?.driver.chatId || ''} placeholder="z. B. -1001234567890" onChange={(e) => setSettings({ ...s, telegram: { ...s.telegram, chats: { ...s.telegram.chats, driver: { ...s.telegram.chats?.driver, chatId: e.target.value } } } })} /></label>
          <p className="adm-fine">Der Fahrer-Chat erhält bei „Unterwegs“ die Bestellnummer und einen Link zur angemeldeten Bestellzentrale.</p>
        </div>
        <div className="adm-row">
          <button className="adm-btn gold" onClick={() => save({ telegram: s.telegram }, 'Telegram')}>Speichern</button>
          <button className="adm-btn" onClick={() => test('telegram', { botToken: s.telegram.botToken || undefined, chatId: s.telegram.chatId })}>Testnachricht senden</button>
        </div>
        {testMsg.telegram && <p className="adm-fine">{testMsg.telegram}</p>}
      </section>

      <section className="adm-card adm-settings-card" id="adm-smtp">
        <h2>E-Mail (SMTP)</h2>
        <div className="adm-form grid">
          <label className="check"><input type="checkbox" checked={s.smtp.enabled} onChange={(e) => setSettings({ ...s, smtp: { ...s.smtp, enabled: e.target.checked } })} /> Aktiv</label>
          <label>Host<input value={s.smtp.host} onChange={(e) => setSettings({ ...s, smtp: { ...s.smtp, host: e.target.value } })} /></label>
          <label>Port<input type="number" value={s.smtp.port} onChange={(e) => setSettings({ ...s, smtp: { ...s.smtp, port: +e.target.value } })} /></label>
          <label className="check"><input type="checkbox" checked={s.smtp.secure} onChange={(e) => setSettings({ ...s, smtp: { ...s.smtp, secure: e.target.checked } })} /> SSL/TLS (Port 465)</label>
          <label>Benutzername<input value={s.smtp.user} onChange={(e) => setSettings({ ...s, smtp: { ...s.smtp, user: e.target.value } })} /></label>
          <label>Passwort (leer lassen = behalten)<input type="password" value={s.smtp.pass || ''} placeholder={s.smtp.hasPass ? '•••••••• gespeichert' : ''} onChange={(e) => setSettings({ ...s, smtp: { ...s.smtp, pass: e.target.value } })} /></label>
          <label>Absender<input value={s.smtp.from} onChange={(e) => setSettings({ ...s, smtp: { ...s.smtp, from: e.target.value } })} /></label>
          <label>Bestell-Empfänger<input value={s.smtp.orderEmail} onChange={(e) => setSettings({ ...s, smtp: { ...s.smtp, orderEmail: e.target.value } })} /></label>
        </div>
        <div className="adm-row">
          <button className="adm-btn gold" onClick={() => save({ smtp: s.smtp }, 'SMTP')}>Speichern</button>
          <button className="adm-btn" onClick={() => test('smtp', { ...s.smtp, to: s.smtp.orderEmail })}>Test-E-Mail senden</button>
        </div>
        {testMsg.smtp && <p className="adm-fine">{testMsg.smtp}</p>}
      </section>

      <section className="adm-card adm-settings-card" id="adm-db">
        <h2>Datenhaltung</h2>
        {s.mariadb.activeStore ? <>
          <p>MariaDB ist als aktiver Datenstore eingerichtet.</p>
          <p className="adm-fine">{s.mariadb.host}:{s.mariadb.port} · {s.mariadb.database}</p>
          <button type="button" className="adm-btn" onClick={() => test('mariadb', {})}>Verbindung prüfen</button>
          {testMsg.mariadb && <p className="adm-fine" role="status">{testMsg.mariadb}</p>}
        </> : <>
          <p>Der Shop speichert seine Daten derzeit lokal.</p>
          <p className="adm-fine">Für die Umstellung hinterlege am Shop-Server <code>ADMIN_STORE=mariadb</code>, die <code>DS_MARIADB_*</code>-Verbindungsdaten und den bestehenden <code>ADMIN_SECRET_KEY</code>. Beim nächsten Start prüft und migriert der Shop seinen Datenbestand.</p>
        </>}
      </section>
      <section className="adm-card adm-settings-card">
        <h2>Masterpasswort ändern</h2>
        <form className="adm-form" onSubmit={rotateMaster}>
          <label>Aktuelles Masterpasswort<input type="password" autoComplete="current-password" maxLength={256} required value={currentMaster} onChange={(e) => setCurrentMaster(e.target.value)} /></label>
          <label>Neues Masterpasswort<input type="password" autoComplete="new-password" minLength={15} maxLength={256} required value={newMaster} onChange={(e) => setNewMaster(e.target.value)} /></label>
          <button type="submit" className="adm-btn gold">Masterpasswort ändern</button>
        </form>
      </section>
    </div>
  );
}

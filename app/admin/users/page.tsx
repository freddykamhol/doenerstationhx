'use client';
import { useEffect, useState, useCallback } from 'react';
import { useSession, api } from '../_lib';
import { AdminHeading, Availability } from '../_ui';

interface AdminUserRec { id: string; username: string; name: string; role: string; active: boolean; demo: boolean; createdAt: string }

export default function UsersPage() {
  const { user, csrf, loading } = useSession();
  const [users, setUsers] = useState<AdminUserRec[]>([]);
  const [form, setForm] = useState({ username: '', name: '', role: 'staff', password: '' });
  const [resetId, setResetId] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [resetPw, setResetPw] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    try { const d = await api('/api/admin/users'); setUsers(d.users || []); } catch (e: any) { setErr(e.message); }
  }, []);
  useEffect(() => { if (!loading && user) load(); }, [loading, user, load]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    try { await api('/api/admin/users', { method: 'POST', csrf, body: form }); setMsg('Nutzer angelegt'); setForm({ username: '', name: '', role: 'staff', password: '' }); load(); }
    catch (e: any) { setErr(e.message); }
  }

  async function patch(id: string, body: any) {
    try { await api('/api/admin/users/' + id, { method: 'PATCH', csrf, body }); setMsg('Gespeichert'); load(); return true; }
    catch (e: any) { setErr(e.message); }
  }

  if (loading || !user) return <div className="adm-loading">Lädt …</div>;
  if (user.role === 'staff') return <div className="adm-page"><h1>Nutzer</h1><p className="adm-empty">Mitarbeiter sehen nur die Bestellabfertigung.</p></div>;

  return (
    <div className="adm-page">
      <AdminHeading title="Nutzerverwaltung" description="Teamkonten anlegen, Rollen zuweisen und Zugänge verwalten.">
        <a className="adm-btn gold" href="#adm-new-user">+ Neuer Nutzer</a>
      </AdminHeading>
      {msg && <p className="adm-ok" role="status">{msg}</p>}
      {err && <p className="adm-err" role="alert">{err}</p>}
      <div className="adm-team-grid">
      <section className="adm-card">
      <div className="adm-card-heading"><h2>Team</h2><span className="adm-badge">{users.length} Konten</span></div>
      <ul className="adm-list adm-team-list">
        {users.map((u) => (
          <li key={u.id}>
            <div className="adm-team-person">
              <span className="adm-avatar" aria-hidden="true">{(u.name || u.username).trim().slice(0, 2).toUpperCase()}</span>
              <div><b>{u.name || u.username}</b><small>@{u.username} · {u.role === 'staff' ? 'Mitarbeiter' : u.role === 'admin' ? 'Administrator' : 'Webmaster'}</small></div>
              <Availability active={u.active} />
            </div>
            {!u.demo && (u.id === user.id || u.role === 'staff' || user.role === 'webmaster') && <span className="adm-row">
              {u.id !== user.id && <button className="adm-btn sm" onClick={() => patch(u.id, { active: !u.active })}>{u.active ? 'Deaktivieren' : 'Aktivieren'}</button>}
              {user.role === 'webmaster' && u.id !== user.id && (
                <select value={u.role} onChange={(e) => patch(u.id, { role: e.target.value })} aria-label="Rolle ändern">
                  <option value="staff">Mitarbeiter</option>
                  <option value="admin">Administrator</option>
                  <option value="webmaster">Webmaster</option>
                </select>
              )}
              <button className="adm-btn sm" onClick={() => setResetId(u.id)}>Passwort zurücksetzen</button>
            </span>}
          </li>
        ))}
      </ul>
      </section>
      <div>
      {resetId && (
        <form className="adm-card adm-form" onSubmit={async (e) => { e.preventDefault(); if (await patch(resetId, { password: resetPw, currentPassword })) { setResetId(''); setResetPw(''); setCurrentPassword(''); } }}>
          <h2>Passwort zurücksetzen</h2>
          {resetId === user.id && <label>Aktuelles Passwort<input type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} required /></label>}
          <label>Neues Passwort (mind. 15 Zeichen)<input type="password" value={resetPw} onChange={(e) => setResetPw(e.target.value)} required minLength={15} maxLength={256} autoComplete="new-password" /></label>
          <div className="adm-row"><button className="adm-btn gold" type="submit">Passwort speichern</button><button type="button" className="adm-btn" onClick={() => { setResetId(''); setResetPw(''); }}>Abbrechen</button></div>
        </form>
      )}

      <form className="adm-card adm-form" id="adm-new-user" onSubmit={create}>
        <h2>Neuer Nutzer</h2>
        <label>Benutzername<input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} required /></label>
        <label>Anzeigename<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
        <label>Rolle
          <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
            <option value="staff">Mitarbeiter</option>
            {user.role === 'webmaster' && <option value="admin">Administrator</option>}
            {user.role === 'webmaster' && <option value="webmaster">Webmaster</option>}
          </select>
        </label>
        <label>Passwort<input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required minLength={15} maxLength={256} autoComplete="new-password" /></label>
        <button className="adm-btn gold" type="submit">Nutzer anlegen</button>
      </form>
      </div>
      </div>
      <p className="adm-fine">Mitarbeiter: nur Bestellabfertigung. Administratoren: Katalog, Zonen, Mitarbeiterkonten. Privilegierte Konten verwalten Webmaster nach Freigabe unter Einstellungen.</p>
    </div>
  );
}

'use client';
import { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';

export default function LoginPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Anmeldung fehlgeschlagen');
      window.location.replace('/admin/dashboard');
    } catch (err: any) {
      setError(err.message);
    } finally { setBusy(false); }
  }

  return (
    <div className="adm-login">
      <div className="adm-login-visual">
        <Image src="/img/logo.webp" alt="Döner Station" width={110} height={78} />
        <Image className="adm-login-food" src="/img/hero-kebab.webp" alt="" width={1328} height={724} sizes="(max-width: 640px) 210px, 45vw" />
      </div>
      <form className="adm-login-card" onSubmit={submit}>
        <div className="adm-login-heading">
          <h1>Anmelden</h1>
          <p>Zur Verwaltung der Döner Station.</p>
        </div>
        <label>Benutzername
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required />
        </label>
        <label>Passwort
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" maxLength={256} required />
        </label>
        {error && <p className="adm-err" role="alert">{error}</p>}
        <button className="adm-btn gold" type="submit" disabled={busy}>{busy ? 'Anmelden …' : 'Anmelden'}</button>
        <Link className="adm-login-back" href="/">← Zur Website</Link>
      </form>
    </div>
  );
}

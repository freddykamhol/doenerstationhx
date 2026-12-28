'use client';

import { useState } from 'react';
import Link from 'next/link';
import styles from '../components/PublicOrderPage.module.css';

export default function ConfirmEmailPage() {
  const [state, setState] = useState<'idle' | 'pending' | 'complete'>('idle');
  const [error, setError] = useState('');
  async function confirm() {
    setState('pending');
    setError('');
    try {
      const token = window.location.hash.slice(1);
      if (!/^[a-f0-9]{64}$/.test(token)) throw new Error('Der Bestätigungslink ist unvollständig.');
      const response = await fetch('/api/orders/confirm-email', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }),
      });
      if (!response.ok) throw new Error(response.status === 404 ? 'Der Link ist abgelaufen oder wurde bereits verwendet.' : 'Die Bestätigung konnte gerade nicht abgeschlossen werden.');
      history.replaceState(null, '', location.pathname);
      setState('complete');
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Bitte versuche es erneut.');
      setState('idle');
    }
  }
  return <main className={styles.main}>
    <Link href="/" className={styles.home}>← Zur Speisekarte</Link>
    <div className={styles.panel}>
      <h1>E-Mail-Adresse bestätigen</h1>
      {state === 'complete' ? <p role="status">E-Mail-Adresse bestätigt. Schließe deine Bestellung im ursprünglichen Bestelltab ab. Falls du den Link dort geöffnet hast, nutze „Zurück zur Bestellung“.</p> :
        <button type="button" disabled={state === 'pending'} onClick={confirm}>{state === 'pending' ? 'Wird bestätigt …' : 'E-Mail-Adresse bestätigen'}</button>}
      {error && <p role="alert">{error}</p>}
      {state === 'complete' && <Link href="/?email=confirmed">Zurück zur Bestellung</Link>}
    </div>
  </main>;
}

'use client';
import { useEffect, useState, useCallback } from 'react';

export interface AdminUser { id: string; username: string; name: string; role: string; demo: boolean }

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: any; csrf?: string; headers?: Record<string, string>; signal?: AbortSignal } = {}): Promise<T> {
  const res = await fetch(path, {
    method: opts.method || 'GET',
    signal: opts.signal,
    headers: { 'Content-Type': 'application/json', ...opts.headers, ...(opts.csrf ? { 'x-csrf-token': opts.csrf } : {}) },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error || `Fehler ${res.status}`);
  return data;
}

export function useSession() {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [csrf, setCsrf] = useState('');
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/auth/me');
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.user) { setUser(d.user); setCsrf(d.csrf || ''); }
      else { setUser(null); setCsrf(''); }
    } catch { setUser(null); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);
  return { user, csrf, loading, reload: load };
}

export function eur(c: number): string {
  return (c / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
}

export function fmtDate(iso: string): string {
  if (!iso) return '–';
  try { return new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' }); }
  catch { return iso; }
}

export const STATUS_LABEL: Record<string, string> = {
  neu: 'Neu', in_bearbeitung: 'In Bearbeitung', bereit: 'Bereit', unterwegs: 'In Auslieferung',
  abgeschlossen: 'Abgeschlossen', storniert: 'Storniert',
};

export function useToast() {
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const toast = useCallback((m: string) => { setMsg(m); setErr(''); setTimeout(() => setMsg(''), 3000); }, []);
  const fail = useCallback((m: string) => { setErr(m); setMsg(''); setTimeout(() => setErr(''), 5000); }, []);
  return { msg, err, toast, fail };
}

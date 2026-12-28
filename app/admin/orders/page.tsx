'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, api, useSession } from '../_lib';
import { isArchived, prioritizeOrders, toOrderCard, type OrderCard } from '@/lib/admin/order-workflow';
import type { OrderRec } from '@/lib/admin/store';
import { clock, Ticket, type OrderChange } from './OrderCard';
import styles from './orders.module.css';

const LANES = [
  { id: 'new', name: 'Neue Bestellungen', statuses: ['neu'], empty: 'Keine neuen Bestellungen.' },
  { id: 'prep', name: 'Zubereitung', statuses: ['in_bearbeitung'], empty: 'Keine Bestellungen in Zubereitung.' },
  { id: 'handoff', name: 'Übergabe & Auslieferung', statuses: ['bereit', 'unterwegs'], empty: 'Keine Bestellungen zur Übergabe.' },
] as const;
type QueueResponse = { orders: OrderCard[]; nextOffset: number | null };
const EMPTY: QueueResponse = { orders: [], nextOffset: null };

export default function OrdersPage() {
  const { user, csrf, loading } = useSession();
  const [archive, setArchive] = useState(false);
  const [mode, setMode] = useState('');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [queue, setQueue] = useState<QueueResponse>(EMPTY);
  const [now, setNow] = useState(0);
  const [updated, setUpdated] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [pending, setPending] = useState<string[]>([]);
  const [ticketsWithErrors, setTicketsWithErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [monitor, setMonitor] = useState(false);
  const seenIds = useRef<Set<string> | null>(null);
  const audioRef = useRef<AudioContext | null>(null);
  const request = useRef<AbortController | null>(null);
  const writes = useRef(new Set<string>());
  const expanded = useRef(false);
  const boardHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 240);
    return () => clearTimeout(timer);
  }, [search]);

  function playNewOrderSound() {
    try {
      audioRef.current ??= new AudioContext();
      const ctx = audioRef.current;
      void ctx.resume().catch(() => {});
      const start = ctx.currentTime + 0.015;
      const melody = [
        { frequency: 880, offset: 0, duration: 0.21, level: 0.26 },
        { frequency: 1318.51, offset: 0.13, duration: 0.23, level: 0.32 },
        { frequency: 1108.73, offset: 0.27, duration: 0.27, level: 0.27 },
        { frequency: 1479.98, offset: 0.46, duration: 0.28, level: 0.32 },
        { frequency: 1318.51, offset: 0.65, duration: 0.43, level: 0.30 },
        { frequency: 440, offset: 0.65, duration: 0.38, level: 0.13 },
      ];
      for (const { frequency, offset, duration, level } of melody) {
        const at = start + offset;
        const partials = [
          { ratio: 1, level, duration },
          { ratio: 2.01, level: level * 0.20, duration: duration * 0.53 },
          { ratio: 3.02, level: level * 0.06, duration: duration * 0.33 },
        ];
        for (const partial of partials) {
          const oscillator = ctx.createOscillator();
          const gain = ctx.createGain();
          oscillator.type = 'sine';
          oscillator.frequency.value = frequency * partial.ratio;
          gain.gain.setValueAtTime(0.0001, at);
          gain.gain.exponentialRampToValueAtTime(partial.level, at + 0.008);
          gain.gain.exponentialRampToValueAtTime(0.0001, at + partial.duration);
          oscillator.connect(gain).connect(ctx.destination);
          oscillator.start(at);
          oscillator.stop(at + partial.duration);
        }
      }
    } catch { /* Ton optional */ }
  }
  async function toggleMonitor() {
    const next = !monitor;
    setMonitor(next);
    try { localStorage.setItem('ds-monitor', next ? '1' : '0'); } catch {}
    if (next) {
      setArchive(false); setMode(''); setSearch(''); setQuery('');
      try {
        audioRef.current ??= new AudioContext();
        void audioRef.current.resume().catch(() => {});
      } catch {}
      try { await document.documentElement.requestFullscreen(); } catch {}
    } else if (document.fullscreenElement) { try { await document.exitFullscreen(); } catch {} }
  }
  useEffect(() => {
    const onChange = () => { if (!document.fullscreenElement && monitor) setMonitor(false); };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, [monitor]);
  useEffect(() => { try { if (localStorage.getItem('ds-monitor') === '1') setMonitor(true); } catch {} }, []);
  useEffect(() => {
    document.body.classList.toggle('adm-monitor', monitor);
    return () => document.body.classList.remove('adm-monitor');
  }, [monitor]);

  const load = useCallback(async (offset = 0, background = false) => {
    if (background && (request.current || writes.current.size || expanded.current)) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    if (!background) setRefreshing(true);
    try {
      const params = new URLSearchParams({ view: archive ? 'archive' : 'active', cards: '1' });
      if (mode) params.set('mode', mode);
      if (offset) params.set('offset', String(offset));
      const headers = query ? { 'X-Order-Search': encodeURIComponent(query) } : undefined;
      const result = await api<QueueResponse>('/api/orders?' + params, { headers, signal: controller.signal });
      if (controller.signal.aborted) return;
      setQueue((previous) => {
        if (!offset) return result;
        const existing = new Set(previous.orders.map((order) => order.id));
        return { ...result, orders: [...previous.orders, ...result.orders.filter((order) => !existing.has(order.id))] };
      });
      if (!offset && !archive && !mode && !query) {
        const fresh = result.orders.filter((o) => o.status === 'neu' && !seenIds.current?.has(o.id));
        if (seenIds.current && fresh.length) playNewOrderSound();
        seenIds.current = new Set(result.orders.map((o) => o.id));
      }
      expanded.current = offset > 0;
      setError('');
      const time = Date.now();
      setNow(time);
      setUpdated(time);
    } catch (reason) {
      if (!controller.signal.aborted) {
        if (reason instanceof ApiError && reason.status === 401) setQueue(EMPTY);
        setError(reason instanceof Error ? reason.message : 'Bestellungen konnten nicht geladen werden.');
      }
    } finally {
      if (request.current === controller) {
        request.current = null;
        setRefreshing(false);
      }
    }
  }, [archive, mode, query]);

  useEffect(() => {
    if (!user || loading) return;
    const initial = setTimeout(() => void load(), 0);
    const interval = setInterval(() => {
      setNow(Date.now());
      if (!document.hidden) void load(0, true);
    }, 5_000);
    const onVisible = () => { if (!document.hidden) void load(0, true); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(initial);
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
      request.current?.abort();
      request.current = null;
    };
  }, [archive, load, loading, user, monitor]);

  async function save(ticket: OrderCard, change: OrderChange) {
    if (writes.current.has(ticket.id)) return false;
    writes.current.add(ticket.id);
    request.current?.abort();
    setPending((ids) => [...ids, ticket.id]);
    setTicketsWithErrors((previous) => ({ ...previous, [ticket.id]: '' }));
    setMessage('');
    const keepKeyboardFocus = document.activeElement?.matches(':focus-visible');

    try {
      const { order } = await api<{ order: OrderRec }>('/api/orders/' + encodeURIComponent(ticket.id), {
        method: 'PATCH', csrf, body: { ...change, version: ticket.version },
      });
      const result = toOrderCard(order);
      const time = Date.now();
      setNow(time);
      setQueue((previous) => {
        if (archive !== isArchived(result.status)) {
          return { ...previous, orders: previous.orders.filter((item) => item.id !== result.id) };
        }
        const orders = previous.orders.map((item) => item.id === result.id ? result : item);
        return { ...previous, orders: archive ? orders : prioritizeOrders(orders, time) };
      });
      const done = order.mode === 'Lieferung' ? 'Geliefert' : 'Abgeholt';
      const label = 'paymentStatus' in change ? (change.paymentStatus === 'bezahlt' ? 'Zahlung bestätigt' : 'Zahlung offen') :
        !('status' in change) ? 'Zeit aktualisiert' : order.status === 'abgeschlossen' ? done : order.status === 'storniert' ? 'Storniert' :
          order.status === 'in_bearbeitung' ? 'In Zubereitung' : order.status === 'bereit' ? 'Abholbereit' : 'Fahrer unterwegs';
      setMessage('#' + order.code + ' · ' + label);
      if (keepKeyboardFocus) requestAnimationFrame(() => {
        (document.getElementById('ticket-' + result.id) ?? boardHeading.current)?.focus({ preventScroll: true });
      });
      return true;
    } catch (reason) {
      const conflict = reason instanceof ApiError && reason.status === 409;
      setTicketsWithErrors((previous) => ({ ...previous, [ticket.id]: conflict
        ? 'Im Team bereits geändert. Der aktuelle Stand wird geladen.'
        : reason instanceof Error ? reason.message : 'Speichern fehlgeschlagen.' }));
      if (conflict) void load();
      return false;
    } finally {
      writes.current.delete(ticket.id);
      setPending((ids) => ids.filter((id) => id !== ticket.id));
    }
  }

  async function createDemoOrder() {
    if (creating) return;
    setCreating(true);
    setError('');
    try {
      const { order } = await api<{ order: OrderRec }>('/api/orders/demo', { method: 'POST', csrf, body: {} });
      if (archive || mode || search) {
        setQueue(EMPTY);
        setArchive(false);
        setMode('');
        setSearch('');
        setQuery('');
        if (!archive && !mode && !query) void load();
      } else {
        request.current?.abort();
        setQueue((previous) => ({ ...previous, orders: [toOrderCard(order), ...previous.orders] }));
      }
      setNow(Date.now());
      setMessage('Testbestellung #' + order.code + ' erstellt');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Testbestellung konnte nicht erstellt werden.');
    } finally {
      setCreating(false);
    }
  }

  if (loading || !user) return <div className="adm-loading">Bestellungen werden geladen …</div>;

  const renderTickets = (orders: OrderCard[]) => <div className={styles.grid}>{orders.map((order) => (
    <Ticket key={order.id} order={order} now={now} saving={pending.includes(order.id)}
      error={ticketsWithErrors[order.id]} onSave={(change) => save(order, change)} />
  ))}</div>;
  const switching = pending.length > 0 || creating;

  return (
    <div className={'adm-page ' + styles.workspace + (monitor ? ' ' + styles.monitor : '')}>
      <header className={styles.pageHead}>
        <div>
          <h1 ref={boardHeading} tabIndex={-1}>Bestellzentrale</h1>
          {user.demo && <p className={styles.muted}>Demo · Testbestellungen</p>}
        </div>
        <div className={styles.sync}>
          {user.demo && <button type="button" className="adm-btn gold" disabled={creating} onClick={() => void createDemoOrder()}>Neue Testbestellung</button>}
          {updated > 0 && <span className={error ? styles.stale : ''}>Stand {clock.format(updated)}</span>}
          <button type="button" className="adm-btn" onClick={() => void load()} disabled={refreshing || switching}>Aktualisieren</button>
          <button type="button" className="adm-btn gold" aria-pressed={monitor} onClick={() => void toggleMonitor()}>{monitor ? 'Monitor-Modus beenden' : 'Monitor-Modus'}</button>
        </div>
      </header>

      {!monitor && <div className={styles.toolbar}>
        <div className={styles.view} role="group" aria-label="Ansicht">
          <button type="button" aria-pressed={!archive} disabled={switching} onClick={() => {
            if (archive) { setArchive(false); setQueue(EMPTY); }
          }}>Aktiv</button>
          <button type="button" aria-pressed={archive} disabled={switching} onClick={() => {
            if (!archive) { setArchive(true); setQueue(EMPTY); }
          }}>Archiv</button>
        </div>
        <div className={styles.filters}>
          <input type="search" aria-label="Bestellungen durchsuchen" placeholder="Nummer, Name oder Telefon" value={search} maxLength={100}
            disabled={switching} onChange={(event) => setSearch(event.target.value)} />
          <select aria-label="Bestellart" value={mode} disabled={switching} onChange={(event) => setMode(event.target.value)}>
            <option value="">Alle Arten</option>
            <option value="Abholung">Abholung</option>
            <option value="Lieferung">Lieferung</option>
          </select>
        </div>
      </div>}

      {error && <p className="adm-err" role="alert">{error}</p>}
      <p className={styles.visuallyHidden} role="status">{message}</p>
      {archive ? (
        <section className={styles.lane} data-lane="archive" aria-labelledby="board-archive" aria-busy={refreshing}>
          <div className={styles.laneHead}><h2 id="board-archive">Archiv</h2><span>{queue.orders.length}</span></div>
          {queue.orders.length ? renderTickets(queue.orders) : <p className={styles.empty}>{refreshing ? 'Wird geladen …' : 'Keine archivierten Bestellungen.'}</p>}
        </section>
      ) : LANES.map((lane) => {
        const orders = queue.orders.filter((order) => lane.statuses.some((status) => status === order.status));
        return (
          <section key={lane.id} className={styles.lane} data-lane={lane.id} aria-labelledby={'board-' + lane.id} aria-busy={refreshing}>
            <div className={styles.laneHead}>
              <h2 id={'board-' + lane.id}>{lane.name}</h2><span>{orders.length}</span>
            </div>
            {orders.length ? renderTickets(orders) : <p className={styles.empty}>{refreshing ? 'Wird geladen …' : lane.empty}</p>}
          </section>
        );
      })}
      {queue.nextOffset !== null && <button type="button" className={'adm-btn ' + styles.more} disabled={refreshing || switching}
        onClick={() => void load(queue.nextOffset ?? 0)}>Weitere Bestellungen laden</button>}
    </div>
  );
}

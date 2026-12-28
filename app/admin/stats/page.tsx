'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, eur, useSession } from '../_lib';
import { AdminHeading } from '../_ui';

interface Stats {
  generatedAt: string; todayDate: string;
  today: Summary; last7d: Summary; last30d: Summary; all: Summary;
  byStatus: Record<string, number>;
  topProducts: { name: string; qty: number; revenue: number }[];
  hours: Record<string, number>; last7: { day: string; count: number; revenue: number }[];
  mail: { total: number; sent: number; failed: number; pending: number };
  catalog: { products: number; activeProducts: number; categories: number; zones: number; users: number };
}
interface Summary { count: number; revenue: number; avgTicket: number; cancelled: number; pickup: number; delivery: number; online: number; cash: number; ec: number; requests: number; items: number }

type Period = 'today' | 'last7d' | 'last30d' | 'all';
const PERIODS: { id: Period; label: string }[] = [
  { id: 'today', label: 'Heute' }, { id: 'last7d', label: '7 Tage' },
  { id: 'last30d', label: '30 Tage' }, { id: 'all', label: 'Gesamt' },
];
const STATUS_ORDER = ['neu', 'in_bearbeitung', 'bereit', 'unterwegs', 'abgeschlossen', 'storniert', 'zahlung_ausstehend', 'zahlung_abgebrochen'] as const;
const STATUS_LABEL: Record<string, string> = { neu: 'Neu', in_bearbeitung: 'In Bearbeitung', bereit: 'Abholbereit', unterwegs: 'In Auslieferung', abgeschlossen: 'Abgeschlossen', storniert: 'Storniert', zahlung_ausstehend: 'Zahlung ausstehend', zahlung_abgebrochen: 'Zahlung abgebrochen' };
const STATUS_COLOR: Record<string, string> = { neu: '#e9ad49', in_bearbeitung: '#7a9cc6', bereit: '#4f9d69', unterwegs: '#c97a3a', abgeschlossen: '#8a7a5f', storniert: '#b04a3a', zahlung_ausstehend: '#9b7ed9', zahlung_abgebrochen: '#a8a29e' };

function niceCeil(v: number): number {
  if (v <= 0) return 1;
  const steps = [1, 2, 2.5, 5, 10];
  const mag = Math.pow(10, Math.floor(Math.log10(v)));
  for (const s of steps) if (s * mag >= v) return s * mag;
  return 10 * mag;
}
function dayLabel(day: string): string {
  const d = new Date(day + 'T12:00:00');
  return new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' }).format(d);
}
function Delta({ value, baseline, invert }: { value: number; baseline: number | null; invert?: boolean }) {
  if (baseline === null) return <span className="adm-delta flat">Gesamtzeitraum</span>;
  if (baseline === 0) return <span className="adm-delta flat">{value > 0 ? 'Neu' : '—'}</span>;
  const pct = Math.round(((value - baseline) / baseline) * 100);
  if (pct === 0) return <span className="adm-delta flat">±0 %</span>;
  const good = invert ? pct < 0 : pct > 0;
  return <span className={'adm-delta ' + (good ? 'up' : 'down')}>{pct > 0 ? '▲ +' : '▼ '}{Math.abs(pct)} %</span>;
}

export default function StatsPage() {
  const { user, loading } = useSession();
  const [data, setData] = useState<Stats | null>(null);
  const [err, setErr] = useState('');
  const [period, setPeriod] = useState<Period>('today');
  const load = useCallback(async () => {
    try { setData(await api('/api/admin/stats')); setErr(''); } catch (e: any) { setErr(e.message); }
  }, []);
  useEffect(() => { if (!loading && user) { void load(); const iv = setInterval(() => { if (!document.hidden) void load(); }, 30_000); return () => clearInterval(iv); } }, [loading, user, load]);
  if (loading || !user) return <div className="adm-loading">Lädt …</div>;
  if (user.role === 'staff' || user.demo) return <div className="adm-page"><p>Statistiken sind nur für Administratoren sichtbar.</p></div>;
  if (!data) return (
    <div className="adm-page">
      <AdminHeading title="Statistiken" description="Alle erfassbaren Kennzahlen aus Bestellungen, Katalog und E-Mail-Versand. Aktualisiert sich alle 30 Sekunden.">
        <button className="adm-btn" type="button" onClick={() => void load()}>Aktualisieren</button>
      </AdminHeading>
      {err ? <p className="adm-err" role="alert">{err}</p> : <p role="status">Statistiken werden geladen …</p>}
    </div>
  );

  const current: Summary = data[period];
  const baseline: { revenue: number; count: number; avgTicket: number; cancelled: number } | null =
    period === 'today' ? { revenue: data.last7d.revenue / 7, count: data.last7d.count / 7, avgTicket: data.last7d.avgTicket, cancelled: data.last7d.cancelled / 7 }
    : period === 'last7d' ? { revenue: data.last30d.revenue / 30, count: data.last30d.count / 30, avgTicket: data.last30d.avgTicket, cancelled: data.last30d.cancelled / 30 }
    : period === 'last30d' ? { revenue: data.last7d.revenue / 7, count: data.last7d.count / 7, avgTicket: data.last7d.avgTicket, cancelled: data.last7d.cancelled / 7 }
    : null;

  const statusEntries = STATUS_ORDER.filter((k) => data.byStatus[k]).map((k) => ({ key: k, value: data.byStatus[k] }));
  const statusTotal = statusEntries.reduce((s, e) => s + e.value, 0);
  const hourEntries = Array.from({ length: 24 }, (_, h) => ({ hour: h, value: data.hours[String(h).padStart(2, '0')] ?? 0 }));
  const peakHour = hourEntries.reduce((a, b) => (b.value > a.value ? b : a), hourEntries[0]);
  const maxTop = Math.max(1, ...data.topProducts.map((p) => p.qty));
  const maxRevenue = Math.max(1, ...data.last7.map((d) => d.revenue));
  const maxCount = Math.max(1, ...data.last7.map((d) => d.count));
  const mailRate = data.mail.total ? Math.round((data.mail.sent / data.mail.total) * 100) : 0;
  const todayIdx = data.last7.length - 1;

  return (
    <div className="adm-page">
      <AdminHeading title="Statistiken" description="Alle erfassbaren Kennzahlen aus Bestellungen, Katalog und E-Mail-Versand. Aktualisiert sich alle 30 Sekunden.">
        <button className="adm-btn" type="button" onClick={() => void load()}>Aktualisieren</button>
      </AdminHeading>
      {err && <p className="adm-err" role="alert">{err}</p>}

      {/* Hero: Zeitraum + Kennzahlen */}
      <section className="adm-stats-hero" aria-label="Kennzahlen nach Zeitraum">
        <div className="adm-period-switch" role="group" aria-label="Zeitraum wählen">
          {PERIODS.map((p) => (
            <button key={p.id} type="button" aria-pressed={period === p.id} className={period === p.id ? 'on' : ''} onClick={() => setPeriod(p.id)}>{p.label}</button>
          ))}
        </div>
        <div className="adm-hero-kpis">
          <div className="adm-hero-kpi is-primary">
            <span>Umsatz</span><strong>{eur(current.revenue)}</strong>
            <Delta value={current.revenue} baseline={baseline?.revenue ?? null} />
            <small>{baseline ? 'Vergleich: Tagesdurchschnitt' : 'Gesamtzeitraum'}</small>
          </div>
          <div className="adm-hero-kpi">
            <span>Bestellungen</span><strong>{current.count}</strong>
            <Delta value={current.count} baseline={baseline?.count ?? null} />
            <small>{baseline ? 'Vergleich: Tagesdurchschnitt' : 'Gesamtzeitraum'}</small>
          </div>
          <div className="adm-hero-kpi">
            <span>Ø Bestellwert</span><strong>{eur(current.avgTicket)}</strong>
            <Delta value={current.avgTicket} baseline={baseline?.avgTicket ?? null} />
            <small>{baseline ? 'Vergleich: Ø des Vergleichszeitraums' : 'Gesamtzeitraum'}</small>
          </div>
          <div className="adm-hero-kpi">
            <span>Stornos</span><strong>{current.cancelled}</strong>
            <Delta value={current.cancelled} baseline={baseline?.cancelled ?? null} invert />
            <small>{baseline ? 'Vergleich: Tagesdurchschnitt' : 'Gesamtzeitraum'}</small>
          </div>
        </div>
        <div className="adm-hero-strip">
          <span><b>{current.pickup}</b> Abholungen · <b>{current.delivery}</b> Lieferungen</span>
          <span><b>{current.online}</b> Online · <b>{current.cash}</b> Bar · <b>{current.ec}</b> EC-Karte</span>
          <span><b>{current.items}</b> Artikel · <b>{current.requests}</b> Lieferanfragen</span>
        </div>
      </section>

      {/* Verlauf + Status */}
      <div className="adm-stats-grid">
        <section className="adm-card adm-chart-card adm-span-8" aria-labelledby="h-days">
          <div className="adm-card-heading"><h2 id="h-days">Letzte 7 Tage</h2><span className="adm-chart-legend"><i className="sw sw-rev" /> Umsatz <i className="sw sw-count" /> Bestellungen</span></div>
          {data.last7.every((d) => d.count === 0) ? <p className="adm-sub">In den letzten 7 Tagen gab es noch keine Bestellungen.</p> : (
            <>
              <DaysChart data={data.last7} maxRevenue={maxRevenue} maxCount={maxCount} todayIdx={todayIdx} />
              <table className="adm-sr-only"><caption>Bestellungen und Umsatz der letzten 7 Tage</caption>
                <thead><tr><th scope="col">Tag</th><th scope="col">Bestellungen</th><th scope="col">Umsatz</th></tr></thead>
                <tbody>{data.last7.map((d) => <tr key={d.day}><td>{dayLabel(d.day)}</td><td>{d.count}</td><td>{eur(d.revenue)}</td></tr>)}</tbody>
              </table>
            </>
          )}
        </section>

        <section className="adm-card adm-chart-card adm-span-4" aria-labelledby="h-status">
          <div className="adm-card-heading"><h2 id="h-status">Statusverteilung</h2><time>{statusTotal} Bestellungen</time></div>
          {statusTotal === 0 ? <p className="adm-sub">Noch keine Bestellungen erfasst.</p> : (
            <div className="adm-donut-wrap">
              <Donut entries={statusEntries} total={statusTotal} />
              <ul className="adm-status-legend">
                {statusEntries.map((e) => (
                  <li key={e.key}><i style={{ background: STATUS_COLOR[e.key] }} aria-hidden="true" /><span>{STATUS_LABEL[e.key] ?? e.key}</span><b>{e.value}</b><small>{Math.round((e.value / statusTotal) * 100)} %</small></li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section className="adm-card adm-chart-card adm-span-5" aria-labelledby="h-hours">
          <div className="adm-card-heading"><h2 id="h-hours">Bestellungen nach Uhrzeit</h2><time>{peakHour.value > 0 ? `Spitze: ${String(peakHour.hour).padStart(2, '0')} Uhr · ${peakHour.value}` : 'Keine Daten'}</time></div>
          <div className="adm-hour-grid" role="list" aria-label="Bestellungen nach Stunde (Europe/Berlin)">
            {hourEntries.map(({ hour, value }) => (
              <div key={hour} className={'adm-hour-col' + (hour === peakHour.hour && value > 0 ? ' peak' : '')} role="listitem" title={`${String(hour).padStart(2, '0')} Uhr: ${value} Bestellungen`} aria-label={`${String(hour).padStart(2, '0')} Uhr: ${value} Bestellungen`}>
                <span className="adm-hour-val">{value > 0 ? value : ''}</span>
                <span className="adm-hour-track"><span className="adm-hour-fill" style={{ height: `${Math.round((value / Math.max(1, peakHour.value)) * 100)}%` }} /></span>
                <span className="adm-hour-label">{hour % 3 === 0 ? String(hour).padStart(2, '0') : ''}</span>
              </div>
            ))}
          </div>
          <p className="adm-sub">Alle Zeiten Europe/Berlin. Die dunkle Säule markiert die Spitzenstunde.</p>
        </section>

        <section className="adm-card adm-chart-card adm-span-7" aria-labelledby="h-top">
          <div className="adm-card-heading"><h2 id="h-top">Top-Produkte</h2><time>Alle Zeiten · ohne Stornos</time></div>
          {data.topProducts.length === 0 ? <p className="adm-sub">Noch keine verkauften Produkte.</p> : (
            <ol className="adm-top-list">
              {data.topProducts.map((p, i) => (
                <li key={p.name} className="adm-top-row">
                  <span className="adm-top-rank">{i + 1}</span>
                  <span className="adm-top-name">{p.name}</span>
                  <span className="adm-top-bar"><span style={{ width: `${Math.max(2, Math.round((p.qty / maxTop) * 100))}%` }} /></span>
                  <span className="adm-top-qty">{p.qty}×</span>
                  <span className="adm-top-rev">{eur(p.revenue)}</span>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="adm-card adm-span-4" aria-labelledby="h-mix">
          <div className="adm-card-heading"><h2 id="h-mix">Abwicklung &amp; Zahlung</h2><time>Alle Zeiten</time></div>
          <MixBar label="Abholung / Lieferung" parts={[
            { label: 'Abholung', value: data.all.pickup, color: '#4f9d69' },
            { label: 'Lieferung', value: data.all.delivery, color: '#c97a3a' },
          ]} />
          <MixBar label="Zahlungsart" parts={[
            { label: 'Online', value: data.all.online, color: '#3f7fbf' },
            { label: 'Bar', value: data.all.cash, color: '#8a7a5f' },
            { label: 'EC-Karte', value: data.all.ec, color: '#4f9d69' },
          ]} />
        </section>

        <section className="adm-card adm-span-4" aria-labelledby="h-mail">
          <div className="adm-card-heading"><h2 id="h-mail">E-Mail-Versand</h2><time>{data.mail.total} Nachrichten</time></div>
          {data.mail.total === 0 ? <p className="adm-sub">Noch keine E-Mails erfasst.</p> : (
            <>
              <p className="adm-mail-rate"><strong>{mailRate} %</strong><span>{data.mail.failed > 0 ? 'Prüfen' : 'Gesund'}</span></p>
              <div className="adm-segment-bar" role="img" aria-label={`${data.mail.sent} angenommen, ${data.mail.failed} fehlgeschlagen, ${data.mail.pending} warten`}>
                <span style={{ width: `${(data.mail.sent / data.mail.total) * 100}%`, background: '#4f9d69' }} />
                <span style={{ width: `${(data.mail.failed / data.mail.total) * 100}%`, background: '#b04a3a' }} />
                <span style={{ width: `${(data.mail.pending / data.mail.total) * 100}%`, background: '#e9ad49' }} />
              </div>
              <ul className="adm-mail-legend">
                <li><i style={{ background: '#4f9d69' }} /> Angenommen <b>{data.mail.sent}</b></li>
                <li><i style={{ background: '#b04a3a' }} /> Fehlgeschlagen <b>{data.mail.failed}</b></li>
                <li><i style={{ background: '#e9ad49' }} /> Warten <b>{data.mail.pending}</b></li>
              </ul>
            </>
          )}
        </section>

        <section className="adm-card adm-span-4" aria-labelledby="h-catalog">
          <div className="adm-card-heading"><h2 id="h-catalog">Katalog &amp; Konten</h2></div>
          <div className="adm-catalog-grid">
            <div><strong>{data.catalog.activeProducts} / {data.catalog.products}</strong><span>Produkte aktiv</span></div>
            <div><strong>{data.catalog.categories}</strong><span>Kategorien</span></div>
            <div><strong>{data.catalog.zones}</strong><span>Lieferzonen</span></div>
            <div><strong>{data.catalog.users}</strong><span>Konten</span></div>
          </div>
        </section>
      </div>

      <p className="adm-sub">Stand: {new Date(data.generatedAt).toLocaleString('de-DE', { timeZone: 'Europe/Berlin' })} · Demo-Bestellungen sind ausgeschlossen.</p>
    </div>
  );
}

function MixBar({ label, parts }: { label: string; parts: { label: string; value: number; color: string }[] }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  return (
    <div className="adm-mix">
      <p className="adm-mix-label">{label}</p>
      {total === 0 ? <p className="adm-sub">Keine Daten.</p> : (
        <>
          <div className="adm-segment-bar" role="img" aria-label={parts.map((p) => `${p.label}: ${p.value}`).join(', ')}>
            {parts.map((p) => <span key={p.label} style={{ width: `${(p.value / total) * 100}%`, background: p.color }} />)}
          </div>
          <ul className="adm-mix-legend">
            {parts.map((p) => <li key={p.label}><i style={{ background: p.color }} /> {p.label} <b>{p.value}</b> <small>({Math.round((p.value / total) * 100)} %)</small></li>)}
          </ul>
        </>
      )}
    </div>
  );
}

function Donut({ entries, total }: { entries: { key: string; value: number }[]; total: number }) {
  const r = 70; const c = 2 * Math.PI * r; let offset = 0;
  return (
    <div className="adm-donut">
      <svg viewBox="0 0 180 180" role="img" aria-label={`Statusverteilung: ${entries.map((e) => `${STATUS_LABEL[e.key] ?? e.key} ${e.value}`).join(', ')}`}>
        <circle cx="90" cy="90" r={r} fill="none" stroke="#e4dacb" strokeWidth="22" />
        {entries.map((e) => {
          const frac = e.value / total;
          const len = Math.max(0, frac * c - 3);
          const el = <circle key={e.key} cx="90" cy="90" r={r} fill="none" stroke={STATUS_COLOR[e.key]} strokeWidth="22"
            strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset} transform="rotate(-90 90 90)" />;
          offset += frac * c;
          return el;
        })}
      </svg>
      <div className="adm-donut-center"><strong>{total}</strong><span>Bestellungen</span></div>
    </div>
  );
}

function DaysChart({ data, maxRevenue, maxCount, todayIdx }: { data: { day: string; count: number; revenue: number }[]; maxRevenue: number; maxCount: number; todayIdx: number }) {
  const W = 720, H = 280, PAD_L = 48, PAD_R = 16, PAD_T = 28, PAD_B = 34;
  const plotW = W - PAD_L - PAD_R, plotH = H - PAD_T - PAD_B;
  const revCeil = niceCeil(maxRevenue), cntCeil = niceCeil(maxCount);
  const slot = plotW / data.length, barW = Math.min(56, slot * 0.55);
  const yRev = (v: number) => PAD_T + plotH - (v / revCeil) * plotH;
  const yCnt = (v: number) => PAD_T + plotH - (v / cntCeil) * plotH;
  const cx = (i: number) => PAD_L + slot * i + slot / 2;
  const line = data.map((d, i) => `${i === 0 ? 'M' : 'L'}${cx(i).toFixed(1)},${yCnt(d.count).toFixed(1)}`).join(' ');
  return (
    <svg className="adm-days-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Verlauf der letzten 7 Tage. Stärkster Tag: ${dayLabel(data[todayIdx].day)} mit ${data[todayIdx].count} Bestellungen und ${eur(data[todayIdx].revenue)} Umsatz.`} preserveAspectRatio="xMidYMid meet">
      {[0, 0.5, 1].map((f) => (
        <g key={f}>
          <line x1={PAD_L} x2={W - PAD_R} y1={PAD_T + plotH * (1 - f)} y2={PAD_T + plotH * (1 - f)} stroke="#e4dacb" strokeWidth="1" />
          <text x={PAD_L - 8} y={PAD_T + plotH * (1 - f) + 4} textAnchor="end" fontSize="11" fill="#6d5e51">{eur(Math.round(revCeil * f))}</text>
        </g>
      ))}
      {data.map((d, i) => {
        const h = (d.revenue / revCeil) * plotH;
        const x = cx(i) - barW / 2;
        return (
          <g key={d.day} tabIndex={0} aria-label={`${dayLabel(d.day)}: ${d.count} Bestellungen, ${eur(d.revenue)} Umsatz`}>
            <title>{`${dayLabel(d.day)}: ${d.count} Bestellungen, ${eur(d.revenue)}`}</title>
            <rect x={x} y={PAD_T + plotH - h} width={barW} height={Math.max(h, d.revenue > 0 ? 3 : 0)} rx="4" fill={i === todayIdx ? '#d99a2b' : '#e9ad49'} stroke={i === todayIdx ? '#211810' : 'none'} strokeWidth={i === todayIdx ? 1.5 : 0} />
            {d.revenue > 0 && <text x={cx(i)} y={PAD_T + plotH - h - 6} textAnchor="middle" fontSize="12" fontWeight="700" fill="#251a12">{eur(d.revenue)}</text>}
            <text x={cx(i)} y={H - 12} textAnchor="middle" fontSize="12" fill="#6d5e51">{dayLabel(d.day)}</text>
          </g>
        );
      })}
      <path d={line} fill="none" stroke="#211810" strokeWidth="2" />
      {data.map((d, i) => <circle key={'c' + d.day} cx={cx(i)} cy={yCnt(d.count)} r="4.5" fill="#fffdf9" stroke="#211810" strokeWidth="2" />)}
    </svg>
  );
}

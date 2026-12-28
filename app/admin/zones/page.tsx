'use client';
import { useEffect, useState, useCallback } from 'react';
import { useSession, api, eur } from '../_lib';
import { AdminHeading, Availability } from '../_ui';
import { PLZOF } from '@/lib/data';

interface Zone { id: number; name: string; places: string[]; plz: string[]; min: number; fee: number; active: boolean; sort: number }
interface PlaceRow { ort: string; plz: string }

function parseEur(value: string): number | null {
  const t = value.trim().replace(/\s/g, '');
  if (!/^\d+([.,]\d{1,2})?$/.test(t)) return null;
  const cents = Math.round(parseFloat(t.replace(',', '.')) * 100);
  return Number.isSafeInteger(cents) && cents >= 0 ? cents : null;
}

function eurToInput(cents: number): string {
  return (cents / 100).toFixed(2).replace('.', ',');
}

function rowsFromZone(z: Zone): { rows: PlaceRow[]; extraPlz: string[] } {
  const rows: PlaceRow[] = z.places.map((place) => ({
    ort: place,
    plz: PLZOF[place] ?? (z.plz.length ? z.plz[0] : ''),
  }));
  const used = new Set(rows.map((r) => r.plz).filter(Boolean));
  return { rows, extraPlz: z.plz.filter((p) => !used.has(p)) };
}

function ZoneEditor({ initial, onSave, onCancel }: {
  initial: Zone;
  onSave: (z: Zone) => Promise<void>;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initial.name);
  const [sort, setSort] = useState(initial.sort);
  const [minInput, setMinInput] = useState(eurToInput(initial.min));
  const [feeInput, setFeeInput] = useState(eurToInput(initial.fee));
  const [rows, setRows] = useState<PlaceRow[]>(() => rowsFromZone(initial).rows);
  const [extraPlz, setExtraPlz] = useState<string[]>(() => rowsFromZone(initial).extraPlz);
  const [formErr, setFormErr] = useState('');
  const [saving, setSaving] = useState(false);

  const minCents = parseEur(minInput);
  const feeCents = parseEur(feeInput);

  function setRow(i: number, patch: Partial<PlaceRow>) {
    setRows((prev) => prev.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormErr('');
    if (!name.trim()) return setFormErr('Bitte einen Zonen-Namen angeben.');
    if (minCents === null) return setFormErr('Mindestbestellwert ungültig – bitte z. B. „25,00“ eingeben.');
    if (feeCents === null) return setFormErr('Liefergebühr ungültig – bitte z. B. „3,50“ eingeben.');
    const cleanRows = rows.map((r) => ({ ort: r.ort.trim(), plz: r.plz.trim() }));
    if (!cleanRows.length) return setFormErr('Bitte mindestens einen Ort mit PLZ hinzufügen.');
    const bad = cleanRows.find((r) => !r.ort || !/^\d{5}$/.test(r.plz));
    if (bad) return setFormErr('Jede Zeile braucht einen Ort und eine fünfstellige PLZ.');
    const orts = cleanRows.map((r) => r.ort.toLocaleLowerCase('de-DE'));
    if (new Set(orts).size !== orts.length) return setFormErr('Ein Ort darf nur einmal in der Zone vorkommen.');
    if (extraPlz.some((p) => !/^\d{5}$/.test(p))) return setFormErr('Zusätzliche PLZ müssen fünfstellig sein.');
    const plz = [...new Set([...cleanRows.map((r) => r.plz), ...extraPlz])];
    setSaving(true);
    onSave({
      ...initial,
      name: name.trim(),
      places: cleanRows.map((r) => r.ort),
      plz,
      min: minCents,
      fee: feeCents,
      sort: Number.isFinite(sort) ? sort : 99,
    }).catch((err: any) => setFormErr(err.message)).finally(() => setSaving(false));
  }

  return (
    <form className="adm-card adm-editor" onSubmit={submit} noValidate>
      <h2>{initial.id ? 'Zone bearbeiten' : 'Neue Zone'}</h2>
      <div className="adm-form grid">
        <label>Zonenname
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="z. B. Zone 1 – Höxter" autoFocus />
        </label>
        <label>Reihenfolge
          <input type="number" min={0} value={sort} onChange={(e) => setSort(+e.target.value)} />
        </label>
        <label>Mindestbestellwert (€)
          <input inputMode="decimal" value={minInput} onChange={(e) => setMinInput(e.target.value)} placeholder="z. B. 25,00" />
        </label>
        <label>Liefergebühr (€)
          <input inputMode="decimal" value={feeInput} onChange={(e) => setFeeInput(e.target.value)} placeholder="z. B. 3,50" />
        </label>
      </div>

      <fieldset className="adm-zone-places">
        <legend>Orte &amp; Postleitzahlen</legend>
        <div className="adm-zone-rows">
          {rows.map((row, i) => (
            <div className="adm-zone-row" key={i}>
              <label className="adm-zone-row-field">
                <span>Ort</span>
                <input value={row.ort} onChange={(e) => setRow(i, { ort: e.target.value })} placeholder="z. B. Höxter Kernstadt" />
              </label>
              <label className="adm-zone-row-field adm-zone-row-plz">
                <span>PLZ</span>
                <input inputMode="numeric" maxLength={5} value={row.plz} onChange={(e) => setRow(i, { plz: e.target.value.replace(/\D/g, '') })} placeholder="37671" />
              </label>
              <button type="button" className="adm-btn sm adm-zone-row-remove" aria-label={`Zeile ${i + 1} entfernen`} disabled={rows.length <= 1} onClick={() => setRows((prev) => prev.filter((_, j) => j !== i))}>✕</button>
            </div>
          ))}
        </div>
        <button type="button" className="adm-btn" onClick={() => setRows((prev) => [...prev, { ort: '', plz: '' }])}>+ Ort hinzufügen</button>

        {extraPlz.length > 0 && (
          <div className="adm-zone-extra">
            <span>Weitere PLZ (ohne festen Ort):</span>
            <ul className="adm-chip-list">
              {extraPlz.map((p) => (
                <li key={p} className="adm-chip">
                  {p}
                  <button type="button" aria-label={`PLZ ${p} entfernen`} onClick={() => setExtraPlz((prev) => prev.filter((x) => x !== p))}>✕</button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </fieldset>

      {formErr && <p className="adm-err" role="alert">{formErr}</p>}
      <div className="adm-row">
        <button className="adm-btn gold" type="submit" disabled={saving}>{saving ? 'Speichert …' : 'Speichern'}</button>
        <button className="adm-btn" type="button" onClick={onCancel}>Abbrechen</button>
      </div>
    </form>
  );
}

export default function ZonesPage() {
  const { user, csrf, loading } = useSession();
  const [zones, setZones] = useState<Zone[]>([]);
  const [editing, setEditing] = useState<Zone | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    try { const d = await api('/api/admin/zones'); setZones(d.zones || []); } catch (e: any) { setErr(e.message); }
  }, []);
  useEffect(() => { if (!loading && user) load(); }, [loading, user, load]);

  async function save(z: Zone) {
    if (z.id) await api('/api/admin/zones/' + z.id, { method: 'PATCH', csrf, body: z });
    else await api('/api/admin/zones', { method: 'POST', csrf, body: z });
    setMsg('Zone gespeichert'); setErr(''); setEditing(null); load();
  }

  async function remove(z: Zone) {
    if (!window.confirm(`Zone „${z.name}“ wirklich löschen?`)) return;
    try { await api('/api/admin/zones/' + z.id, { method: 'DELETE', csrf }); setMsg('Zone gelöscht'); load(); }
    catch (e: any) { setErr(e.message); }
  }

  if (loading || !user) return <div className="adm-loading">Lädt …</div>;

  return (
    <div className="adm-page">
      <AdminHeading title="Lieferzonen" description="Orte mit ihren Postleitzahlen, Mindestbestellwerte und Liefergebühren verwalten.">
        {user.role !== 'staff' && <button className="adm-btn gold" onClick={() => setEditing({ id: 0, name: '', places: [], plz: [], min: 0, fee: 0, active: true, sort: 99 })}>+ Neue Zone</button>}
      </AdminHeading>
      {msg && <p className="adm-ok" role="status">{msg}</p>}
      {err && <p className="adm-err" role="alert">{err}</p>}

      {editing && (
        <ZoneEditor
          key={editing.id}
          initial={JSON.parse(JSON.stringify(editing))}
          onSave={save}
          onCancel={() => setEditing(null)}
        />
      )}

      {zones.length === 0 ? (
        <div className="adm-empty-state"><h2>Noch keine Lieferzonen</h2><p>Lege oben eine neue Zone an.</p></div>
      ) : (
        <ul className="adm-zone-grid">
          {zones.map((z) => (
            <li key={z.id}>
              <div className="adm-card-heading"><h2>{z.name}</h2><Availability active={z.active} /></div>
              <div className="adm-zone-chips">
                <span className="adm-zone-chips-label">Orte</span>
                <ul className="adm-chip-list">
                  {z.places.map((p) => (
                    <li key={p} className="adm-chip">{p}{PLZOF[p] && <small>{PLZOF[p]}</small>}</li>
                  ))}
                </ul>
              </div>
              {z.plz.length > 0 && (
                <div className="adm-zone-chips">
                  <span className="adm-zone-chips-label">PLZ</span>
                  <ul className="adm-chip-list">
                    {z.plz.map((p) => <li key={p} className="adm-chip">{p}</li>)}
                  </ul>
                </div>
              )}
              <dl className="adm-zone-prices">
                <div><dt>Mindestbestellwert</dt><dd>{eur(z.min)}</dd></div>
                <div><dt>Liefergebühr</dt><dd>{eur(z.fee)}</dd></div>
              </dl>
              {user.role !== 'staff' && <span className="adm-row">
                <button className="adm-btn sm" onClick={() => setEditing(JSON.parse(JSON.stringify(z)))}>Bearbeiten</button>
                <button className="adm-btn sm" onClick={async () => { try { await api('/api/admin/zones/' + z.id, { method: 'PATCH', csrf, body: { active: !z.active } }); load(); } catch (e: any) { setErr(e.message); } }}>{z.active ? 'Deaktivieren' : 'Aktivieren'}</button>
                <button className="adm-btn sm adm-danger" onClick={() => remove(z)}>Löschen</button>
              </span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

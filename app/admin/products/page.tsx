'use client';
import { useEffect, useState, useCallback, useRef } from 'react';
import { useSession, api, eur } from '../_lib';
import { AdminHeading, Availability } from '../_ui';
import { PRODUCT_IMAGES } from '@/lib/product-images';

interface GroupDef {
  id: string; label: string; type: 'single' | 'multi'; required: boolean;
  min: number; max: number; def: string[]; note?: string; absolute?: boolean;
  options: { label: string; price: number; codes?: string; desc?: string; active: boolean }[];
}
interface Product {
   id: string; sec: string; name: string; desc: string; codes: string; base: number;
  from?: number; deposit?: number; img?: string; video?: string; tag?: string; active: boolean; sort: number; groups: GroupDef[];
}
const eurToCents = (v: string) => { const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : 0; };
const centsToEur = (c: number | undefined) => c ? String((c / 100).toFixed(2).replace(/\.00$/, '')) : '';
interface Category { id: string; name: string; nav: string; title: string; note: string; active: boolean; sort: number }

export default function ProductsPage() {
  const { user, csrf, loading } = useSession();
  const [cats, setCats] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [filter, setFilter] = useState('');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Product | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [templates, setTemplates] = useState<GroupDef[]>([]);

  const load = useCallback(async () => {
    try {
      const [c, p, gt] = await Promise.all([api('/api/admin/categories'), api('/api/admin/products'), api('/api/admin/group-templates').catch(() => ({ templates: [] }))]);
      setCats(c.categories || []);
      setProducts(p.products || []);
      setTemplates(gt.templates || []);
    } catch (e: any) { setErr(e.message); }
  }, []);

  useEffect(() => { if (!loading && user) load(); }, [loading, user, load]);

  async function saveProduct(p: Product) {
    try {
      if (editing?.id)
        await api('/api/admin/products/' + editing.id, { method: 'PATCH', csrf, body: p });
      else
        await api('/api/admin/products', { method: 'POST', csrf, body: p });
      setMsg(editing?.id ? 'Produkt gespeichert' : 'Produkt angelegt');
      setEditing(null); load();
    } catch (e: any) { setErr(e.message); }
  }

  async function toggleProduct(p: Product) {
    try { await api('/api/admin/products/' + p.id, { method: 'PATCH', csrf, body: { active: !p.active } }); load(); }
    catch (e: any) { setErr(e.message); }
  }

  async function saveCategory(c: Category) {
    try {
      if (c.id) await api('/api/admin/categories/' + c.id, { method: 'PATCH', csrf, body: c });
      else await api('/api/admin/categories', { method: 'POST', csrf, body: c });
      load();
    } catch (e: any) { setErr(e.message); }
  }

  if (loading || !user) return <div className="adm-loading">Lädt …</div>;
  const shown = products.filter((p) => (!filter || p.sec === filter) &&
    p.name.toLocaleLowerCase('de-DE').includes(query.trim().toLocaleLowerCase('de-DE')));
  const newProduct = () => setEditing({ id: '', sec: filter || cats[0]?.id || '', name: '', desc: '', codes: '', base: 0, active: true, sort: 99, groups: [] });

  return (
    <div className="adm-page">
      <AdminHeading title="Produkte & Kategorien" description="Speisekarte, Preise und Auswahlmöglichkeiten pflegen.">
        {user.role !== 'staff' && <button className="adm-btn gold" onClick={newProduct}>+ Neues Produkt</button>}
      </AdminHeading>
      {msg && <p className="adm-ok" role="status">{msg}</p>}
      {err && <p className="adm-err" role="alert">{err}</p>}

      {editing && (
        <ProductEditor
          key={editing.id}
          initial={editing}
          cats={cats}
          onSave={saveProduct}
          onClose={() => setEditing(null)}
          csrf={csrf}
          templates={templates}
          onTemplatesChanged={() => void load()}
          onUpload={async (file: File) => {
            const fd = new FormData(); fd.append('file', file);
            const res = await fetch('/api/admin/upload', { method: 'POST', headers: { 'x-csrf-token': csrf }, body: fd });
            const d = await res.json();
            if (!res.ok) throw new Error(d.error || 'Upload fehlgeschlagen');
            return d.url;
          }}
        />
      )}
      <div className="adm-catalog-grid">
      <section className="adm-card">
        <div className="adm-card-heading"><h2>Kategorien</h2><span className="adm-badge">{cats.length}</span></div>
        <ul className="adm-list">
          {cats.map((c) => (
            <li key={c.id}>
              <b>{c.name}</b> <Availability active={c.active} />
              {user.role !== 'staff' && <span className="adm-row">
                <button className="adm-btn sm" onClick={() => saveCategory({ ...c, active: !c.active })}>{c.active ? 'Deaktivieren' : 'Aktivieren'}</button>
              </span>}
            </li>
          ))}
        </ul>
        {user.role !== 'staff' && <form className="adm-form adm-category-create" onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); saveCategory({ id: '', name: String(fd.get('name')), nav: String(fd.get('nav')), note: String(fd.get('note')), active: true, sort: 99, title: '' }); }}>
          <h3>Neue Kategorie</h3>
          <label>Name<input name="name" required /></label>
          <label>Kurzname<input name="nav" /></label>
          <label>Hinweis<input name="note" /></label>
          <button className="adm-btn gold" type="submit">Kategorie anlegen</button>
        </form>}
      </section>

      <section className="adm-card">
        <div className="adm-card-heading"><h2>Produkte</h2><span className="adm-badge">{shown.length} von {products.length}</span></div>
        <div className="adm-filters">
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Produkt suchen" aria-label="Produkt suchen" />
          <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Kategorie filtern">
            <option value="">Alle Kategorien</option>
            {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        {shown.length === 0 && <p className="adm-empty-state">Keine passenden Produkte.</p>}
        <ul className="adm-products">
          {shown.map((p) => {
            const image = p.img || PRODUCT_IMAGES[p.id];
            return (
            <li key={p.id}>
              <div className="adm-product-cover">
                {image ? <img src={image.startsWith('img/') ? '/' + image : image} alt="" loading="lazy" /> : <small className="adm-no-photo">Kein Produktbild</small>}
                <Availability active={p.active} />
              </div>
              <div className="adm-product-name"><h3>{p.name}</h3><span>{p.base ? '' : p.from ? 'ab ' : ''}{eur(p.base || p.from || 0)}</span></div>
              {user.role !== 'staff' && <span className="adm-row">
                <button className="adm-btn sm" onClick={() => setEditing(JSON.parse(JSON.stringify(p)))}>Bearbeiten</button>
                <button className="adm-btn sm" onClick={() => toggleProduct(p)}>{p.active ? 'Deaktivieren' : 'Aktivieren'}</button>
              </span>}
            </li>
            );
          })}
        </ul>
      </section>
      </div>
    </div>
  );
}

function MediaUpload({ kind, value, onChange, onUpload, onError }: {
  kind: 'image' | 'video'; value?: string;
  onChange: (url: string | undefined) => void; onUpload: (f: File) => Promise<string>; onError: (m: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const isVideo = kind === 'video';
  async function handleFile(f: File | undefined) {
    if (!f) return;
    setBusy(true);
    try { onChange(await onUpload(f)); } catch (e: any) { onError(e.message); } finally { setBusy(false); }
  }
  return (
    <div className="adm-upload">
      <label className={'adm-upload-drop' + (drag ? ' is-drag' : '')}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); void handleFile(e.dataTransfer.files?.[0]); }}>
        <input ref={inputRef} type="file" aria-label={isVideo ? 'Video hochladen' : 'Produktbild hochladen'}
          accept={isVideo ? 'video/mp4,video/webm' : 'image/webp,image/jpeg,image/png'}
          onChange={(e) => { void handleFile(e.target.files?.[0]); e.target.value = ''; }} />
        {value && (isVideo
          ? <video className="adm-upload-thumb-video" src={value} muted playsInline preload="metadata" />
          : <img className="adm-upload-thumb" src={value} alt="" />)}
        <span className="adm-upload-text">
          <b>{isVideo ? 'Video hochladen' : 'Produktbild hochladen'}</b>
          <small>{busy ? 'Wird hochgeladen …' : isVideo ? 'MP4 oder WebM, max. 20 MB · Datei hierher ziehen oder klicken' : 'JPG, PNG oder WebP, max. 2 MB · Datei hierher ziehen oder klicken'}</small>
        </span>
      </label>
      {value && <div className="adm-upload-actions">
        <button className="adm-btn sm" type="button" onClick={() => inputRef.current?.click()}>Ersetzen</button>
        <button className="adm-btn sm" type="button" onClick={() => onChange(undefined)}>Entfernen</button>
      </div>}
    </div>
  );
}

function ProductEditor({ initial, cats, csrf, templates, onTemplatesChanged, onSave, onClose, onUpload }: {
  initial: Product; cats: Category[]; csrf: string; templates: GroupDef[]; onTemplatesChanged: () => void;
  onSave: (p: Product) => void; onClose: () => void;
  onUpload: (f: File) => Promise<string>;
}) {
  const [p, setP] = useState<Product>(() => ({ ...initial, groups: initial.groups.map((group) => ({
    ...group, required: group.type === 'multi' ? group.min > 0 : group.required,
  })) }));
  const [err, setErr] = useState('');
  const editorRef = useRef<HTMLElement>(null);
  useEffect(() => { editorRef.current?.scrollIntoView({ block: 'start' }); }, []);

  function setGroup(i: number, patch: Partial<GroupDef>) {
    setP((prev) => ({ ...prev, groups: prev.groups.map((g, j) => j === i ? { ...g, ...patch } : g) }));
  }
  function setOption(i: number, j: number, patch: any) {
    setP((prev) => ({ ...prev, groups: prev.groups.map((g, gi) => gi === i ? { ...g, options: g.options.map((o, oj) => oj === j ? { ...o, ...patch } : o) } : g) }));
  }

  return (
    <section className="adm-card adm-editor" ref={editorRef} aria-label="Produkt bearbeiten">
      <h2>{p.id ? 'Produkt bearbeiten' : 'Neues Produkt'}</h2>
      {err && <p className="adm-err" role="alert">{err}</p>}
      <div className="adm-form grid">
        <label>Name<input value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} required /></label>
        <label>Kategorie
          <select value={p.sec} onChange={(e) => setP({ ...p, sec: e.target.value })}>
            {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label>Preis (€)<input type="number" inputMode="decimal" step="0.01" min="0" value={centsToEur(p.base)} onChange={(e) => setP({ ...p, base: eurToCents(e.target.value) })} placeholder="z. B. 8,50" /></label>
        <label>„ab“-Preis (€, optional)<input type="number" inputMode="decimal" step="0.01" min="0" value={centsToEur(p.from)} onChange={(e) => setP({ ...p, from: e.target.value ? eurToCents(e.target.value) : undefined })} placeholder="z. B. 6,00" /></label>
        <label>Pfand (€)<input type="number" inputMode="decimal" step="0.01" min="0" value={centsToEur(p.deposit)} onChange={(e) => setP({ ...p, deposit: e.target.value ? eurToCents(e.target.value) : undefined })} placeholder="z. B. 1,00" /></label>
        <MediaUpload kind="image" value={p.img} onChange={(url) => setP((prev) => ({ ...prev, img: url }))} onUpload={onUpload} onError={setErr} />
        <MediaUpload kind="video" value={p.video} onChange={(url) => setP((prev) => ({ ...prev, video: url }))} onUpload={onUpload} onError={setErr} />
        <label>Allergene-Codes<input value={p.codes} onChange={(e) => setP({ ...p, codes: e.target.value })} placeholder="A1, C, G · 4, 7" /></label>
        <label>Tag (optional)<input value={p.tag || ''} onChange={(e) => setP({ ...p, tag: e.target.value })} placeholder="V / Vegan" /></label>
        <label className="span2">Beschreibung<textarea value={p.desc} onChange={(e) => setP({ ...p, desc: e.target.value })} rows={2} /></label>
        <label className="check"><input type="checkbox" checked={p.active} onChange={(e) => setP({ ...p, active: e.target.checked })} /> Aktiv</label>
      </div>

      {(p.img || p.video) && <div className="adm-preview" aria-label="Vorschau">
        {p.video ? <video src={p.video} poster={p.img || undefined} controls muted playsInline preload="metadata" /> : <img src={p.img || ''} alt="" />}
        <p>{p.video ? 'Video-Vorschau' : 'Bild-Vorschau'} – wird auf der Produktseite angezeigt.</p>
      </div>}
      <h3>Auswahlgruppen</h3>
      {p.groups.map((g, i) => (
        <div className="adm-group" key={i}>
          <div className="adm-form grid">
            <label>Gruppenname<input value={g.label} onChange={(e) => setGroup(i, { label: e.target.value })} /></label>
            <label>Typ
              <select value={g.type} onChange={(e) => setGroup(i, { type: e.target.value as any })}>
                <option value="single">Einzelauswahl</option>
                <option value="multi">Mehrfachaussahl</option>
              </select>
            </label>
            <label className="check"><input type="checkbox" checked={g.type === 'multi' ? g.min > 0 : g.required} onChange={(e) => setGroup(i, g.type === 'multi' ? { min: e.target.checked ? Math.max(1, g.min) : 0 } : { required: e.target.checked })} /> Pflichtauswahl</label>
            <label className="check"><input type="checkbox" checked={!!g.absolute} onChange={(e) => setGroup(i, { absolute: e.target.checked })} /> Preis ersetzt Basispreis</label>
            <label>Min.<input type="number" value={g.min} onChange={(e) => setGroup(i, { min: +e.target.value })} /></label>
            <label>Max.<input type="number" value={g.max} onChange={(e) => setGroup(i, { max: +e.target.value })} /></label>
            <button className="adm-btn sm" type="button" onClick={() => setP((prev) => ({ ...prev, groups: prev.groups.filter((_, j) => j !== i) }))}>Gruppe entfernen</button>
            <button className="adm-btn sm" type="button" onClick={async () => {
              try { await api('/api/admin/group-templates', { method: 'POST', csrf, body: { ...g, id: 'tmp' } }); onTemplatesChanged(); setErr(''); }
              catch (ex: any) { setErr(ex.message); }
            }}>Als Vorlage speichern</button>
          </div>
          <ul className="adm-options">
            {g.options.map((o, j) => (
              <li key={j}>
                <input value={o.label} onChange={(e) => setOption(i, j, { label: e.target.value })} placeholder="Option" aria-label="Option" />
                <input type="number" inputMode="decimal" step="0.01" min="0" value={centsToEur(o.price)} onChange={(e) => setOption(i, j, { price: eurToCents(e.target.value) })} placeholder="Aufpreis (€)" aria-label="Aufpreis in Euro" />
                <input value={o.codes || ''} onChange={(e) => setOption(i, j, { codes: e.target.value })} placeholder="Allergene" aria-label="Allergene" />
                <label className="check"><input type="checkbox" checked={o.active} onChange={(e) => setOption(i, j, { active: e.target.checked })} /> aktiv</label>
                <button type="button" className="adm-btn sm" onClick={() => setP((prev) => ({ ...prev, groups: prev.groups.map((gg, gi) => gi === i ? { ...gg, options: gg.options.filter((_, oj) => oj !== j) } : gg) }))}>×</button>
              </li>
            ))}
          </ul>
          <button className="adm-btn sm" type="button" onClick={() => setP((prev) => ({ ...prev, groups: prev.groups.map((gg, gi) => gi === i ? { ...gg, options: [...gg.options, { label: '', price: 0, active: true }] } : gg) }))}>+ Option</button>
        </div>
      ))}
      <div className="adm-row" style={{ marginTop: 12 }}>
        <button className="adm-btn" type="button" onClick={() => setP((prev) => ({ ...prev, groups: [...prev.groups, { id: 'g' + Date.now(), label: 'Neue Auswahl', type: 'multi', required: false, min: 0, max: 5, def: [], options: [] }] }))}>+ Neue Auswahlgruppe</button>
        {templates.length > 0 && <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>Vorlage einfügen
          <select id="group-template" aria-label="Vorlage einfügen" defaultValue="">
            <option value="">— Vorlage wählen —</option>
            {templates.map((tpl) => <option key={tpl.id} value={tpl.id}>{tpl.label} ({tpl.options.length} Optionen)</option>)}
          </select>
          <button className="adm-btn gold" type="button" onClick={() => {
            const sel = document.getElementById('group-template') as HTMLSelectElement | null;
            const tpl = templates.find((g) => g.id === sel?.value);
            if (!tpl) return;
            setP((prev) => ({ ...prev, groups: [...prev.groups, { ...JSON.parse(JSON.stringify(tpl)), id: 'g' + Date.now() }] }));
          }}>Einfügen</button>
        </label>}
      </div>

      <div className="adm-row">
        <button className="adm-btn gold" onClick={() => onSave({ ...p, groups: p.groups.map((group) => ({ ...group, def: group.def.filter((label) => group.options.some((option) => option.label === label)) })) })}>Speichern</button>
        <button className="adm-btn" onClick={onClose}>Abbrechen</button>
      </div>
    </section>
  );
}

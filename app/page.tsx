// @ts-nocheck
'use client';

import { useEffect, useRef, useState } from 'react';
import { DeliveryLoading } from './components/HeroScene';
import SiteFooter from './components/SiteFooter';
import { isOpenAt, parseBerlinSlot } from '@/lib/admin/hours';
import { publicCatalog } from '@/lib/public-catalog';
import { splitOrderCode } from '@/lib/order-code';
import { PRODUCT_IMAGES as PIMG } from '../lib/product-images';
import {
  PHONE, TEL, eur, esc, LEGA, LEGZ, SAUCES, DRESS, VIS, bowl,
  ZONES, berlin, normalize, initialSel,
  chosen, unitPrice, summary, priceLabel, codeTxt, codesHTML, codeShown,
  expand, LAUNCH, PLZOF,
} from '../lib/data';

/* Döner Station – Website: Speisekarte, Warenkorb, Bestellung (React/Next-Port) */

const $ = (s: string) => document.querySelector(s) as any;
const CFG: any = (typeof window !== 'undefined' && (window as any).DS_CONFIG) || {};

const TIMG: Record<string, string> = {
  signature: 'img/cat-signature.webp', klassik: 'img/cat-klassik.webp', lahmacun: 'img/cat-lahmacun.webp',
  streetfood: 'img/cat-streetfood.webp', bowls: 'img/cat-bowls.webp', calzone: 'img/cat-calzone.webp',
  fingerfood: 'img/cat-fingerfood.webp', burger: 'img/cat-burger.webp', teller: 'img/cat-teller.webp',
  beilagen: 'img/cat-beilagen.webp', getraenke: 'img/cat-getraenke.webp',
};
const TPOS: Record<string, string> = {
  klassik: '50% 55%', lahmacun: '55% 50%', streetfood: '50% 55%', bowls: '50% 55%', calzone: '50% 50%',
  fingerfood: '45% 50%', burger: '50% 45%', teller: '45% 50%', beilagen: '50% 50%', getraenke: '50% 50%',
};
const PVID: Record<string, string> = { duerum: 'v-duerum', lahmacun: 'v-lahmacun', 'lahmacun-huhn': 'v-lahmacun', manhattan: 'v-manhattan' };
const BACKBTN = '<button class="back" type="button" data-act="close"><span aria-hidden="true">←</span> Zurück</button>';
const ST_TXT: Record<string, string> = {
  zahlung_ausstehend: 'Wartet auf Zahlungsbestätigung.', zahlung_abgebrochen: 'Zahlungsvorgang abgelaufen.',
  neu: 'Eingegangen. Wir bestätigen deine Bestellung gleich.', angenommen: 'In Zubereitung.',
  zubereitung: 'In Zubereitung.', in_bearbeitung: 'In Zubereitung.', bereit: 'Fertig zur Abholung.',
  fertig: 'In Zubereitung.', unterwegs: 'Dein Fahrer ist losgefahren.',
  abgeschlossen: 'Abgeschlossen. Guten Appetit!', abgelehnt: 'Leider abgelehnt.', storniert: 'Storniert.',
};
const ERR: Record<string, string> = {
  not_launched: 'Online-Bestellungen sind gerade nicht möglich. Ruf uns gern an: ' + PHONE + '.',
  paused: 'Wir nehmen gerade keine Online-Bestellungen an. Ruf uns gern an: ' + PHONE + '.',
  closed: 'Wir haben gerade geschlossen. Online-Bestellungen sind Mo–Sa 11:30–21:00 Uhr möglich.',
  delivery_closed: 'Lieferungen sind gerade nicht möglich (Mo–Sa 17:00–21:00 Uhr). Wähle Abholung oder ruf uns an.',
  outside_area: 'Dieser Ort liegt außerhalb unserer Liefergebiete.',
  invalid_address: 'Bitte prüfe Straße, Hausnummer und Postleitzahl.',
  below_min: 'Der Mindestbestellwert für deine Zone ist noch nicht erreicht.',
  cash_too_low: 'Der Geldschein ist kleiner als der Gesamtbetrag.',
  too_many: 'Von dieser Telefonnummer kamen gerade mehrere Bestellungen. Bitte ruf uns an: ' + PHONE + '.',
  invalid_name: 'Bitte gib deinen Namen an.', invalid_phone: 'Bitte gib eine gültige Telefonnummer an.',
  delivery_cash_only: 'Bei Lieferung ist nur Barzahlung möglich.',
};
const WD_DE: Record<string, string> = { Mon: 'Mo', Tue: 'Di', Wed: 'Mi', Thu: 'Do', Fri: 'Fr', Sat: 'Sa', Sun: 'So' };

function hm(t: string) { const p = String(t).split(':'); return (+p[0]) * 60 + (+p[1] || 0); }
function fmtDate(d: string) { const p = String(d).split('-'); return p[2] + '.' + p[1] + '.' + p[0]; }
function bDay(off: number) {
  const o: any = {};
  const today = berlin().date;
  const day = new Date(Date.parse(today + 'T12:00:00Z') + off * 864e5);
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' })
      .formatToParts(day).forEach((p) => { o[p.type] = p.value; });
    return { date: o.year + '-' + o.month + '-' + o.day, wd: o.weekday, dm: o.day + '.' + o.month + '.' };
  } catch (e) {
    const d = day;
    return { date: d.toISOString().slice(0, 10), wd: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()], dm: ('0' + d.getDate()).slice(-2) + '.' + ('0' + (d.getMonth() + 1)).slice(-2) + '.' };
  }
}
function slotHours(mode: string) { const a: number[] = []; const h0 = mode === 'Lieferung' ? 17 : 12; for (let h = h0; h <= 20; h++) a.push(h); return a; }

export default function Home() {
  const [, setTick] = useState(0);
  const [heroPhotoLoading, setHeroPhotoLoading] = useState(false);
  const heroPhotoRef = useRef<HTMLImageElement>(null);
  const refresh = () => setTick((t) => t + 1);
  // Re-Render ohne Scroll-/Fokusverlust im offenen Panel (Sheet oder Warenkorb).
  function refreshKeep(panel: 'sheet' | 'cart') {
    const el = panel === 'cart' ? cartRef.current : sheetRef.current;
    const st = el ? el.scrollTop : 0;
    const a = document.activeElement as HTMLElement | null;
    const fk = a && a.getAttribute ? (a.getAttribute('data-g') || a.id || '') : '';
    refresh();
    requestAnimationFrame(() => {
      const el2 = panel === 'cart' ? cartRef.current : sheetRef.current;
      if (el2) el2.scrollTop = st;
      if (fk) {
        const q = panel === 'cart' ? '#cartPanel' : '#sheetPanel';
        const t = document.querySelector(q + ' [data-g="' + CSS.escape(fk) + '"]') || (fk && !fk.includes(' ') ? document.querySelector(q + ' #' + CSS.escape(fk)) : null);
        if (t) (t as HTMLElement).focus({ preventScroll: true });
      }
    });
  }
  const sheetRef = useRef<HTMLDivElement>(null);
  const cartRef = useRef<HTMLDivElement>(null);
  const toastTimer = useRef<any>(null);
  const dialogTrigger = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('motion-enter');
        observer.unobserve(entry.target);
      }
    }, { rootMargin: '0px 0px -24px 0px' });

    document.querySelectorAll('[data-motion="reveal"]').forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, []);

  // Mutable store mirroring the original script's globals.
  const S = useRef<any>(null);
  if (!S.current) {
    S.current = {
      ST: { pick: '', mode: 'Abholung', ort: '', street: '', hnr: '', plz: '', name: '', phone: '', email: '', note: '', pay: 'Bar', cash: '', when: '', timing: 'sofort' },
      cart: [] as any[], LAST: null as any, SHOP: null as any, catalogError: false, SOLD: {} as Record<string, number>,
      ACT: null as string | null, cur: null as any, pend: null as any, step: 1, busy: false,
      modeEdit: false, backY: null as number | null, lastStatus: null as any, stTimer: null as any,
      minimumAttempt: null as number | null, acceptedRequest: null as string | null,
      KM: null as number | null, ADDRWARN: '', ORIGIN: null as any, visN: 0, checkout: null as any, checkoutIntent: null as any, emailNotice: '', stripePay: null as any, stripeEls: null as any,
    };
  }
  const { ST } = S.current;
  const SHOP = S.current.SHOP, SOLD = S.current.SOLD, LAST = S.current.LAST;

function slots(mode: string) {
  const now = Date.now();
  const cacheKey = [mode, Math.floor(now / 60_000), testOn()].join(':');
  const cache = S.current.slotCache;
  if (cache?.shop === S.current.SHOP && cache.key === cacheKey) return cache.slots;
  const out: any[] = [];
  const key = mode === 'Lieferung' ? 'delivery' : 'pickup';
  const shop = S.current.SHOP;
  const hours = shop?.hours?.[key];
  const pausedUntil = Date.parse(shop?.[key + '_manual_off_until'] || '');
  const openUntil = Date.parse(shop?.[key + '_manual_on_until'] || '');
  for (let d = 0; d < 45 && out.length < 6; d++) {
    const b = bDay(d); if (!testOn() && b.date < launchDate()) continue;
    const g: any = { label: d === 0 ? 'Heute' : (d === 1 ? 'Morgen, ' + WD_DE[b.wd] + ' ' + b.dm : WD_DE[b.wd] + ' ' + b.dm), items: [] };
    const hoursList = hours && !testOn() ? Array.from({ length: 24 }, (_, hour) => hour) : slotHours(mode);
    hoursList.forEach((hour) => {
      const t = String(hour).padStart(2, '0') + ':00';
      const value = b.date + ' ' + t;
      const slot = parseBerlinSlot(value);
      if (!slot || slot.getTime() < now + 55 * 60_000 || slot.getTime() > now + 45 * 86_400_000) return;
      if (!testOn() && (slot.getTime() < pausedUntil || (hours && !(slot.getTime() < openUntil) && !isOpenAt(hours, slot, shop?.specialHours?.[key], shop?.vacations)))) return;
      g.items.push({ v: value, l: t + ' Uhr' });
    });
    if (g.items.length) out.push(g);
  }
  S.current.slotCache = { shop, key: cacheKey, slots: out };
  return out;
}
function slotValid(v: string, mode: string) { return slots(mode).some((g) => g.items.some((i: any) => i.v === v)); }
function slotLabel(v: string) {
  if (!v) return 'So schnell wie möglich';
  const gs = slots(ST.mode); for (let i = 0; i < gs.length; i++) for (let k = 0; k < gs[i].items.length; k++) if (gs[i].items[k].v === v) return gs[i].label + ', ' + gs[i].items[k].l;
  const p = v.split(' '), d = p[0].split('-'); return d[2] + '.' + d[1] + '.' + d[0] + ', ' + p[1] + ' Uhr';
}
function asapOk() { return ST.mode === 'Lieferung' ? deliveryNow() : openNow(); }
function timingNow() { if (ST.timing !== 'vor' && !asapOk()) return 'vor'; return ST.timing === 'vor' ? 'vor' : 'sofort'; }
  /* ---------- Zeiten ---------- */
  function launchDate() { return (S.current.SHOP && S.current.SHOP.launch_date) || LAUNCH; }
  function testOn() { return (S.current.mounted && window.location.hash === '#test') || !!S.current.SHOP?.test_mode; }
  function started() { return true; }
  function hoursLock() { return !!(S.current.SHOP && S.current.SHOP.hours_lock) && !testOn(); }
  function openNow() {
    if (testOn()) return true;
    if (S.current.SHOP) return !!S.current.SHOP.pickup_enabled;
    return true;
  }
  function deliveryNow() {
    if (testOn()) return true;
    if (S.current.SHOP) return !!S.current.SHOP.delivery_enabled;
    return true;
  }
  function stripeOn() { return !testOn() && !!S.current.SHOP?.stripe_enabled && !!S.current.SHOP?.online_orders; }
  function zonesList() {
    const zones = S.current.SHOP?.zones;
    return Array.isArray(zones) ? zones : ZONES;
  }
  function zoneFor(ort: string) {
    return zonesList().find((zone: any) => zone.places.includes(ort));
  }
  function zone() {
    return ST.mode === 'Lieferung' ? zoneFor(ST.ort) ?? null : null;
  }
  function productById(pid: string) { return S.current.catalog?.byId.get(pid); }
  function sections() { return S.current.catalog?.sections ?? []; }
  function categoryOrder() { return sections().map((section: any) => section.id); }
  function hoursGroups(mode: string): string[] {
    const h = S.current.SHOP?.hours?.[mode === 'Lieferung' ? 'delivery' : 'pickup'];
    if (!h) return [mode === 'Lieferung' ? 'Mo–Sa 17:00–21:00 Uhr' : 'Mo–Sa 11:30–21:00 Uhr'];
    // Mo zuerst, dann Di…So; aufeinanderfolgende Tage mit gleichen Zeiten werden zu einem Bereich zusammengefasst.
    const order = [1, 2, 3, 4, 5, 6, 0];
    const names = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
    const key = (v: any) => (v ? v.open + '–' + v.close : 'geschlossen');
    const groups: { days: number[]; label: string }[] = [];
    for (const d of order) {
      const v = h[d];
      const k = key(v);
      const last = groups[groups.length - 1];
      if (last && last.label === k) last.days.push(d);
      else groups.push({ days: [d], label: k });
    }
    const dayLabel = (days: number[]) => {
      if (days.length === 1) return names[days[0]];
      const first = names[days[0]], last = names[days[days.length - 1]];
      return first + '–' + last;
    };
    return groups.map((g) => g.label === 'geschlossen' ? dayLabel(g.days) + ' geschlossen' : dayLabel(g.days) + ' ' + g.label + ' Uhr');
  }
  function hoursShort(mode: string) {
    return hoursGroups(mode).join(' · ');
  }
  function onlineOn() {
    return testOn() || !!S.current.SHOP?.online_orders;
  }
  function modeDisabled(m: string) {
    if (testOn()) return false;
    const sh = S.current.SHOP; if (!sh) return false;
    if (!S.current.mounted) return false;
    const enabled = m === 'Lieferung' ? sh.delivery_enabled : sh.pickup_enabled;
    return !enabled && slots(m).length === 0;
  }
  function accepting() { return testOn() || !S.current.SHOP || S.current.SHOP.accepting_orders; }
  function avail(p: any) { return !!p && (!p.launch || berlin().date >= (p.launch || launchDate())) && !S.current.SOLD[p.id]; }
  function subtotal() { let t = 0; S.current.cart.forEach((i: any) => { const product = productById(i.pid); if (product) t += unitPrice(product, i.sel) * i.qty; }); return t; }
  function count() { let n = 0; S.current.cart.forEach((i: any) => { n += i.qty; }); return n; }
  function surcharge() { return 0; }
  function reqOn() { if (S.current.SHOP && S.current.SHOP.request_enabled === false) return false; return CFG.lieferanfrage !== false; }
  function reqFloor(z: any) {
    if (!z) return 0; const k = 'request_min_z' + z.id;
    if (S.current.SHOP && S.current.SHOP[k] != null) return +S.current.SHOP[k] || 0;
    const c = CFG.anfrageMin; return c && c[z.id] != null ? +c[z.id] || 0 : 0;
  }
  function reqOk() { const z = zone(); return !!z && reqOn() && subtotal() >= reqFloor(z) && subtotal() > 0; }
  function missing() { const z = zone(); return z ? Math.max(0, z.min - subtotal()) : 0; }
  function requestKey() { return zone()?.id + ':' + subtotal(); }
  function isReq() {
    return missing() > 0 && reqOk() && S.current.acceptedRequest === requestKey();
  }
  function minimumNoticeHTML() {
    const z = zone();
    if (!z || S.current.minimumAttempt !== S.current.step || !missing() || isReq()) return '';

    const canRequest = reqOk();
    const message = 'Für die reguläre Lieferung ab ' + eur(z.min) + ' fehlen noch ' + eur(missing()) + ' Warenwert.';
    return '<div class="req-hint checkout-minimum" id="checkoutMinimum" tabindex="-1" aria-labelledby="checkoutMinimumTitle">' +
      '<h3 id="checkoutMinimumTitle">' + (canRequest ? 'Eine Lieferung können wir trotzdem prüfen' : 'Möchtest du noch etwas dazu?') + '</h3>' +
      '<p>' + message + (canRequest ? ' Du kannst trotzdem unverbindlich anfragen.' :
        reqOn() && reqFloor(z) ? ' Eine Anfrage ist ab ' + eur(reqFloor(z)) + ' möglich.' : '') + '</p>' +
      '<div class="checkout-minimum-actions">' +
        (canRequest ? '<button type="button" class="btn btn-gold" data-act="req-go">Lieferung anfragen</button>' : '') +
        '<button type="button" class="btn btn-line" data-act="checkout-menu">Zur Speisekarte</button>' +
        '<button type="button" class="btn btn-line" data-act="to-pickup">Abholung wählen</button>' +
      '</div></div>';
  }
  function minMsg() {
    const z = zone(), m = missing(); if (!m) return '';
    const f = reqFloor(z);
    return 'Mindestbestellwert für Zone ' + z.id + ': ' + eur(z.min) + ' Warenwert. Es fehlen noch ' + eur(m) + '.' +
      (reqOn() && f && subtotal() < f ? ' Eine Lieferanfrage ist in Zone ' + z.id + ' ab ' + eur(f) + ' Warenwert möglich.' : '');
  }
  function pfand() { let t = 0; S.current.cart.forEach((i: any) => { const p = productById(i.pid); if (p && p.dep) t += p.dep * i.qty; }); return t; }
  function total() { const z = zone(); return subtotal() + pfand() + surcharge() + (z ? z.fee : 0); }

  /* ---------- Persistenz ---------- */
  function readTabValue(key: string) {
    const value = sessionStorage.getItem(key) ?? localStorage.getItem(key);
    localStorage.removeItem(key);
    if (value) sessionStorage.setItem(key, value);
    return value;
  }
  function load() {
    try { const s = readTabValue('ds3-cart'); if (s) S.current.cart = JSON.parse(s).filter((i: any) => i && typeof i.pid === 'string' && Number.isInteger(i.qty) && i.qty > 0); } catch { S.current.cart = []; }
    try {
      localStorage.removeItem('ds3-order');
      const stored = sessionStorage.getItem('ds3-order');
      if (stored) {
        const saved = JSON.parse(stored);
        for (const key of ['pick', 'mode', 'ort', 'pay', 'when', 'timing']) if (typeof saved[key] === 'string') ST[key] = saved[key];
      }
    } catch {}
    try {
      const previous = readTabValue('ds3-last');
      if (previous) S.current.LAST = JSON.parse(previous);
      if (!S.current.LAST || Date.now() - S.current.LAST.at > 12 * 3600e3) {
        S.current.LAST = null;
        sessionStorage.removeItem('ds3-last');
      }
    } catch {}
  }
  function save() {
    try {
      sessionStorage.setItem('ds3-cart', JSON.stringify(S.current.cart));
      const { pick, mode, ort, pay, when, timing } = ST;
      sessionStorage.setItem('ds3-order', JSON.stringify({ pick, mode, ort, pay, when, timing }));
      sessionStorage.setItem('ds3-last', JSON.stringify(S.current.LAST));
    } catch (e) {}
  }

  /* ---------- Render-Hilfen ---------- */
  function tagHTML(p: any) { return p.tag ? '<span class="tag">' + (p.tag === 'V' ? 'vegetarisch' : esc(p.tag)) + '</span>' : ''; }
  function canOpen(p: any) { return avail(p) && (started() || p.groups.length); }
  function sideHTML(p: any) {
    if (S.current.SOLD[p.id]) return '<span class="r-side"><span class="r-price">' + (p.from ? '<small>ab</small>' + eur(p.from) : eur(p.base)) + '</span><span class="r-out">Ausverkauft</span></span>';
    return '<span class="r-side">' + (p.hidePrice ? (p.from ? '<span class="r-price"><small>ab</small>' + eur(p.from) + '</span>' : '') : '<span class="r-price">' + (p.from ? '<small>ab</small>' + eur(p.from) : eur(p.base)) + '</span>') + '<span class="r-add" aria-hidden="true">+</span></span>';
  }
  function rowHTML(p: any) {
    const open = canOpen(p);
    const sizes = p.ladder ? '<span class="sizes">' + p.ladder.map((l: any) => '<span' + (p.rec === l[0] ? ' class="rec"' : '') + '><b>' + esc(l[0]) + '</b>' + eur(l[1]) + '</span>').join('') + '</span>' + (p.rec ? '<span class="rec-note">' + esc(p.rec) + ' = Unsere Empfehlung</span>' : '') : '';
    const city = p.city ? '<span class="r-city">' + p.city + '</span>' : '';
    const inner = '<span class="r-main"><span class="r-name">' + city + esc(p.name) + tagHTML(p) + '</span>' + (p.desc ? '<span class="r-desc">' + esc(p.desc) + '</span>' : '') +
      '<span class="r-meta">' + sizes + codesHTML(codeShown(p.codes)) + '</span></span>' + sideHTML(p);
    return open ? '<button type="button" class="row" data-act="open-product" data-pid="' + esc(p.id) + '" aria-label="' + esc(p.name) + ' wählen">' + inner + '</button>' : '<div class="row locked">' + inner + '</div>';
  }
  function secById(id: string) { return sections().filter((s: any) => s.id === id)[0]; }
  function secItems(id: string) { return (S.current.catalog?.products ?? []).filter((p: any) => p.sec === id); }
  function minPrice(id: string) {
    const v = secItems(id).map((p: any) => p.from || p.base).filter((x: number) => x > 0);
    return v.length ? Math.min.apply(null, v) : 0;
  }
  function renderMenuHTML() {
    let h = '';
    sections().forEach((s: any) => {
      const items = secItems(s.id), hid = s.id === S.current.ACT ? '' : ' hidden';
      if (s.sig) {
        const t = esc(s.title).replace(/Signature/, '<span>Signature</span>');
        h += '<section id="' + esc(s.id) + '" class="msec sig"' + hid + '><header class="sig-h"><p class="eyebrow">Exklusiv bei Döner Station</p><h2 class="wide">' + t + '</h2><p class="sig-sub">' + esc(s.note) + '</p>' +
          (s.extra ? '<p class="sig-extra">' + esc(s.extra) + '</p>' : '') + '</header><div class="rows">' + items.map(rowHTML).join('') + '</div></section>';
        return;
      }
      h += '<section id="' + esc(s.id) + '" class="msec"' + hid + '><header class="msec-h"><p class="eyebrow">Speisekarte</p><h2 class="wide">' + esc(s.title) + '</h2>' + (s.note ? '<p>' + esc(s.note) + '</p>' : '') + '</header><div class="rows">' + items.map(rowHTML).join('') + '</div></section>';
    });
    return h;
  }
  function tileHTML(id: string) {
    const s = secById(id); if (!s) return '';
    const mp = minPrice(id), on = id === S.current.ACT ? ' on' : '';
    const meta = [s.sig ? secItems(id).length + ' Kreationen' : '', mp ? 'ab ' + eur(mp) : ''].filter(Boolean).join(' · ');
    const go = '<span class="t-go" aria-hidden="true">→</span>';
    if (s.sig) return '<button type="button" class="tile feat' + on + '" data-act="cat" data-c="' + esc(id) + '"><span class="t-media"><img src="' + TIMG[id] + '" alt="Chicago Kebab mit Zwiebelringen, Cocktail- und BBQ-Soße"></span><span class="t-badge">Exklusiv bei Döner Station</span><span class="t-body"><span class="t-txt"><span class="t-name">' + esc(s.title).replace(/Signature/, '<span>Signature</span>') + '</span><span class="t-meta">' + meta + '</span></span>' + go + '</span></button>';
    if (TIMG[id]) return '<button type="button" class="tile' + on + '" data-act="cat" data-c="' + esc(id) + '"><img src="' + TIMG[id] + '" alt="" loading="lazy"' + (TPOS[id] ? ' style="object-position:' + TPOS[id] + '"' : '') + '><span class="t-body"><span class="t-txt"><span class="t-name">' + esc(s.nav) + '</span><span class="t-meta">' + meta + '</span></span>' + go + '</span></button>';
    return '<button type="button" class="tile typo' + on + '" data-act="cat" data-c="' + esc(id) + '"><span class="t-big" aria-hidden="true">' + esc(s.nav) + '</span><span class="t-body"><span class="t-txt"><span class="t-name">' + esc(s.nav) + '</span><span class="t-meta">' + meta + '</span></span>' + go + '</span></button>';
  }
  function renderTilesHTML() {
    const pics = categoryOrder().filter((id) => Object.hasOwn(TIMG, id)), rest = categoryOrder().filter((id) => !Object.hasOwn(TIMG, id));
    return '<div class="t-main">' + pics.map(tileHTML).join('') + '</div>' + (rest.length ? '<div class="t-sm">' + rest.map(tileHTML).join('') + '</div>' : '');
  }
  function renderNavHTML() {
    return categoryOrder().map((id) => { const s = secById(id); return s ? '<button type="button" class="' + (id === S.current.ACT ? 'on' : '') + '" data-act="cat" data-c="' + esc(id) + '"' + (id === S.current.ACT ? ' aria-current="true"' : '') + '>' + esc(s.nav) + '</button>' : ''; }).join('');
  }
  function renderKarteHTML() {
    const order = categoryOrder(), i = order.indexOf(S.current.ACT), nx = secById(order[(i + 1) % order.length]);
    return S.current.ACT && nx ? '<button class="btn btn-line" type="button" data-act="goto" data-t="kategorien">Alle Kategorien</button><button class="btn btn-dark" type="button" data-act="cat" data-c="' + esc(nx.id) + '">Weiter: ' + esc(nx.nav) + ' →</button>' : '';
  }
  // Fixierte Kategorie-Leiste nur zeigen, solange die Produkte unter dem
  // Hauptmenü liegen (nicht bei den Kacheln, nicht am Seitenende).
  function updateBar() {
    const m = document.getElementById('menu');
    const hd = document.querySelector('header');
    if (!S.current.ACT || !m || m.hidden || !hd) {
      if (S.current.barOn) { S.current.barOn = false; refresh(); }
      return;
    }
    const tabsH = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--tabs')) || 58;
    const barBottom = hd.getBoundingClientRect().height + tabsH;
    const limit = barBottom + 20;
    // Hysterese: erst bei 40 px Abstand wieder ausblenden, sonst flackert die Leiste.
    const topOk = S.current.barOn ? m.getBoundingClientRect().top <= limit + 40 : m.getBoundingClientRect().top <= limit;
    // Ab „Abholung & Lieferung" wieder ausblenden: sobald deren Kopf die
    // Unterkante der Leiste erreicht, ist die Speisekarte durch.
    const info = document.getElementById('info');
    const infoTop = info ? info.getBoundingClientRect().top : Infinity;
    const pastInfo = S.current.barOn ? infoTop <= barBottom : infoTop <= barBottom + 40;
    const show = topOk && !pastInfo;
    if (show !== !!S.current.barOn) { S.current.barOn = show; refresh(); }
  }
  function setCat(id: string, scroll = true) {
    if (!secById(id)) return;
    S.current.ACT = id;
    try { sessionStorage.setItem('ds3-cat', id); } catch (e) {}
    refresh();
    if (scroll) {
      // Erst nach dem Re-Render scrollen, sonst ist #karte noch hidden.
      // Ziel: sichtbarer Titel knapp unter der fixierten Leiste (scroll-padding
      // und scroll-margin würden sonst 100 px zu viel Abstand erzeugen).
      requestAnimationFrame(() => {
        const title = [...document.querySelectorAll('#menu h2')].find((h) => h.offsetParent !== null) as HTMLElement | undefined;
        const hd = document.querySelector('header');
        if (title && hd) {
          const tabsH = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--tabs')) || 58;
          const target = title.getBoundingClientRect().top + window.scrollY - (hd.getBoundingClientRect().height + tabsH + 12);
          window.scrollTo({ top: Math.max(0, target), behavior: 'smooth' });
        }
        const active = document.querySelector('.nav button.on') as HTMLElement | null;
        const nav = active?.closest('.nav') as HTMLElement | null;
        if (active && nav) nav.scrollTo({ left: active.offsetLeft - nav.clientWidth / 2 + active.clientWidth / 2, behavior: 'smooth' });
      });
    }
  }

  /* ---------- Startbereich ---------- */
  function startZoneHTML() {
    // Bis zum Mount stabil rendern (Server/Client identisch), dann mit Hinweis.
    if (!S.current.mounted) return 'Wähle deinen Ortsteil.';
    const z = zoneFor(ST.ort);
    if (ST.ort === '__andere') return '<span class="warn">Diesen Ort beliefern wir leider nicht.</span><button type="button" class="pickup-btn" data-act="to-pickup">Abholung wählen</button>';
    if (!z) return 'Wähle deinen Ortsteil.';
    return 'Liefergebühr ' + eur(z.fee) +
      (reqOn() ? ' · Auch kleine Bestellungen liefern wir nach Absprache.' : '');
  }
  function ortOptions(selected: string) {
    let o = '<option value="">Ortsteil wählen</option>';
    zonesList().forEach((z: any) => {
      o += '<optgroup label="Zone ' + z.id + '">' + z.places.map((p: string) => '<option value="' + esc(p) + '"' + (selected === p ? ' selected' : '') + '>' + esc(p) + '</option>').join('') + '</optgroup>';
    });
    return o + '<option value="__andere"' + (selected === '__andere' ? ' selected' : '') + '>Anderer Ort</option>';
  }

  /* ---------- Produkt-Fenster ---------- */
  function visHTML(o: any) { return ''; }
  function allgHTML(p: any, sel: any) {
    let h = '<div class="allg"><h3>Allergene &amp; Zusatzstoffe</h3>', c = codeShown(p.codes);
    if (c === '*') h += '<p><b>Allergene auf Anfrage</b> – sprich uns gern an.</p>';
    else {
      const e = expand(c.indexOf('·') < 0 && /^\d/.test(c) ? '· ' + c : c);
      h += '<p><b>' + esc(c) + '</b></p>';
      if (e.a.length) h += '<p>Allergene: ' + esc(e.a.join(', ')) + '</p>';
      if (e.z.length) h += '<p>Zusatzstoffe: ' + esc(e.z.join(', ')) + '</p>';
    }
    const ch = chosen(p, sel).filter((o: any) => o.codes).map((o: any) => o.label + ' (' + codeTxt(o.codes) + ')');
    if (ch.length) h += '<p>Zusätzlich durch deine Auswahl: ' + esc(ch.join(' · ')) + '</p>';
    return h + '</div>';
  }
  function sheetHTML() {
    const cur = S.current.cur; if (!cur) return '';
    const p = cur.p, sel = cur.sel;
    const photo = p.img || PIMG[p.id];
    let h = (photo
      ? '<figure class="p-pic">' + (p.video
        ? '<video src="' + esc(p.video) + '" poster="' + esc(photo) + '" autoplay muted loop playsinline preload="auto" aria-label="Video: ' + esc(p.name) + '" width="640" height="640"></video>'
        : PVID[p.id]
        ? '<video src="img/' + PVID[p.id] + '.mp4" poster="img/' + PVID[p.id] + '.webp" autoplay muted loop playsinline preload="auto" aria-label="Video: ' + esc(p.name) + '" width="640" height="640"></video>'
        : '<img src="' + esc(photo) + '" alt="' + esc(p.name) + '" width="1200" height="800" decoding="async">') + BACKBTN + (p.city ? '<span class="p-badge">Signature Kebab</span>' : '') + '</figure>'
      : '<div class="p-nav">' + BACKBTN + '</div>')
      + '<div class="panel-head"><div><span class="nr">Nr. ' + p.n + (p.city ? ' · Signature ' + p.city : '') + '</span><h2 class="disp" id="sheetTitle" tabindex="-1">' + esc(p.name) + '</h2>' + (p.desc ? '<p class="desc" style="margin-top:6px">' + esc(p.desc) + '</p>' : '') + '</div></div>';
    p.groups.forEach((g: any) => {
      if (g.show && !g.show(sel)) return;
      if (g.ohne) {
        h += '<fieldset class="ohne"><legend>Zutaten · zum Abwählen antippen</legend><div class="opts">' + g.options(sel).map((o: any) => {
          const off = (sel[g.id] || []).indexOf(o.label) > -1;
          return '<label class="opt zut"><input type="checkbox" value="' + esc(o.label) + '" data-g="' + esc(g.id) + '"' + (off ? '' : ' checked') + '><span class="plain"><span><i class="tick" aria-hidden="true"></i>' + esc(o.name || o.label) + '</span></span></label>';
        }).join('') + '</div><p class="gnote">Abgewählte Zutaten erscheinen als „OHNE …“ auf deiner Bestellung.</p></fieldset>';
        return;
      }
      h += '<fieldset><legend>' + esc(g.label) + (g.type === 'multi' ? ((g.min || g.required) ? ' · mindestens ' + Math.max(g.min || 0, Number(!!g.required)) : ' · optional') : (g.required === false ? ' · optional' : '')) + '</legend><div class="opts">';
      if (g.type === 'single' && g.required === false) {
        h += '<label class="opt"><input type="radio" name="g-' + esc(g.id) + '" value="" data-g="' + esc(g.id) + '"' +
          (!(sel[g.id] || []).length ? ' checked' : '') + '><span class="plain">Keine Auswahl</span></label>';
      }
      g.options(sel).forEach((o: any) => {
        const on = (sel[g.id] || []).indexOf(o.label) > -1, v = visHTML(o);
        const pr = g.absolute ? '<span class="pr">' + eur(o.price) + '</span>' : (o.price > 0 ? '<span class="pr">+' + eur(o.price) + '</span>' : '');
        const cd = (o.desc ? '<small class="odesc">' + esc(o.desc) + '</small>' : '') + (o.codes ? '<small>' + esc(codeTxt(o.codes)) + '</small>' : '');
        h += '<label class="opt"><input type="' + (g.type === 'single' ? 'radio' : 'checkbox') + '" name="g-' + esc(g.id) + '" value="' + esc(o.label) + '" data-g="' + esc(g.id) + '"' + (on ? ' checked' : '') + '><span' + (v ? '' : ' class="plain"') + '>' + v + '<span>' + esc(o.label) + pr + cd + '</span></span></label>';
      });
      h += '</div>';
      if (g.id === 'brot') {
        const b = g.options(sel).filter((o: any) => (sel.brot || [])[0] === o.label)[0];
        if (b && b.pic) h += '<figure class="bpic' + (b.photo ? ' photo' : '') + '">' + (b.vid
          ? '<video src="' + b.vid + '" poster="' + b.vposter + '" autoplay muted loop playsinline preload="auto" aria-label="Video: ' + esc(b.label) + '" width="640" height="640"></video>'
          : '<img src="' + b.pic + '"' + (b.pos ? ' style="object-position:' + b.pos + '"' : '') + ' alt="' + esc(b.label) + '" width="1000" height="580" decoding="async">')
          + '<span class="bbadge">Aus eigener Herstellung</span><figcaption><b>' + esc(b.label) + '</b><span>' + esc(b.pdesc) + '</span></figcaption></figure>';
      }
      h += (g.note ? '<p class="gnote">' + esc(g.note) + '</p>' : '') + '</fieldset>';
    });
    h += '<div class="wish"><label for="pNote">Besondere Wünsche · optional</label><textarea id="pNote" rows="2" maxlength="140" placeholder="z. B. extra knusprig, Soße separat" enterKeyHint="done">' + esc(cur.note || '') + '</textarea><small class="counter" id="pNoteCount">' + (cur.note ? cur.note.length : 0) + ' / 140 Zeichen</small></div>';
    h += allgHTML(p, sel);
    if (!started()) h += '<div class="sheet-foot"><button class="btn btn-gold" type="button" disabled>Gerade nicht bestellbar · ' + eur(unitPrice(p, sel)) + '</button></div>';
    else {
      const up = unitPrice(p, sel), tot = up * cur.qty;
      const priceTxt = cur.qty > 1 ? cur.qty + ' × ' + eur(up) + ' = ' + eur(tot) : eur(tot);
      h += '<div class="sheet-foot"><div class="stepper"><button type="button" data-act="sq-dec" aria-label="Weniger"' + (cur.qty <= 1 ? ' disabled' : '') + '>−</button><output aria-live="polite">' + cur.qty + '</output><button type="button" data-act="sq-inc" aria-label="Mehr"' + (cur.qty >= 20 ? ' disabled' : '') + '>+</button></div>' +
        '<button class="btn btn-gold" type="button" data-act="add-cart">In den Warenkorb · ' + priceTxt + '</button></div>';
    }
    return h;
  }
  function needMode() { return !ST.pick || (ST.mode === 'Lieferung' && !zoneFor(ST.ort)); }
  function modeHTML() {
    const li = ST.pick === 'Lieferung', z = zoneFor(ST.ort), ok = ST.pick && (!li || z);
    let h = '<div class="p-nav"><button class="back" type="button" data-act="m-back"><span aria-hidden="true">←</span> Zurück</button></div>' +
      '<div class="panel-head"><h2 class="disp" id="sheetTitle" tabindex="-1">Wie möchtest du bestellen?</h2></div>';
    if (S.current.pend) {
      const q = S.current.pend, up = unitPrice(q.p, q.sel);
      h += '<div class="msum"><b>' + esc(q.p.name) + '</b><span>' + q.qty + ' × ' + eur(up) + ' = ' + eur(up * q.qty) + '</span></div>';
    }
    h += '<div class="pick-row" role="radiogroup" aria-label="Bestellart">' +
      '<button type="button" class="pk" role="radio" data-act="m-mode" data-m="Lieferung" aria-checked="' + li + '">' + $('#tabLi')?.innerHTML + '</button>' +
      '<button type="button" class="pk" role="radio" data-act="m-mode" data-m="Abholung" aria-checked="' + (ST.pick === 'Abholung') + '">' + $('#tabAb')?.innerHTML + '</button></div>';
    if (li) {
      h += '<div class="pick-li" style="margin-top:16px"><label for="mOrt">Lieferadresse · Ortsteil</label><select id="mOrt" data-bind="ort">' + ortOptions(ST.ort) + '</select><p class="zline">' +
        (ST.ort === '__andere' ? '<span class="warn">Außerhalb unserer Liefergebiete. Eine Lieferung ist leider nicht möglich.</span><button type="button" class="pickup-btn" data-act="to-pickup">Gerne zur Abholung</button>'
          : z ? 'Liefergebühr ' + eur(z.fee)
            : 'Wähle deinen Ortsteil.') + '</p></div>';
    }
    h += '<div class="sheet-foot"><button class="btn btn-gold block" type="button" data-act="m-ok"' + (ok ? '' : ' disabled') + '>Weiter · in den Warenkorb</button></div>';
    return h;
  }
  function showMode() { S.current.showMode = true; refresh(); }
  function tryAdd(p: any, sel: any, qty: number, note: string) {
    if (needMode()) { S.current.pend = { p, sel, qty, note, back: !!S.current.cur }; showMode(); return; }
    addToCart(p, sel, qty, note); closeAll(); toast(p.name + ' hinzugefügt');
  }
  function openProduct(pid: string) {
    const p = productById(pid); if (!p || !avail(p)) return;
    if (!p.groups.length && !(p.img || PIMG[p.id])) { if (started()) tryAdd(p, {}, 1, ''); return; }
    S.current.cur = { p, sel: initialSel(p), qty: 1, note: '' };
    S.current.showMode = false; refresh();
  }

  /* ---------- Warenkorb und Kasse ---------- */
  function addToCart(p: any, sel: any, qty: number, note: string) {
    note = (note || '').trim().slice(0, 140);
    const key = p.id + '|' + JSON.stringify(sel) + '|' + note;
    const f = S.current.cart.filter((i: any) => i.key === key)[0];
    if (f) f.qty = Math.min(f.qty + qty, 20); else S.current.cart.push({ key, pid: p.id, sel: JSON.parse(JSON.stringify(sel)), qty, note });
    save(); refresh();
  }
  function lineHTML(i: any, idx: number, edit: boolean) {
    const p = productById(i.pid);
    if (!p) return '<li class="line"><p>Dieser Artikel ist derzeit nicht verfügbar.</p>' +
      (edit ? '<button class="link" type="button" data-act="remove" data-i="' + idx + '">Entfernen</button>' : '') + '</li>';
    const s = summary(p, i.sel), u = unitPrice(p, i.sel);
    const codes = edit ? '' : '<span class="codes">' + esc(codeTxt(codeShown(p.codes))) + '</span>' + chosen(p, i.sel).filter((o: any) => o.codes).map((o: any) => '<span class="codes">' + esc(o.label) + ': ' + esc(codeTxt(o.codes)) + '</span>').join('');
    const warn = !avail(p) ? '<small class="miss">Zurzeit nicht verfügbar – bitte entfernen</small>' : '';
    return '<li class="line"><div><b><span class="nr">Nr. ' + p.n + '</span>' + (edit ? '' : i.qty + '× ') + esc(p.name) + '</b>' + (s ? '<small>' + esc(s) + '</small>' : '') + (i.note ? '<small class="inote">Wunsch: ' + esc(i.note) + '</small>' : '') + warn + codes + '</div><div class="lp">' + eur(u * i.qty) + '</div>' +
      (edit ? '<div class="ctl"><div class="stepper"><button type="button" data-act="q-dec" data-i="' + idx + '" aria-label="Weniger"' + (i.qty <= 1 ? ' disabled' : '') + '>−</button><output aria-live="polite">' + i.qty + '</output><button type="button" data-act="q-inc" data-i="' + idx + '" aria-label="Mehr"' + (i.qty >= 20 ? ' disabled' : '') + '>+</button></div><button class="link" type="button" data-act="remove" data-i="' + idx + '">Entfernen</button></div>' : '') + '</li>';
  }
  function sumHTML() {
    const sub = subtotal(), z = zone(), fee = z ? z.fee : 0;
    return '<div class="sum"><div><span>Warenwert</span><span>' + eur(sub) + '</span></div>' +
      (z ? '<div><span>Liefergebühr Zone ' + z.id + '</span><span>' + eur(fee) + '</span></div>' : '') +
      (pfand() ? '<div><span>Pfand</span><span>' + eur(pfand()) + '</span></div>' : '') +
      '<div class="tot"><span>Gesamtpreis inkl. MwSt.</span><span>' + eur(sub + fee + pfand()) + '</span></div></div>';
  }
  function stepsHTML() {
    const L = ['Warenkorb', 'Lieferung & Daten', 'Übersicht', onlineOn() ? 'Bestätigung' : 'Abschluss'];
    return '<p class="vh">Schritt ' + S.current.step + ' von 4</p><div class="steps" role="list" aria-label="Bestellfortschritt">' + L.map((l, i) => {
      const n = i + 1;
      const cls = n === S.current.step ? 'on' : (n < S.current.step ? 'done' : '');
      return '<span class="' + cls + '" role="listitem"' + (n === S.current.step ? ' aria-current="step"' : '') + '><i aria-hidden="true">' + (n < S.current.step ? '✓' : n) + '</i><b>' + esc(l) + '</b></span>';
    }).join('') + '</div>';
  }
  function zoneBox() {
    const z = zone();
    if (ST.mode !== 'Lieferung') return '<span>Abholung am Kaufland, Brenkhäuser Straße 14. Zahlung bar oder mit EC-Karte.</span>';
    if (ST.ort === '__andere') return '<span class="warn">Diesen Ort beliefern wir leider nicht.</span><button type="button" class="pickup-btn" data-act="to-pickup">Abholung wählen</button>';
    if (!z) return '<span>Wähle im nächsten Schritt deinen Ortsteil.</span>';
    return '<span>Lieferung nach ' + esc(ST.ort) + ' · Gebühr ' + eur(z.fee) + '</span>';
  }
  function whenHTML(start?: boolean) {
    // Zeitabhängige Slots erst nach dem Mount rendern (Server-/Client-Uhr sonst #418).
    if (!S.current.mounted) return '<div class="whn' + (start ? '' : ' field') + '"><span class="lab">Wann?</span><p class="gnote">Lade verfügbare Zeiten …</p></div>';
    const t = timingNow(), ok = asapOk(), gs = slots(ST.mode), li = ST.mode === 'Lieferung';
    let h = '<div class="whn' + (start ? '' : ' field') + '"><span class="lab">Wann?</span><div class="seg" role="group" aria-label="Zeitpunkt">' +
      '<button type="button" data-act="timing" data-t="sofort" aria-pressed="' + (t === 'sofort') + '"' + (ok ? '' : ' disabled') + '>Sofort</button>' +
      '<button type="button" data-act="timing" data-t="vor" aria-pressed="' + (t === 'vor') + '">Vorbestellen</button></div>';
    if (t === 'vor' && gs.length) {
      const d = (ST.when || '').split(' ')[0], tm = (ST.when || '').split(' ')[1];
      const g = gs.find((entry: any) => entry.items[0].v.split(' ')[0] === d);
      h += '<div class="whn-sel"><label class="whn-f"><span class="lab">Tag</span><select data-when="day" aria-label="Tag"><option value="">Tag wählen</option>' + gs.map((x: any) => '<option value="' + x.items[0].v.split(' ')[0] + '"' + (x.items[0].v.split(' ')[0] === d ? ' selected' : '') + '>' + esc(x.label) + '</option>').join('') + '</select></label>' +
        '<label class="whn-f"><span class="lab">Uhrzeit</span><select data-when="time" aria-label="Uhrzeit"' + (g ? '' : ' disabled') + '><option value="">Uhrzeit wählen</option>' + (g?.items ?? []).map((i: any) => '<option value="' + i.v.split(' ')[1] + '"' + (i.v.split(' ')[1] === tm ? ' selected' : '') + '>' + esc(i.l) + '</option>').join('') + '</select></label></div>' +
        '<p class="gnote">Mindestens 1 Stunde im Voraus. Wir bestätigen dir die Uhrzeit.</p>';
    } else if (t === 'vor') {
      h += '<p class="gnote">Gerade sind keine Uhrzeiten frei. Ruf uns gern an: ' + PHONE + '.</p>';
    } else {
      h += '<p class="gnote">Wir bestätigen deine Bestellung und sagen dir, ' + (li ? 'wann sie bei dir ist.' : 'wann du abholen kannst.') + '</p>';
    }
    return h + '</div>';
  }
  function payLabel(p: string) { return p === 'Online' ? 'Online mit Karte über Stripe' : p; }
  function orderOpen() {
    if (!S.current.catalog || S.current.catalogError) return { ok: false, msg: 'Der Katalog ist gerade nicht erreichbar. Bitte versuche es erneut oder ruf uns an.' };
    if (!started()) return { ok: false, msg: 'Online-Bestellungen sind gerade nicht möglich. Ruf uns gern an: ' + PHONE + '.' };
    if (!accepting()) return { ok: false, msg: 'Wir nehmen gerade keine Online-Bestellungen an. Ruf uns gern an: ' + PHONE + '.' };
    if (!ST.when && ST.mode === 'Abholung' && !openNow()) return { ok: false, msg: 'Wir haben gerade geschlossen. Online-Bestellungen sind ' + hoursShort('Abholung') + ' möglich.' };
    if (ST.when && !slotValid(ST.when, ST.mode)) return { ok: false, msg: 'Die gewählte Uhrzeit ist nicht mehr möglich. Bitte wähle eine neue Uhrzeit.' };
    if (timingNow() === 'vor' && !ST.when) return { ok: false, msg: 'Bitte wähle Tag und Uhrzeit für deine Vorbestellung.' };
    if (ST.mode === 'Lieferung' && !zone()) return { ok: false, msg: 'Bitte wähle einen Ortsteil in unserem Liefergebiet.' };
    if (ST.mode === 'Lieferung' && missing() && !isReq()) return { ok: false, msg: minMsg() };
    if (!ST.when && ST.mode === 'Lieferung' && !deliveryNow()) return { ok: false, msg: 'Lieferungen sind ' + hoursShort('Lieferung') + ' möglich. Wähle Abholung oder bestelle zu den Lieferzeiten.' };
    if (ST.pay === 'Online' && (!stripeOn() || isReq())) return { ok: false, msg: 'Bitte wähle eine verfügbare Zahlungsart.' };
    const na = S.current.cart.filter((i: any) => !avail(productById(i.pid)))[0];
    if (na) return { ok: false, msg: (productById(na.pid)?.name ?? 'Ein Artikel') + ' ist gerade nicht verfügbar. Bitte entferne es aus dem Warenkorb.' };
    return { ok: true };
  }
  function validate2() {
    const errs: Record<string, string> = {};
    if (ST.mode === 'Lieferung') {
      if (!ST.ort) errs.ort = 'Bitte wähle deinen Ortsteil.';
      else if (!zone()) errs.ort = 'Dieser Ort liegt außerhalb unserer Liefergebiete. Eine Lieferung ist leider nicht möglich.';
      else if (!ST.street.trim() || !ST.hnr.trim()) errs.street = 'Bitte gib Straße und Hausnummer an.';
      else if (!/^\d{5}$/.test(ST.plz.trim())) errs.plz = 'Bitte gib eine fünfstellige Postleitzahl an.';
      else if (PLZOF[ST.ort] && ST.plz.trim() !== PLZOF[ST.ort]) errs.plz = 'Die Postleitzahl ' + ST.plz.trim() + ' passt nicht zu ' + ST.ort + ' (' + PLZOF[ST.ort] + '). Außerhalb unserer Liefergebiete ist keine Lieferung möglich.';
      else if (missing() && !isReq()) errs.min = minMsg();
    }
    if (ST.pay === 'Online' && (!stripeOn() || isReq())) errs.pay = 'Bitte wähle eine verfügbare Zahlungsart.';
    if (!errs.pay && ST.mode === 'Lieferung' && ST.pay !== 'Bar' && ST.pay !== 'Online') errs.pay = 'Bei Lieferung ist Barzahlung möglich.';
    if (!errs.when && ST.when && !slotValid(ST.when, ST.mode)) errs.when = 'Die gewählte Uhrzeit ist nicht mehr möglich. Bitte wähle eine neue Uhrzeit.';
    if (!errs.when && timingNow() === 'vor' && !ST.when) errs.when = asapOk() ? 'Bitte wähle Tag und Uhrzeit für deine Vorbestellung.' : 'Sofort bestellen ist gerade nicht möglich. Bitte wähle Tag und Uhrzeit für deine Vorbestellung.';
    if (!errs.name && ST.name.trim().length < 2) errs.name = 'Bitte gib deinen Namen an.';
    if (S.current.SHOP?.email_enabled && !ST.email.trim()) errs.email = 'Bitte gib deine E-Mail-Adresse an.';
    else if (ST.email.trim() && !errs.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ST.email.trim())) errs.email = 'Bitte gib eine gültige E-Mail-Adresse an.';
    if (!errs.phone && ST.phone.replace(/\D/g, '').length < 6) errs.phone = 'Bitte gib eine Telefonnummer für Rückfragen an.';
    S.current.fErrs = errs;
    if (!Object.keys(errs).length) { showErr(''); return true; }
    refresh();
    requestAnimationFrame(() => {
      const idMap: Record<string, string> = { ort: 'cOrt', street: 'cStreet', plz: 'cPlz', name: 'cName', phone: 'cPhone', email: 'cEmail' };
      const first = ['ort', 'street', 'plz', 'name', 'phone', 'email', 'pay', 'when', 'min'].filter((k) => errs[k])[0];
      const el = first && idMap[first] ? document.getElementById(idMap[first]) : null;
      if (el) { el.setAttribute('aria-invalid', 'true'); el.focus({ preventScroll: true }); el.scrollIntoView({ block: 'center' }); }
      else { const cp = $('#cartPanel'); if (cp) cp.scrollTop = cp.scrollHeight; }
    });
    return false;
  }
  function showEmailNotice(message: string) {
    S.current.emailNotice = message;
    const notice = $('#checkoutEmailNotice');
    if (notice) { notice.hidden = !message; notice.textContent = message; }
  }

  function showErr(m: string) { const e = $('#err'); if (e) { e.hidden = !m; e.textContent = m || ''; } }
  function checkoutEmailHTML() {
    const required = !!S.current.SHOP?.email_enabled;
    const error = S.current.fErrs?.email;
    return '<div class="field checkout-email">' +
      '<div class="checkout-email-heading"><span class="checkout-email-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7 8 6 8-6"/></svg></span>' +
      '<label for="cEmail">E-Mail-Adresse</label>' + (required ? '' : '<span class="checkout-email-optional">Optional</span>') + '</div>' +
      '<input type="email" id="cEmail" data-bind="email" autocomplete="email" maxlength="254" placeholder="name@beispiel.de"' +
      (required ? ' required' : '') + (error ? ' aria-invalid="true"' : '') +
      ' aria-describedby="cEmailHint' + (error ? ' ferr-email' : '') + '" value="' + esc(ST.email) + '">' +
      (error ? '<p class="ferr" id="ferr-email" role="alert">' + esc(error) + '</p>' : '') +
      '<small id="cEmailHint">' + (required ? 'Hierhin schicken wir den Bestellstatus und bei Bedarf einen Bestätigungslink.' : 'Für Rückfragen zu deiner Bestellung.') + '</small></div>';
  }
  function cartHTML() {
    const step = S.current.step;
    const title = step === 5 ? 'Deine Bestellung' : (step === 4 ? (ST.pay === 'Online' && S.current.stripePay ? 'Karte zahlen' : (onlineOn() ? 'Danke für deine Bestellung' : 'Bestellung abschließen')) : 'Deine Bestellung');
    const bk = (step === 2 || step === 3 || (step === 4 && !onlineOn())) ? '<button class="back" type="button" data-act="step" data-s="' + (step - 1) + '"><span aria-hidden="true">←</span> Zurück</button>' : BACKBTN;
    let h = '<div class="p-nav">' + bk + '</div><div class="panel-head"><h2 class="disp" id="cartTitle" tabindex="-1">' + title + '</h2></div>';
    if (step === 5) return h + statusHTML();
    if (!S.current.cart.length && step !== 4) {
      return h + '<p class="empty">Dein Warenkorb ist leer. Wähle etwas aus der Speisekarte.</p><a class="btn btn-line" style="width:100%" href="tel:' + TEL + '">Lieber anrufen: ' + PHONE + '</a>';
    }
    h += stepsHTML();
    if (step === 1) {
      h += '<ul class="lines">' + S.current.cart.map((i: any, idx: number) => lineHTML(i, idx, true)).join('') + '</ul>' + sumHTML();
      h += '<div class="zres">' + zoneBox() + '</div>' + minimumNoticeHTML() +
        '<p class="note">Lieferung nur in unsere <a href="/#liefergebiete" data-act="close">Liefergebiete</a>. Abholung: bar oder EC-Karte. Lieferung: bar.' +
        (stripeOn() ? ' Bei regulären Bestellungen ist auch Online-Kartenzahlung möglich.' : '') + '</p>' +
        '<div class="actions"><button class="btn btn-gold" type="button" data-act="step" data-s="2">Weiter</button></div>';
    } else if (step === 2) {
      const dn = deliveryNow();
      if (isReq()) h += '<div class="req-hint" style="margin:0 0 14px"><span class="req-tag">Lieferanfrage</span><p>Gib deine Daten ein. Ob die Lieferung klappt, klären wir am Telefon.</p></div>';
      h += '<h3 class="grp-h">Bestellart</h3>';
      if (ST.pick === ST.mode && !S.current.modeEdit) h += '<div class="field mode-sum"><span class="lab">Bestellart</span><div class="msum"><b>' + esc(ST.mode) + '</b>' + (ST.mode === 'Lieferung' ? '<span>' + (dn ? hoursShort('Lieferung') + ' · Bar' + (stripeOn() && !isReq() ? ' oder online mit Karte' : '') : 'gerade nicht möglich') + '</span>' : '<span>Am Kaufland · Bar oder EC-Karte' + (stripeOn() && !isReq() ? ' oder online mit Karte' : '') + '</span>') + '<button type="button" class="linkbtn" data-act="mode-edit">Ändern</button></div></div>';
      else h += '<div class="field"><span class="lab">Abholung oder Lieferung</span><div class="opts">' +
        '<label class="opt"><input type="radio" name="cmode" value="Abholung"' + (ST.mode === 'Abholung' ? ' checked' : '') + '><span class="plain"><span>Abholung<small>Am Kaufland · Bar oder EC-Karte' + (stripeOn() && !isReq() ? ' oder online mit Karte' : '') + '</small></span></span></label>' +
        '<label class="opt"><input type="radio" name="cmode" value="Lieferung"' + (ST.mode === 'Lieferung' ? ' checked' : '') + '><span class="plain"><span>Lieferung<small>' + (dn ? hoursShort('Lieferung') + ' · Bar' + (stripeOn() && !isReq() ? ' oder online mit Karte' : '') : hoursShort('Lieferung') + ' · gerade nicht möglich') + '</small></span></span></label></div></div>';
      if (ST.mode === 'Lieferung') {
        h += '<h3 class="grp-h">Lieferadresse</h3>';
        let o = '<option value="">Bitte wählen</option>';
        zonesList().forEach((z: any) => { o += '<optgroup label="Zone ' + z.id + '">' + z.places.map((p: string) => '<option value="' + esc(p) + '"' + (ST.ort === p ? ' selected' : '') + '>' + esc(p) + '</option>').join('') + '</optgroup>'; });
        o += '<option value="__andere"' + (ST.ort === '__andere' ? ' selected' : '') + '>Anderer Ort</option>';
        const fe = (k: string) => S.current.fErrs && S.current.fErrs[k] ? '<p class="ferr" id="ferr-' + k + '" role="alert">' + esc(S.current.fErrs[k]) + '</p>' : '';
        const ai = (k: string) => S.current.fErrs && S.current.fErrs[k] ? ' aria-invalid="true" aria-describedby="ferr-' + k + '"' : '';
        h += '<div class="field"><label for="cOrt">Ortsteil</label><select id="cOrt" data-bind="ort"' + ai('ort') + '>' + o + '</select>' + fe('ort') + '</div>' +
          '<div class="frow"><div class="field"><label for="cStreet">Straße</label><input type="text" id="cStreet" data-bind="street" autocomplete="address-line1" maxlength="100" placeholder="z. B. Brenkhäuser Straße" enterKeyHint="next"' + ai('street') + ' value="' + esc(ST.street) + '">' + fe('street') + '</div><div class="field"><label for="cHnr">Hausnummer</label><input type="text" id="cHnr" data-bind="hnr" maxlength="10" placeholder="z. B. 14a" enterKeyHint="next"' + ai('street') + ' value="' + esc(ST.hnr) + '"></div></div>' +
          '<div class="frow2"><div class="field"><label for="cPlz">PLZ</label><input type="text" id="cPlz" data-bind="plz" inputmode="numeric" autocomplete="postal-code" maxlength="5" pattern="[0-9]{5}" placeholder="37671" enterKeyHint="next"' + ai('plz') + ' value="' + esc(ST.plz) + '">' + fe('plz') + '</div><div class="field"><span class="lab">Lieferzone</span><div class="zres" id="cZone" style="padding:9px 12px">' + (zone() ? 'Zone ' + zone().id + ' · Gebühr ' + eur(zone().fee) : '–') + '</div></div></div>';
      }
      h += '<h3 class="grp-h">Wann?</h3>' + whenHTML();
      if (S.current.fErrs && S.current.fErrs.when) h += '<p class="ferr" id="ferr-when" role="alert">' + esc(S.current.fErrs.when) + '</p>';
      h += '<h3 class="grp-h">Deine Daten</h3>' + '<div class="field"><label for="cName">Name</label><input type="text" id="cName" data-bind="name" autocomplete="name" inputmode="text" maxlength="80" placeholder="Vor- und Nachname" enterKeyHint="next"' + (S.current.fErrs && S.current.fErrs.name ? ' aria-invalid="true" aria-describedby="ferr-name"' : '') + ' value="' + esc(ST.name) + '">' + (S.current.fErrs && S.current.fErrs.name ? '<p class="ferr" id="ferr-name" role="alert">' + esc(S.current.fErrs.name) + '</p>' : '') + '</div>' +
        checkoutEmailHTML() +
        '<div class="field"><label for="cPhone">Telefonnummer für Rückfragen</label><input type="tel" id="cPhone" data-bind="phone" autocomplete="tel" inputmode="tel" maxlength="40" placeholder="05271 / 123456" enterKeyHint="next"' + (S.current.fErrs && S.current.fErrs.phone ? ' aria-invalid="true" aria-describedby="ferr-phone"' : '') + ' value="' + esc(ST.phone) + '">' + (S.current.fErrs && S.current.fErrs.phone ? '<p class="ferr" id="ferr-phone" role="alert">' + esc(S.current.fErrs.phone) + '</p>' : '') + '</div>' +
        '<div class="field"><label for="cNote">Hinweis (optional)</label><textarea id="cNote" data-bind="note" rows="3" maxlength="500" enterKeyHint="done">' + esc(ST.note) + '</textarea><small class="counter" id="cNoteCount">' + (ST.note ? ST.note.length : 0) + ' / 500 Zeichen</small></div>' +
        '<h3 class="grp-h">Zahlung</h3>' + ('<div class="field"><span class="lab">Wie möchtest du bezahlen?</span><div class="opts">' + (ST.mode === 'Lieferung' ? ['Bar'] : ['Bar', 'EC-Karte']).concat(stripeOn() && !isReq() ? ['Online'] : []).map((p: string) => {
          return '<label class="opt"><input type="radio" name="cpay" value="' + p + '"' + (ST.pay === p ? ' checked' : '') +
            '><span class="plain"><span>' + esc(p === 'Bar' ? (ST.mode === 'Lieferung' ? 'Bar bei Lieferung' : 'Bar bei Abholung') :
            p === 'EC-Karte' ? 'EC-Karte bei Abholung' : payLabel(p)) + '</span></span></label>';
        }).join('') + '</div></div>');
      h += sumHTML() + minimumNoticeHTML() + '<p class="err" id="err" role="alert" hidden></p><div class="actions"><button class="btn btn-gold" type="button" data-act="step" data-s="3" id="toStep3">Weiter zur Übersicht</button><button class="btn btn-ghost" type="button" data-act="step" data-s="1">Zurück</button></div>';
    } else if (step === 3) {
      const z = zone();
      h += '<ul class="lines">' + S.current.cart.map((i: any, idx: number) => lineHTML(i, idx, false)).join('') + '</ul>';
      h += '<div class="box"><h3>' + esc(ST.mode) + '</h3><p>' + (ST.mode === 'Lieferung' ? '<b>' + esc(ST.street + ' ' + ST.hnr) + '</b><br>' + esc(ST.plz + ' ' + ST.ort) + (z ? ' · Zone ' + z.id : '') + (S.current.KM != null ? '<br>Entfernung (Straße): ' + S.current.KM.toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' km' : '') : 'Döner Station am Kaufland, Brenkhäuser Straße 14, 37671 Höxter') + '</p>' +
        (ST.mode === 'Lieferung' && S.current.ADDRWARN ? '<p class="miss" style="margin-top:6px">' + esc(S.current.ADDRWARN) + '</p>' : '') +
        '<p style="margin-top:6px">' + esc(ST.name) + ' · ' + esc(ST.phone) + '<br>' + (ST.email.trim() ? esc(ST.email.trim()) + '<br>' : '') + (ST.when ? '<b>Vorbestellung: ' + esc(slotLabel(ST.when)) + '</b> · wird von uns bestätigt' : 'Sofort bestellen · wir sagen dir die Zeit') + '<br>Zahlung: ' + (ST.pay === 'Online' ? 'Online mit Karte über Stripe' : (ST.mode === 'Lieferung' ? 'Barzahlung bei Lieferung' : esc(ST.pay) + ' bei Abholung')) + (ST.note ? '<br>Hinweis: ' + esc(ST.note) : '') + '</p></div>';
      h += '<div class="box"><h3>Allergene &amp; Zusatzstoffe</h3><p>Die Kennzeichnung steht bei jeder Position. Erklärung der Codes unter „Allergene“ auf der Seite.</p></div>';
      h += sumHTML();
      const ok = orderOpen(), rq = isReq();
      if (rq && z) h += '<div class="req-hint"><span class="req-tag">Unverbindliche Lieferanfrage</span><p>Wir prüfen am Telefon, ob deine Lieferung in unsere Route passt. Die Liefergebühr beträgt ' + eur(z.fee) + '.</p></div>';
      if (!ok.ok) h += '<p class="err">' + esc(ok.msg) + '</p>';
      h += '<p class="err" id="err" role="alert" hidden></p>';
      h += '<p class="checkout-email-notice" id="checkoutEmailNotice" role="status"' +
        (S.current.emailNotice ? '' : ' hidden') + '>' + esc(S.current.emailNotice) + '</p>';
      if (onlineOn() && rq) {
        h += '<div class="actions"><button class="btn btn-gold" type="button" data-act="submit" id="submitBtn"' + (ok.ok ? '' : ' disabled') + '>Lieferung unverbindlich anfragen</button><button class="btn btn-ghost" type="button" data-act="step" data-s="2">Zurück</button></div>';
        h += '<p class="note">Wir prüfen die Lieferanfrage. Bei Annahme bezahlst du bar bei Lieferung.</p>';
      } else if (onlineOn()) {
        h += '<p class="note">' + (ST.pay === 'Online' ? 'Du wirst zur Zahlung an Stripe weitergeleitet. Wir bearbeiten deine Bestellung nach bestätigter Zahlung.' :
          'Zahlung ' + (ST.mode === 'Lieferung' ? 'bei Lieferung' : 'bei Abholung') + '.')
          + ' <a href="/impressum">Anbieter</a> · <a href="/datenschutz">Datenschutz</a></p>';
        h += '<div class="actions"><button class="btn btn-gold" type="button" data-act="submit" id="submitBtn"' + (ok.ok && !S.current.busy ? '' : ' disabled') + '>' +
          (testOn() ? 'Testbestellung simulieren' : 'Zahlungspflichtig bestellen') + '</button><button class="btn btn-ghost" type="button" data-act="step" data-s="2">Zurück</button></div>';
      } else {
        h += '<div class="actions"><button class="btn btn-gold" type="button" data-act="step" data-s="4"' + (ok.ok ? '' : ' disabled') + '>' + (rq ? 'Lieferanfrage abschließen' : 'Bestellung abschließen') + '</button><button class="btn btn-ghost" type="button" data-act="step" data-s="2">Zurück</button></div>';
        h += '<p class="note">' + (rq ? 'Im nächsten Schritt fragst du die Lieferung telefonisch an. Wir sagen dir direkt, ob es klappt.' : 'Im nächsten Schritt gibst du die Bestellung telefonisch durch. Erst dann ist sie verbindlich.') + '</p>';
      }
    } else if (ST.pay === 'Online' && S.current.stripePay) {
      h += '<div class="box" style="margin-top:0"><h3>Karte zahlen</h3>' +
        '<p>Bestellung <b>#' + esc(S.current.stripePay.code) + '</b> · Betrag <b>' + eur(S.current.stripePay.total) + '</b></p>' +
        '<p class="note">Sichere Zahlung über Stripe. Deine Kartendaten gehen direkt an Stripe und werden nicht auf unserem Server gespeichert.</p>' +
        '<div id="stripe-payment-element" style="margin-top:12px"></div>' +
        '<p class="err" id="err" role="alert" hidden></p>' +
        '<div class="actions"><button class="btn btn-gold" type="button" data-act="pay-stripe" id="payStripeBtn">Zahlung abschließen</button>' +
        '<button class="btn btn-ghost" type="button" data-act="step" data-s="3">Zurück</button></div></div>';
    } else {
      h += isReq() ? '<div class="req-hint" style="margin-top:0"><span class="req-tag">Lieferanfrage</span><p>Ruf uns an, sag, dass es eine Lieferanfrage ist, und nenne die Nummern unten. Wir prüfen, ob wir deine Bestellung mit unserer aktuellen Lieferroute verbinden können. Verbindlich wird sie erst, wenn wir am Telefon zusagen.</p></div>' : '<div class="box" style="margin-top:0"><h3>So schließt du ab</h3><p>Ruf uns an und nenne die Nummern unten. Mit der Annahme am Telefon ist deine Bestellung verbindlich.</p></div>';
      if (ST.mode === 'Lieferung') {
        h += '<div class="box"><h3>Lieferadresse</h3><p>' + esc(ST.street + ' ' + ST.hnr) + '<br>' + esc(ST.plz + ' ' + ST.ort) + '</p></div>';
      }
      h += '<p style="margin-top:14px"><a class="tel-big num" href="tel:' + TEL + '">' + PHONE + '</a></p>';
      h += '<p style="margin-top:12px"><b>' + (ST.when ? 'Vorbestellung: ' + esc(slotLabel(ST.when)) : 'Sofort bestellen') + '</b><br><span style="color:var(--muted);font-size:.86rem">' + 'Zahlung: ' + esc(ST.pay === 'Online' ? 'Online' : ST.pay) + (ST.mode === 'Lieferung' ? ' bei Lieferung' : ' bei Abholung') + '<br>' + (ST.when ? 'Nenne uns am Telefon Tag und Uhrzeit. Wir sagen dir direkt, ob es klappt.' : 'Wir sagen dir am Telefon, wann dein Essen ' + (ST.mode === 'Lieferung' ? 'bei dir ist.' : 'fertig ist.')) + '</span></p>';
      h += '<ul class="say" style="margin-top:12px">' + S.current.cart.filter((i: any) => productById(i.pid)).map((i: any) => { const p = productById(i.pid), s = summary(p, i.sel); return '<li><span class="q">' + i.qty + '×</span>Nr. ' + p.n + ' · ' + esc(p.name) + (s ? '<small>' + esc(s) + '</small>' : '') + (i.note ? '<small>Wunsch: ' + esc(i.note) + '</small>' : '') + '</li>'; }).join('') + '</ul>' + sumHTML();
      h += '<div class="actions"><a class="btn btn-gold" href="tel:' + TEL + '">Jetzt anrufen</a><button class="link" type="button" data-act="clear">Bestellung ist durchgegeben, Warenkorb leeren</button></div>';
    }
    return h;
  }
  function statusHTML() {
    if (!S.current.LAST) return '<p class="empty">Keine aktuelle Bestellung.</p>';
    const s = S.current.lastStatus;
    const code = splitOrderCode(S.current.LAST.code);
    const prefix = code.prefix ? '<small class="order-code-date">' + esc(code.prefix) + '</small>' : '';
    let h = '<div class="box" style="margin-top:0"><h3>Bestellnummer</h3><p class="tel-big num" style="font-size:2.6rem">' + prefix + esc(code.number) + '</p>';
    if (S.current.LAST.test) h += '<p class="miss">Testbestellung</p>';
    h += '</div>';
    if (!s) h += '<p class="note">Den aktuellen Stand findest du in der Bestellverfolgung.</p>';
    else {
      let t = ST_TXT[s.status] || s.status;
      const rqs = S.current.LAST.req || s.request;
      if (rqs) {
        const mins = s.promised_at ? Math.max(1, Math.round((new Date(s.promised_at).getTime() - Date.now()) / 60000)) : null;
        if (s.status === 'neu') t = 'Vielen Dank für deine Lieferanfrage! Wir prüfen gerade, ob wir deine Bestellung mit unserer aktuellen Lieferroute verbinden können. Du erhältst in Kürze eine Rückmeldung.';
        else if (s.status === 'angenommen' || s.status === 'zubereitung') t = 'Gute Nachrichten! Wir können deine Bestellung liefern. Dein Essen ist in voraussichtlich ' + (mins || 'wenigen') + ' Minuten bei dir.';
        else if (s.status === 'abgelehnt') t = 'REQ_REJECT';
      }
      if (s.status === 'fertig') t = s.mode === 'Lieferung' ? 'In Zubereitung.' : 'Fertig zur Abholung.';
      const when = s.promised_at ? new Date(s.promised_at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' }) : '';
      const etaLine = ['angenommen', 'zubereitung', 'fertig', 'unterwegs'].indexOf(s.status) > -1
        ? (s.promised_minutes ? '<p style="margin-top:6px">' + (s.mode === 'Lieferung' ? 'Lieferung' : 'Abholung') + ' in voraussichtlich <b>' + s.promised_minutes + ' Minuten</b></p>'
          : when ? '<p style="margin-top:6px">' + (s.mode === 'Lieferung' ? 'Lieferung' : 'Abholung') + ' voraussichtlich um <b>' + when + ' Uhr</b></p>' : '')
        : '';
      if (t === 'REQ_REJECT') {
        h += '<div class="req-hint"><h4>Lieferung leider nicht möglich</h4><p>Vielen Dank für deine Lieferanfrage! Leider können wir deine Bestellung zu diesem Zeitpunkt nicht liefern. Das tut uns sehr leid.</p><p style="margin-top:8px">Gerne bereiten wir sie dir frisch zur Abholung zu: Döner Station am Kaufland, Brenkhäuser Straße 14, Höxter.</p>' + (S.current.LAST.cart && S.current.LAST.cart.length ? '<button type="button" class="req-btn" data-act="req-pickup">Ja, ich hole sie ab <span aria-hidden="true">→</span></button>' : '<p style="margin-top:8px">Ruf uns dafür kurz an: <a href="tel:' + TEL + '">' + PHONE + '</a></p>') + '<small>Vielen Dank für dein Verständnis!</small></div>';
        h += '<p class="note">Fragen? Ruf uns an: <a href="tel:' + TEL + '">' + PHONE + '</a></p><div class="actions"><button class="btn btn-ghost" type="button" data-act="forget">Status ausblenden</button></div>';
        return h;
      }
      h += '<div class="box"><h3>Status</h3><p><b style="font-size:1.2rem">' + esc(t) + '</b></p>' +
        etaLine +
        (s.status === 'abgelehnt' && s.reject_reason ? '<p style="margin-top:6px">Grund: ' + esc(s.reject_reason) + '</p>' : '') +
        '<p style="margin-top:6px">Summe: ' + eur(s.total_cents) + '</p></div>';
    }
    if (S.current.checkout) {
      const checkout = S.current.checkout;
      const label = checkout.paymentStatus === 'erstattet' ? 'Stripe hat die Zahlung als erstattet gemeldet.'
        : checkout.paymentStatus === 'teilweise_erstattet' ? 'Stripe hat eine Teilerstattung gemeldet.'
        : checkout.paymentStatus === 'bezahlt' ? 'Zahlung eingegangen.'
        : checkout.status === 'zahlung_abgebrochen' ? 'Die Zahlung wurde abgebrochen.'
        : 'Die Zahlung ist noch nicht bestätigt.';
      h += '<div class="box"><h3>Online-Zahlung</h3><p>' + esc(label) + '</p>' +
        '<div class="actions"><button class="btn btn-line" type="button" data-act="payment-status">Zahlungsstatus prüfen</button>' +
        (checkout.status === 'zahlung_ausstehend' ?
          '<button class="btn btn-gold" type="button" data-act="resume-stripe">Zahlung fortsetzen</button>' : '') + '</div></div>';
    }
    if (/^[a-f0-9]{64}$/.test(S.current.LAST.trackingToken || '')) {
      h += '<div class="actions"><a class="btn btn-line" href="/bestellstatus#' + S.current.LAST.trackingToken + '">Aktuellen Status ansehen</a></div>';
    }
    h += '<p class="note">Fragen zu deiner Bestellung? Ruf uns an: <a href="tel:' + TEL + '">' + PHONE + '</a></p>';
    h += '<div class="actions"><button class="btn btn-ghost" type="button" data-act="forget">Status ausblenden</button></div>';
    return h;
  }
  function toast(m: string) {
    const t = $('#toast'); if (!t) return;
    t.textContent = m; t.hidden = false;
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => { t.hidden = true; }, 2200);
  }
  function closeAll() {
    S.current.emailNotice = '';
    S.current.pend = null; S.current.showMode = false;
    S.current.sheetOpen = false; S.current.cartOpen = false; S.current.cur = null;
    document.documentElement.style.overflow = ''; refresh();
  }
  function openCart(s?: number) {
    S.current.minimumAttempt = null; S.current.acceptedRequest = null; S.current.fErrs = {};
    S.current.step = s || 1; S.current.sheetOpen = false; S.current.cartOpen = true;
    document.documentElement.style.overflow = 'hidden'; refresh();
  }
  function goToCheckoutStep(to: number) {
    const from = S.current.step;
    if (to > from && missing() && !isReq()) {
      S.current.minimumAttempt = from;
      refresh();
      requestAnimationFrame(() => $('#checkoutMinimum')?.focus());
      return;
    }
    if (to === 3 && from === 2 && !validate2()) return;
    if (to === 4 && !orderOpen().ok) return;
    if (from === 3 && to !== 3) S.current.emailNotice = '';
    S.current.minimumAttempt = null;
    S.current.step = to;
    refresh();
    requestAnimationFrame(() => {
      if (cartRef.current) cartRef.current.scrollTop = 0;
      document.getElementById('cartTitle')?.focus({ preventScroll: true });
    });
  }
  function errText(e: any) {
    const m = String((e && e.message) || e || '');
    const k = m.split(':')[0];
    if (k === 'sold_out') return m.slice(9) + ' ist gerade ausverkauft. Bitte entferne es aus dem Warenkorb.';
    if (k === 'not_yet') return m.slice(8) + ' ist gerade nicht bestellbar.';
    return ERR[k] || 'Die Bestellung konnte nicht gesendet werden. Bitte versuch es noch einmal oder ruf uns an: ' + PHONE + '.';
  }
  function checkoutUrl(value: unknown) {
    if (typeof value !== 'string') return false;
    try {
      const url = new URL(value);
      return url.origin === 'https://checkout.stripe.com' && !url.username && !url.password && url.pathname.startsWith('/c/pay/');
    } catch { return false; }
  }

  async function checkPayment(showError = false) {
    const checkout = S.current.checkout;
    if (!checkout) return;
    try {
      const result = await fetch('/api/orders/' + encodeURIComponent(checkout.id) + '/payment-status', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ checkoutKey: checkout.key }),
      });
      if (!result.ok) throw new Error();
      const data = await result.json();
      if (S.current.checkout !== checkout) return;
      Object.assign(checkout, data);
      if (S.current.lastStatus) S.current.lastStatus.status = data.status;
      if (data.paymentStatus === 'bezahlt' && !checkout.cartCleared) {
        S.current.cart = [];
        checkout.cartCleared = true;
        save();
      }
      try {
        sessionStorage.setItem('ds3-checkout', JSON.stringify(checkout));
        if (data.status !== 'zahlung_ausstehend' && S.current.checkoutIntent?.key === checkout.key) {
          S.current.checkoutIntent = null;
          sessionStorage.removeItem('ds3-checkout-intent');
        }
      } catch {}
      refresh();
    } catch {
      if (showError) toast('Zahlungsstatus derzeit nicht verfügbar. Bitte erneut prüfen.');
    }
  }

  async function mountStripeElements(): Promise<boolean> {
    const pay = S.current.stripePay;
    const mount = document.getElementById('stripe-payment-element');
    if (!pay || !mount) return false;
    if (S.current.stripeEls?.mount === mount) return true;
    if (S.current.stripeEls) {
      S.current.stripeEls.elements.getElement('payment')?.destroy();
      S.current.stripeEls = null;
    }
    try {
      const { loadStripe } = await import('@stripe/stripe-js');
      const stripe = await loadStripe(pay.publishableKey);
      if (!stripe || !document.getElementById('stripe-payment-element')) {
        showErr('Zahlungsformular konnte nicht geladen werden. Bitte erneut versuchen.');
        return false;
      }
      const elements = stripe.elements({ clientSecret: pay.clientSecret, appearance: { theme: 'stripe' } });
      const paymentElement = elements.create('payment');
      paymentElement.mount('#stripe-payment-element');
      S.current.stripeEls = { stripe, elements, mount };
      return true;
    } catch { showErr('Zahlungsformular konnte nicht geladen werden. Bitte erneut versuchen.'); return false; }
  }

  async function payStripe() {
    const pay = S.current.stripePay;
    if (!pay) return;
    if (!S.current.stripeEls && !(await mountStripeElements())) return;
    const els = S.current.stripeEls;
    if (!els) { showErr('Zahlungsformular noch nicht bereit.'); return; }
    const btn = $('#payStripeBtn'); if (btn) btn.disabled = true;
    const { error } = await els.stripe.confirmPayment({
      elements: els.elements,
      confirmParams: { return_url: window.location.origin + '/?checkout=success' },
    });
    if (error) { showErr(error.message || 'Zahlung fehlgeschlagen. Bitte prüfe deine Kartendaten.'); if (btn) btn.disabled = false; return; }
    await checkPayment();
    if (S.current.lastStatus?.status === 'neu') { S.current.step = 5; refresh(); }
  }

  async function submit() {
    if (S.current.busy || !onlineOn()) return;
    if (!validate2()) { goToCheckoutStep(2); return; }
    const ok = orderOpen(); if (!ok.ok) { showErr(ok.msg); return; }
    if (testOn()) {
      S.current.checkout = null;
      S.current.LAST = { code: 'TEST', cart: S.current.cart, test: true, at: Date.now() };
      S.current.lastStatus = { status: 'neu', mode: ST.mode, total_cents: total(), request: isReq(), promised_at: null, promised_minutes: null };
      S.current.step = 5; refresh();
      toast('Testbestellung lokal simuliert');
      return;
    }

    S.current.busy = true;
    showErr('');
    showEmailNotice('');
    const b = $('#submitBtn'); if (b) b.disabled = true;
    const p: any = {
      mode: ST.mode, pay: ST.pay, when: ST.when || '', name: ST.name.trim(), phone: ST.phone.trim(), email: ST.email.trim(), note: ST.note.trim(),
      items: S.current.cart.map((i: any) => ({ pid: i.pid, qty: i.qty, sel: i.sel, ...(i.note && { note: i.note }) })),
      request: isReq(),
    };
    if (ST.mode === 'Lieferung') Object.assign(p, { ort: ST.ort, street: ST.street.trim(), hnr: ST.hnr.trim(), plz: ST.plz.trim() });
    try {
      p.expectedTotal = total();
      const serialized = JSON.stringify(p);
      const fingerprint = crypto.subtle
        ? Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(serialized))),
          (byte) => byte.toString(16).padStart(2, '0')).join('')
        : serialized;
      const previous = S.current.checkoutIntent;
      const key = previous?.fingerprint === fingerprint ? previous.key :
        Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
      S.current.checkoutIntent = { fingerprint, key };
      if (crypto.subtle) {
        try { sessionStorage.setItem('ds3-checkout-intent', JSON.stringify(S.current.checkoutIntent)); } catch {}
      }
      p.checkoutKey = key;
      const response = await fetch('/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p) });
      const d = await response.json().catch(() => ({}));
      if (response.status === 422 && d.verifyEmail) {
        const verification = await fetch('/api/orders/confirm-email', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: p.email, checkoutKey: key }),
        });
        if (!verification.ok) {
          const message = await verification.json().catch(() => ({}));
          throw new Error(message.error || 'Der Bestätigungslink konnte gerade nicht angefordert werden.');
        }
        try {
          sessionStorage.setItem('ds3-draft', JSON.stringify({ st: { ...ST }, requestKey: S.current.acceptedRequest, at: Date.now() }));
        } catch {}
        showEmailNotice('Bestätigungslink angefordert. Öffne ihn in diesem Browser und sende die Bestellung anschließend hier ab.');
        return;
      }
      if (response.status === 409 && d.restartCheckout) {
        S.current.checkoutIntent = null;
        S.current.stripeEls?.elements.getElement('payment')?.destroy();
        S.current.stripeEls = null;
        S.current.stripePay = null;
        try {
          sessionStorage.removeItem('ds3-checkout-intent');
          sessionStorage.removeItem('ds3-stripe');
        } catch {}
      }
      if (!response.ok) throw new Error(d.error || 'Bestellung konnte nicht gesendet werden.');
      S.current.LAST = { code: d.order.code, cart: S.current.cart, test: false, at: Date.now(), trackingToken: d.order.trackingToken };
      S.current.lastStatus = { status: d.order.status, mode: d.order.mode, total_cents: d.order.total, request: p.request };
      if (p.pay === 'Online') {
        if (!d.clientSecret || !d.publishableKey) throw new Error('Zahlung konnte nicht vorbereitet werden.');
        S.current.stripePay = { orderId: d.order.id, key: p.checkoutKey, clientSecret: d.clientSecret, publishableKey: d.publishableKey, code: d.order.code, total: d.order.total, mode: d.order.mode, trackingToken: d.order.trackingToken };
        S.current.checkout = { ...d.order, key: p.checkoutKey, at: Date.now() };
        try {
          sessionStorage.setItem('ds3-stripe', JSON.stringify(S.current.stripePay));
          sessionStorage.setItem('ds3-checkout', JSON.stringify(S.current.checkout));
          sessionStorage.removeItem('ds3-draft');
        } catch {}
        S.current.step = 4; refresh();
        requestAnimationFrame(() => { void mountStripeElements(); });
        return;
      }
      S.current.checkout = null;
      S.current.cart = [];
      S.current.checkoutIntent = null;
      try {
        sessionStorage.removeItem('ds3-checkout');
        sessionStorage.removeItem('ds3-checkout-intent');
        sessionStorage.removeItem('ds3-draft');
      } catch {}
      S.current.step = 5; save(); refresh();
      toast('Bestellung #' + d.order.code + ' gesendet');
    } catch (error) {
      showErr(error instanceof Error ? error.message : 'Bestellung konnte nicht gesendet werden.');
    } finally {
      S.current.busy = false;
      const button = $('#submitBtn');
      if (button) button.disabled = !orderOpen().ok;
    }
  }

  /* ---------- Events ---------- */
  useEffect(() => {
    setHeroPhotoLoading(heroPhotoRef.current?.complete === false);
    load();
    // Beim Neuladen immer oben mit der Kategorien-Übersicht starten (kein Wiederherstellen der geöffneten Kategorie).
    S.current.ACT = null;
    if (ST.mode === 'Lieferung') ST.pay = 'Bar';
    S.current.mounted = true;
    try {
      const draft = JSON.parse(sessionStorage.getItem('ds3-draft') || 'null');
      if (!draft || Date.now() - draft.at > 30 * 60_000 || !draft.at) {
        sessionStorage.removeItem('ds3-draft');
      } else if (new URL(window.location.href).searchParams.has('email')) {
        fetch('/api/orders/confirm-email').then((r) => r.json()).then(({ email }) => {
          if (!email || draft.st?.email?.trim().toLowerCase() !== email) return;
          Object.assign(ST, draft.st);
          sessionStorage.removeItem('ds3-draft');
          const clean = new URL(window.location.href);
          clean.searchParams.delete('email');
          history.replaceState(null, '', clean);
          openCart(3);
          if (draft.requestKey) {
            S.current.acceptedRequest = draft.requestKey;
            refresh();
          }
          toast('E-Mail bestätigt. Du kannst jetzt bestellen.');
        }).catch(() => {});
      }
    } catch {}
    const configRequest = new AbortController();
    function loadShop() {
      if (S.current.busy || document.hidden) return;
      fetch('/api/public/config', { signal: configRequest.signal }).then((response) => {
        if (!response.ok) throw new Error();
        return response.json();
      }).then((config) => {
        if (configRequest.signal.aborted || S.current.busy) return;
        const previous = S.current.catalog;
        const catalog = publicCatalog(config.catalog);
        S.current.SHOP = config;
        S.current.catalog = catalog;
        S.current.catalogError = false;
        if (!S.current.cur && !S.current.sheetOpen && !S.current.showMode) {
          const unavailable = S.current.cart.filter((item: any) => !productById(item.pid));
          if (unavailable.length) {
            S.current.cart = S.current.cart.filter((item: any) => productById(item.pid));
            save();
            toast('Nicht mehr verfügbare Artikel wurden aus dem Warenkorb entfernt.');
          }
        }
        if (previous && S.current.ACT && !secById(S.current.ACT)) S.current.ACT = null;
        if (ST.pay === 'Online' && !stripeOn()) ST.pay = 'Bar';
        refreshKeep(S.current.cartOpen ? 'cart' : 'sheet');
      }).catch(() => {
        if (configRequest.signal.aborted) return;
        S.current.catalogError = true;
        refreshKeep(S.current.cartOpen ? 'cart' : 'sheet');
      });
    }
    loadShop();
    try {
      const intent = JSON.parse(sessionStorage.getItem('ds3-checkout-intent') || 'null');
      if (intent && /^[a-f0-9]{32}$/.test(intent.key)) S.current.checkoutIntent = intent;
      const checkout = JSON.parse(sessionStorage.getItem('ds3-checkout') || 'null');
      if (checkout && Date.now() - checkout.at < 72 * 3600_000 && /^[a-f0-9]{32}$/.test(checkout.key)) {
        S.current.checkout = checkout;
        S.current.LAST = { code: checkout.code, at: checkout.at, test: false, trackingToken: checkout.trackingToken ?? S.current.LAST?.trackingToken };
        S.current.lastStatus = { status: checkout.status, mode: checkout.mode, total_cents: checkout.total };
        if (new URL(window.location.href).searchParams.has('checkout')) openCart(5);
        void checkPayment();
      } else if (new URL(window.location.href).searchParams.has('checkout')) {
        toast('Zahlungsstatus in diesem Browser nicht verfügbar. Bei Fragen ruf uns bitte an.');
      }
    } catch {}
    refresh();

    const onClick = (e: Event) => {
      const t = e.target as HTMLElement;
      if (t.id === 'sheet' || t.id === 'cartov') { closeAll(); return; }
      const b = t.closest('[data-act]') as HTMLElement | null; if (!b) return;
      const a = b.getAttribute('data-act'), i = +b.getAttribute('data-i');
      if (a === 'goto') { const s = document.getElementById(b.getAttribute('data-t') || ''); if (s) s.scrollIntoView({ block: 'start' }); }
      else if (a === 'cat') { if (b.closest('#tiles')) S.current.backY = window.scrollY; setCat(b.getAttribute('data-c') || ''); }
      else if (a === 'cat-back') {
        const h = document.querySelector('#kategorien .sec-t');
        const hd = document.querySelector('header');
        if (h && hd) {
          const target = h.getBoundingClientRect().top + window.scrollY - (hd.getBoundingClientRect().height + 16);
          window.scrollTo({ top: Math.max(0, target), behavior: 'smooth' });
        } else {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      }
      else if (a === 'req-pickup') {
        S.current.cart = (S.current.LAST && S.current.LAST.cart || []).slice();
        ST.mode = 'Abholung'; ST.pick = 'Abholung'; ST.ort = ''; ST.when = ''; if (ST.pay === 'Bar' || !ST.pay) ST.pay = 'Bar';
        S.current.LAST = null; S.current.lastStatus = null; save(); S.current.step = 1; refresh();
        const cp = $('#cartPanel'); if (cp) cp.scrollTop = 0; toast('Auf Abholung umgestellt');
      }
      else if (a === 'req-go') {
        if (S.current.minimumAttempt !== S.current.step || !missing() || !reqOk()) return;
        S.current.acceptedRequest = requestKey();
        goToCheckoutStep(S.current.step + 1);
      }
      else if (a === 'checkout-menu') {
        closeAll();
        $('#kategorien')?.scrollIntoView({ block: 'start' });
      }
      else if (a === 'to-pickup') { S.current.minimumAttempt = null; S.current.acceptedRequest = null; ST.mode = 'Abholung'; ST.pick = 'Abholung'; ST.ort = ''; S.current.modeEdit = false; save(); refresh(); if (S.current.pend) showMode(); }
      else if (a === 'timing') { ST.timing = b.getAttribute('data-t') || 'sofort'; if (ST.timing === 'sofort') ST.when = ''; save(); refresh(); }
      else if (a === 'mode') {
        const m = b.getAttribute('data-m') || 'Abholung';
        if (modeDisabled(m)) { toast(m + ' ist gerade deaktiviert'); return; }
        ST.mode = m; ST.pick = ST.mode;
        if (ST.when && !slotValid(ST.when, ST.mode)) ST.when = '';
        if (ST.mode === 'Lieferung') ST.pay = 'Bar'; save(); refresh();
      }
      else if (a === 'start-order') {
        if (!ST.pick) { const pk = document.querySelector('.pk'); if (pk) pk.focus(); toast('Bitte zuerst Lieferung oder Abholung wählen'); return; }
        if (ST.mode === 'Lieferung' && (!ST.ort || ST.ort === '__andere')) { const so = $('#sOrt'); if (so) so.focus(); toast('Bitte zuerst Ortsteil wählen'); return; }
        const k = document.getElementById('kategorien'); if (k) k.scrollIntoView({ block: 'start' });
      }
      else if (a === 'mode-edit') { S.current.modeEdit = true; refresh(); }
      else if (a === 'open-product') openProduct(b.getAttribute('data-pid') || '');
      else if (a === 'open-cart') openCart(1);
      else if (a === 'my-order') { openCart(5); }
      else if (a === 'close') closeAll();
      else if (a === 'sq-inc') { if (S.current.cur) { S.current.cur.qty = Math.min(S.current.cur.qty + 1, 20); refreshKeep('sheet'); } }
      else if (a === 'sq-dec') { if (S.current.cur) { S.current.cur.qty = Math.max(S.current.cur.qty - 1, 1); refreshKeep('sheet'); } }
      else if (a === 'add-cart') {
        if (!S.current.cur) return;
        const cur = S.current.cur;
        const b = document.querySelector('[data-act="add-cart"]') as HTMLButtonElement | null;
        if (b) { b.disabled = true; b.textContent = '✓ Hinzugefügt'; }
        setTimeout(() => { tryAdd(cur.p, cur.sel, cur.qty, cur.note || ''); }, 450);
      }
      else if (a === 'm-mode') { ST.mode = b.getAttribute('data-m') || 'Abholung'; ST.pick = ST.mode; if (ST.mode === 'Lieferung') ST.pay = 'Bar'; save(); showMode(); }
      else if (a === 'm-ok') { if (!S.current.pend || needMode()) return; const q = S.current.pend; S.current.pend = null; addToCart(q.p, q.sel, q.qty, q.note); closeAll(); toast(q.p.name + ' hinzugefügt'); }
      else if (a === 'm-back') { const q2 = S.current.pend; S.current.pend = null; if (q2 && q2.back && S.current.cur) { S.current.showMode = false; refresh(); } else closeAll(); }
      else if (a === 'q-inc') { S.current.cart[i].qty = Math.min(S.current.cart[i].qty + 1, 20); save(); refreshKeep('cart'); }
      else if (a === 'q-dec') { S.current.cart[i].qty = Math.max(S.current.cart[i].qty - 1, 1); save(); refreshKeep('cart'); }
      else if (a === 'remove') { S.current.cart.splice(i, 1); save(); refreshKeep('cart'); }
      else if (a === 'step') goToCheckoutStep(+b.getAttribute('data-s'));
      else if (a === 'submit') submit();
      else if (a === 'payment-status') void checkPayment(true);
      else if (a === 'pay-stripe') void payStripe();
      else if (a === 'resume-stripe') {
        try { const saved = JSON.parse(sessionStorage.getItem('ds3-stripe') || 'null'); if (saved) S.current.stripePay = saved; } catch {}
        if (S.current.stripePay) { S.current.step = 4; refresh(); requestAnimationFrame(() => { void mountStripeElements(); }); }
      }
      else if (a === 'forget') { S.current.LAST = null; S.current.lastStatus = null; save(); closeAll(); }
      else if (a === 'clear') { S.current.cart = []; save(); closeAll(); toast('Warenkorb geleert'); }
    };
    const onChange = (e: Event) => {
      const t = e.target as HTMLInputElement | HTMLSelectElement;
      if (S.current.cur && t.matches && t.matches('#sheetPanel input[data-g]')) {
        const gid = t.getAttribute('data-g') || '';
        const g = S.current.cur.p.groups.filter((x: any) => x.id === gid)[0];
        if (!g) return;
        if (g.type === 'single') S.current.cur.sel[gid] = t.value ? [t.value] : [];
        else {
          const s = S.current.cur.sel[gid] || [], ix = s.indexOf(t.value);
          const add = g.ohne ? !t.checked : t.checked;
          if (add && ix < 0 && (g.max === undefined || s.length < g.max)) s.push(t.value); if (!add && ix > -1) s.splice(ix, 1);
          S.current.cur.sel[gid] = s;
        }
        normalize(S.current.cur.p, S.current.cur.sel); refreshKeep('sheet'); return;
      }
      if (t.name === 'cmode') { S.current.minimumAttempt = null; S.current.acceptedRequest = null; ST.mode = t.value; ST.pick = t.value; if (ST.when && !slotValid(ST.when, t.value)) ST.when = ''; if (ST.mode === 'Lieferung') ST.pay = 'Bar'; save(); refreshKeep('cart'); return; }
      if (t.name === 'cpay') { ST.pay = t.value; save(); return; }
      if (t.matches && t.matches('select[data-when]')) {
        const wrap = t.closest('.whn-sel') as HTMLElement | null;
        const dsel = wrap?.querySelector('[data-when=day]') as HTMLSelectElement | null;
        const tsel = wrap?.querySelector('[data-when=time]') as HTMLSelectElement | null;
        if (t.getAttribute('data-when') === 'day') { ST.when = dsel.value; }
        else { ST.when = tsel.value ? dsel.value + ' ' + tsel.value : dsel.value; }
        save(); refreshKeep(S.current.cartOpen ? 'cart' : 'sheet'); return;
      }
      if (t.name === 'stime' || t.name === 'ctime') { ST.timing = t.value; if (t.value === 'sofort') ST.when = ''; save(); refresh(); return; }
      if (t.matches && t.matches('[data-bind=ort]')) {
        if (ST.ort !== t.value || t.id === 'sOrt') { S.current.minimumAttempt = null; S.current.acceptedRequest = null; }
        ST.ort = t.value; save(); refreshKeep(S.current.cartOpen ? 'cart' : 'sheet');
        if (t.id === 'mOrt') showMode();
      }
    };
    const onInput = (e: Event) => {
      const t = e.target as HTMLInputElement;
      const k = t.getAttribute && t.getAttribute('data-bind');
      if (S.current.cur && t.id === 'pNote') {
        S.current.cur.note = t.value;
        const c = document.getElementById('pNoteCount'); if (c) c.textContent = t.value.length + ' / 140 Zeichen';
        return;
      }
      if (t.id === 'cNote') { const c = document.getElementById('cNoteCount'); if (c) c.textContent = t.value.length + ' / 500 Zeichen'; }
      if (k && k !== 'ort') { (ST as any)[k] = t.value; save(); }
      if (k) { const fe = document.getElementById('ferr-' + k); if (fe) fe.hidden = true; const inp = document.getElementById('c' + k.charAt(0).toUpperCase() + k.slice(1)); if (inp) inp.removeAttribute('aria-invalid'); }
      if (k === 'plz' && /^\d{5}$/.test(t.value.trim())) {
        const v = t.value.trim();
        if (v === '37691' && !ST.ort) { ST.ort = 'Boffzen'; save(); refreshKeep('cart'); }
      }
    };
    const onKey = (e: KeyboardEvent) => {
      const dialog = S.current.cartOpen ? cartRef.current :
        S.current.sheetOpen || S.current.cur || S.current.showMode ? sheetRef.current : null;
      if (e.key === 'Escape' && dialog) { closeAll(); return; }
      if (e.key === 'Tab' && dialog) {
        const controls = [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled)')]
          .filter((element) => element.getClientRects().length > 0);
        const first = controls[0], last = controls.at(-1), active = document.activeElement;
        if (first && last && (!dialog.contains(active) || (e.shiftKey ? active === first || active?.tabIndex === -1 : active === last))) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
      }
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown') && (e.target as HTMLElement).classList?.contains('pk')) {
        e.preventDefault();
        const btns = [...document.querySelectorAll('.pk')] as HTMLElement[];
        const ix = btns.indexOf(e.target as HTMLElement);
        const next = btns[(ix + (e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1) + btns.length) % btns.length];
        if (next) { next.focus(); next.click(); }
      }
    };
    const onScroll = () => updateBar();
    // Echte Höhe der Unter-Navigation messen, damit die fixierte Leiste
    // direkt unter dem Header sitzt (statt auf eine Schätzung zu vertrauen).
    const syncHdSub = () => {
      const hd = document.querySelector('header');
      if (!hd) return;
      const hdVar = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--hd')) || 84;
      document.documentElement.style.setProperty('--hd-sub', Math.max(0, Math.round(hd.getBoundingClientRect().height - hdVar)) + 'px');
    };
    syncHdSub();
    window.addEventListener('resize', syncHdSub);
    document.addEventListener('click', onClick);
    document.addEventListener('change', onChange);
    document.addEventListener('input', onInput);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, { passive: true });
    updateBar();
    const iv = setInterval(loadShop, 30_000);
    const payments = setInterval(() => {
      if (!document.hidden && S.current.checkout?.status === 'zahlung_ausstehend') void checkPayment();
    }, 5000);
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('change', onChange);
      document.removeEventListener('input', onInput);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', syncHdSub);
      configRequest.abort();
      clearInterval(iv);
      clearInterval(payments);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const lastOrderCode = LAST ? splitOrderCode(LAST.code) : null;
  const heroOrderReady = Boolean(ST.pick && (ST.mode !== 'Lieferung' || (ST.ort && ST.ort !== '__andere')));
  const n = count(), t = subtotal();
  const sheetOpen = S.current.sheetOpen || !!S.current.cur || S.current.showMode;
  const cartOpen = S.current.cartOpen;
  useEffect(() => {
    const panel = cartOpen ? cartRef.current : sheetOpen ? sheetRef.current : null;
    if (panel) {
      const current = document.activeElement;
      if (!dialogTrigger.current && current instanceof HTMLElement && !panel.contains(current)) dialogTrigger.current = current;
      if (!panel.contains(current)) panel.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
    } else if (dialogTrigger.current) {
      if (dialogTrigger.current.isConnected) dialogTrigger.current.focus({ preventScroll: true });
      dialogTrigger.current = null;
    }
  }, [cartOpen, sheetOpen]);
  const sheetHTMLContent = S.current.showMode ? modeHTML() : sheetHTML();
  const cartHTMLContent = cartHTML();

  return (
    <>
      <div className="testbar" id="testbar" hidden={!testOn()}>Testmodus: Zeiten und Startdatum sind aufgehoben. Testbestellungen werden lokal simuliert.</div>
      <header>
        <div className="wrap hd-row">
          <div className="hd-l">
            <a className="lk" href="#kategorien">Speisekarte</a>
            <a className="lk" href="#info">Liefergebiete</a>
            <a className="lk" href="#allergene">Allergene</a>
            <a className="call" href="tel:+4952716949020" aria-label="Anrufen: 05271 / 6949020">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z" /></svg>
              <span className="t">05271 / 6949020</span>
            </a>
          </div>
          <a className="hd-logo" href="#start" aria-label="Döner Station, nach oben"><img src="img/logo.webp" alt="Döner Station" /></a>
          <div className="hd-act">
            <button className="myorder" type="button" id="myOrder" data-act="my-order" hidden={!LAST}>
              {lastOrderCode && <>Bestellung&nbsp;<span><small className="order-code-date">{lastOrderCode.prefix}</small>{lastOrderCode.number}</span></>}
            </button>
            <a className="call" href="tel:+4952716949020" aria-label="Anrufen: 05271 / 6949020">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z" /></svg>
              <span className="t">05271 / 6949020</span>
            </a>
            <button className="btn btn-gold cartbtn" id="cartTop" data-act="open-cart" type="button" aria-label="Warenkorb öffnen">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 7h12l-1 13H7z" /><path d="M9 7a3 3 0 0 1 6 0" /></svg>
              <span className="t">Warenkorb</span><span className="n" id="hdrCount">{n}</span>
            </button>
          </div>
        </div>
        <nav className="hd-sub" aria-label="Hauptnavigation">
          <a href="#kategorien">Speisekarte</a>
          <a href="#info">Liefergebiete</a>
          <a href="#allergene">Allergene</a>
        </nav>
      </header>

      <main>
        <section id="start" className="hero">
          <div className="wrap hero-in">
            <div className="hero-copy">
              <p className="eyebrow hero-by">Döner Station · Höxter</p>
              <h1 className="wide slogan">Frisch vom Spieß.<em>Direkt zu dir.</em></h1>
              <p className="hero-lead">Döner im hausgemachten Brot · Lieferung oder Abholung am Kaufland</p>
            </div>
            <figure className="hero-pic">
              <img
                ref={heroPhotoRef}
                src="/img/hero-kebab.webp"
                alt="Döner im hausgemachten Brot mit Hähnchenfleisch, Tomaten, Salat und Soße"
                width="1328"
                height="724"
                fetchPriority="high"
                onLoad={() => setHeroPhotoLoading(false)}
                onError={() => setHeroPhotoLoading(false)}
              />
              {heroPhotoLoading && (
                <div className="hero-photo-loading">
                  <DeliveryLoading label="Foto lädt …" />
                </div>
              )}
              <figcaption className="hero-photo-caption">Hähnchen vom Drehspieß</figcaption>
            </figure>
            <div className="pick" id="order">
              <div className="hero-order-top">
                <h2 id="hero-order-title">Bestellart wählen</h2>
                {!S.current.mounted ? (
                  <p className="status-pill"><span className="dot" aria-hidden="true" />{hoursShort('Abholung')}</p>
                ) : openNow() ? (
                  <p className="status-pill open"><span className="dot" aria-hidden="true" />Geöffnet</p>
                ) : (
                  <p className="status-pill closed"><span className="dot" aria-hidden="true" />Geschlossen</p>
                )}
              </div>
              <div className="pick-row" role="radiogroup" aria-labelledby="hero-order-title">
                <button type="button" className="pk" role="radio" id="tabLi" data-act="mode" data-m="Lieferung" aria-checked={ST.pick === 'Lieferung'} disabled={modeDisabled('Lieferung')}>
                  <svg viewBox="0 0 48 32" aria-hidden="true"><path d="M4 9h13v10H4z" /><path d="M17 13h8l5 8h6" /><path d="M31 9h5l4 12" /><circle cx="11" cy="25" r="4" /><circle cx="38" cy="25" r="4" /><path d="M15 25h19" /><path d="M8 13.5h6" /></svg>
                  <span>Lieferung</span>
                </button>
                <button type="button" className="pk" role="radio" id="tabAb" data-act="mode" data-m="Abholung" aria-checked={ST.pick === 'Abholung'} disabled={modeDisabled('Abholung')}>
                  <svg viewBox="0 0 48 32" aria-hidden="true"><path d="M8 11h17l-1.5 18h-14z" /><path d="M12.5 11a4 4 0 0 1 8 0" /><path d="M24 14h16l-1.5 15H26" /><path d="M28.5 14a3.5 3.5 0 0 1 7 0" /></svg>
                  <span>Abholung</span>
                </button>
              </div>
              <div className="pick-li" id="paneLi" hidden={!(ST.pick && ST.mode === 'Lieferung')}>
                <label htmlFor="sOrt">Lieferadresse · Ortsteil</label>
                <select id="sOrt" data-bind="ort" defaultValue={ST.ort} onChange={(e) => { ST.ort = e.target.value; save(); refresh(); }}>
                  <option value="">Ortsteil wählen</option>
                  {zonesList().map((z: any) => (
                    <optgroup key={z.id} label={'Zone ' + z.id}>
                      {z.places.map((p: string) => (
                        <option key={p} value={p}>{p}</option>
                      ))}
                    </optgroup>
                  ))}
                  <option value="__andere">Anderer Ort</option>
                </select>
                <p className="zline" id="startZone" dangerouslySetInnerHTML={{ __html: startZoneHTML() }} />
              </div>
              <div className="pick-li" id="paneWhen" hidden={!heroOrderReady} dangerouslySetInnerHTML={{ __html: heroOrderReady ? whenHTML(true) : '' }} />
              <div className="hero-actions">
                <button className="btn btn-gold pick-go" type="button" id="gotoMenu" data-act="start-order" hidden={!heroOrderReady}>Jetzt bestellen <span aria-hidden="true">→</span></button>
                <a className={'btn ' + (heroOrderReady ? 'btn-line' : 'btn-gold')} href="#kategorien">Speisekarte ansehen <span aria-hidden="true">↓</span></a>
              </div>
              <p className="pick-st">{ST.pick === "Lieferung" ? <span>Lieferung {hoursShort("Lieferung")}</span> : ST.pick === "Abholung" ? <span>Abholung {hoursShort("Abholung")}</span> : <><span>Abholung {hoursShort("Abholung")}</span><span>Lieferung {hoursShort("Lieferung")}</span></>}</p>
            </div>
            <a className="hero-reviews" id="googleReviews" href="https://www.google.com/maps/search/?api=1&amp;query=D%C3%B6ner%20Station%20Brenkh%C3%A4user%20Stra%C3%9Fe%2014%2037671%20H%C3%B6xter" target="_blank" rel="noopener noreferrer">
              <span className="hero-rating"><span aria-hidden="true">★</span> 4,8<span className="vh"> von 5 Sternen</span></span>
              <span>383 Google-Rezensionen</span>
              <span aria-hidden="true">↗</span>
            </a>
          </div>
        </section>

        <section id="kategorien" className="cats">
          <div className="wrap">
            <div className="sec-t" data-motion="reveal"><h2 className="wide">Unsere Kategorien</h2></div>
            {S.current.catalogError && <p className="sec-sub" role="status">Die Speisekarte ist gerade nicht erreichbar.</p>}
            {!S.current.catalog && !S.current.catalogError && <p className="sec-sub" role="status">Speisekarte wird geladen …</p>}
            {S.current.catalog && !S.current.catalogError && <p className="sec-sub">
              {sections().length ? 'Tippe auf eine Kategorie und stell dir dein Essen zusammen.' : 'Derzeit sind keine Kategorien verfügbar.'}
            </p>}
            <div className="tiles" id="tiles" data-motion="reveal" dangerouslySetInnerHTML={{ __html: renderTilesHTML() }} />
          </div>
        </section>

        <section id="karte" className="karte" aria-label="Speisekarte" hidden={!S.current.ACT}>
          <div className="k-tabs" hidden={!S.current.barOn}><div className="wrap">
            <button className="k-back" type="button" data-act="cat-back" aria-label="Zurück zu allen Kategorien"><span aria-hidden="true">←</span> Zurück</button>
            <nav className="nav" id="nav" aria-label="Kategorien" dangerouslySetInnerHTML={{ __html: renderNavHTML() }} />
          </div></div>
          <div className="wrap"><div id="menu" dangerouslySetInnerHTML={{ __html: renderMenuHTML() }} /><div className="k-next" id="kNext" dangerouslySetInnerHTML={{ __html: renderKarteHTML() }} /></div>
        </section>

        <section id="info" className="info">
          <div className="wrap">
            <div className="info-h" data-motion="reveal">
              <div>
                <p className="eyebrow">Gut zu wissen</p>
                <h2 className="wide">Abholung &amp; Lieferung</h2>
              </div>
              <p>Döner Station am Kaufland · Brenkhäuser Straße 14 · 37671 Höxter</p>
            </div>
            <p className="info-lead" data-motion="reveal">Alles Wichtige auf einen Blick: wann wir da sind, wie du zahlst und wohin wir liefern.</p>
            <div className="info-grid" data-motion="reveal">
              <div className="ib info-card">
                <span className="ib-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></svg></span>
                <h3>Öffnungszeiten</h3>
                <p className="ib-status"><span className={'dot ' + (openNow() ? 'on' : 'off')} aria-hidden="true" />{openNow() ? 'Gerade geöffnet' : 'Gerade geschlossen'}</p>
                <ul className="kv">
                  <li><span>Abholung</span><b>{hoursGroups('Abholung').map((g) => <span key={g} className="hours-line">{g}</span>)}</b></li>
                  <li><span>Lieferservice</span><b>{hoursGroups('Lieferung').map((g) => <span key={g} className="hours-line">{g}</span>)}</b></li>
                </ul>
                <p className="fine">Bei ausverkauftem Drehspieß ist eine frühere Schließung möglich.</p>
              </div>
              <div className="ib info-card">
                <span className="ib-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M2 10h20" /><path d="M6 15h4" /></svg></span>
                <h3>Zahlung &amp; Kontakt</h3>
                <ul className="kv">
                  <li><span>Abholung</span><b>Bar, EC-Karte{stripeOn() ? ' oder online mit Karte' : ''}</b></li>
                  <li><span>Lieferung</span><b>Bar{stripeOn() ? ' oder online mit Karte' : ''}</b></li>
                </ul>
                <p className="ib-phone-label">Fragen? Ruf uns an</p>
                <a className="tel-big" href="tel:+4952716949020">05271 / 6949020</a>
              </div>
              <div id="liefergebiete" className="ib info-card zones-card">
                <span className="ib-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 8h13v9H1z" /><path d="M14 11h4l3 3v3h-7" /><circle cx="6" cy="19" r="2" /><circle cx="18" cy="19" r="2" /></svg></span>
                <h3>Liefergebiete</h3>
                <ul className="zones">
                  {zonesList().map((z: any) => (
                    <li key={z.id} className="zone-card">
                      <div className="zone-head">
                        <span className="zone-badge">Zone {z.id}</span>
                        <span className="zone-facts"><b>Mindestwert {eur(z.min)}</b><span>Liefergebühr {eur(z.fee)}</span></span>
                      </div>
                      <ul className="zone-places">
                        {z.places.map((p: string) => <li key={p}>{p}</li>)}
                      </ul>
                    </li>
                  ))}
                </ul>
                <p className="fine">Mindestwerte gelten für den Warenwert. Liefergebühr und Pfand kommen hinzu. Abholung ist ohne Mindestbestellwert möglich.</p>
              </div>
            </div>
          </div>
        </section>

        <section id="anfahrt" className="info">
          <div className="wrap">
            <div className="info-h" data-motion="reveal">
              <div>
                <p className="eyebrow">Anfahrt</p>
                <h2 className="wide">So findest du uns</h2>
              </div>
              <p>Döner Station am Kaufland · Brenkhäuser Straße 14 · 37671 Höxter</p>
            </div>
            <p className="info-lead" data-motion="reveal">Wir sitzen direkt am Kaufland in Höxter. Komm vorbei und hole dir deinen Döner frisch – oder lass ihn dir liefern.</p>
            <div className="map-frame" data-motion="reveal">
              <iframe
                title="Karte: Döner Station, Brenkhäuser Straße 14, 37671 Höxter"
                src="https://www.google.com/maps?q=Brenkh%C3%A4user%20Stra%C3%9Fe%2014%2C%2037671%20H%C3%B6xter&output=embed"
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
                allowFullScreen
              />
            </div>
            <div className="map-actions" data-motion="reveal">
              <address className="map-address">
                Döner Station am Kaufland<br />
                Brenkhäuser Straße 14<br />
                37671 Höxter
              </address>
              <a className="btn btn-gold" href="https://www.google.com/maps/dir/?api=1&amp;destination=Brenkh%C3%A4user%20Stra%C3%9Fe%2014%2C%2037671%20H%C3%B6xter" target="_blank" rel="noopener noreferrer">Route planen</a>
            </div>
          </div>
        </section>

        <section id="allergene" className="info">
          <div className="wrap">
            <div className="info-h" data-motion="reveal">
              <div>
                <p className="eyebrow">Erklärung der Codes</p>
                <h2 className="wide">Allergene &amp; Zusatzstoffe</h2>
              </div>
              <p>Die Codes stehen bei jedem Gericht in der Speisekarte.</p>
            </div>
            <p className="info-lead" data-motion="reveal">Zum Beispiel bedeutet <b>„A1, G · 2“</b>: Weizen und Milch, dazu ein Zusatzstoff mit Konservierungsstoff. Suche einfach nach dem Code deines Gerichts.</p>
            <div className="allg-grid" data-motion="reveal">
              <div className="ib info-card">
                <h3>Allergene</h3>
                <ul className="legend" id="legA" dangerouslySetInnerHTML={{ __html: LEGA.map((x: any) => '<li><b>' + x[0] + '</b><span>' + esc(x[1]) + '</span></li>').join('') }} />
              </div>
              <div className="ib info-card">
                <h3>Zusatzstoffe &amp; weitere Angaben</h3>
                <ul className="legend" id="legZ" dangerouslySetInnerHTML={{ __html: LEGZ.map((x: any) => '<li><b>' + x[0] + '</b><span>' + esc(x[1]) + '</span></li>').join('') }} />
              </div>
            </div>
            <p className="fine" style={{ marginTop: 18 }}><b>*</b> Angaben auf Anfrage · „kann … enthalten“ = mögliche Spuren</p>
            <p className="fine" style={{ marginTop: 8 }}>Angaben gelten für die Standardzubereitung. Brot, Soßen, Dressings und Extras sind bei der Auswahl gesondert gekennzeichnet. Alle Preise in Euro inkl. MwSt.</p>
          </div>
        </section>
      </main>

      <SiteFooter />

      <div className="bar-bottom" id="barBottom" hidden={n === 0 || !started()}>
        <button className="btn btn-gold" type="button" data-act="open-cart"><span id="bbCount">{n} Artikel</span><span>Warenkorb · <span id="bbTotal">{eur(t)}</span></span></button>
      </div>
      <div className="overlay sheet" id="sheet" hidden={!sheetOpen}>
        <div className="panel" role="dialog" aria-modal="true" aria-labelledby="sheetTitle" id="sheetPanel" ref={sheetRef} dangerouslySetInnerHTML={{ __html: sheetHTMLContent }} />
      </div>
      <div className="overlay cartov" id="cartov" hidden={!cartOpen}>
        <div className="panel" role="dialog" aria-modal="true" aria-labelledby="cartTitle" id="cartPanel" ref={cartRef} dangerouslySetInnerHTML={{ __html: cartHTMLContent }} />
      </div>
      <div className="toast" id="toast" role="status" hidden />
    </>
  );
}

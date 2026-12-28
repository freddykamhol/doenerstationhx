import { after, NextResponse } from 'next/server';
import { readJson, invalidRequest, isRecord } from '@/lib/admin/request';
import { loadDB, mutate, newId, nowISO, type OrderRec, type OrderItem } from '@/lib/admin/store';
import { findProduct, isCents, priceItem, productDeposit } from '@/lib/admin/pricing';
import { berlinParts, isOpenAt, parseBerlinSlot } from '@/lib/admin/hours';
import { getSessionUser, canSeeOrder, isDemo } from '@/lib/admin/auth';
import { appendLog } from '@/lib/admin/log';
import { notifyTelegram, queueNewOrder } from '@/lib/admin/notify';
import { isMailbox } from '@/lib/admin/integrations';
import { emailProofHash, emailProofInDB, emailProofMaxAge } from '@/lib/admin/email-verification';
import { randomToken, sha256 } from '@/lib/admin/crypto';
import { consumeLimit } from '@/lib/admin/rate-limit';
import { PLZOF } from '@/lib/data';
import { paymentIntent, stripeCheckout } from '@/lib/admin/stripe';
import { canVerifyEmail } from '@/lib/admin/mail-queue';
import { ORDER_STATUSES, allocateOrderCode, isArchived, prioritizeOrders, summarizeOrder, toOrderCard } from '@/lib/admin/order-workflow';

export async function GET(req: Request) {
  const s = await getSessionUser();
  if (!s) return NextResponse.json({ error: 'Nicht angemeldet' }, { status: 401 });
  const url = new URL(req.url);
  const status = url.searchParams.get('status');
  const view = url.searchParams.get('view');
  const mode = url.searchParams.get('mode');
  const q = (req.headers.get('x-order-search') || '').slice(0, 1200);
  const from = url.searchParams.get('from');
  const to = url.searchParams.get('to');
  let orders = (await loadDB()).orders.filter((o) => canSeeOrder(s.user, o) && !['zahlung_ausstehend', 'zahlung_abgebrochen'].includes(o.status)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  if (mode) orders = orders.filter((o) => o.mode === mode);
  if (from) orders = orders.filter((o) => o.createdAt >= from);
  if (to) orders = orders.filter((o) => o.createdAt <= to + 'T23:59:59.999Z');
  if (q) {
    let query: string;
    try { query = decodeURIComponent(q).trim().slice(0, 100).toLowerCase().replace(/^#(?=\d|test-)/, ''); }
    catch { return NextResponse.json({ error: 'Ungültige Suche' }, { status: 400 }); }
    orders = orders.filter((o) => o.code.toLowerCase().includes(query) || o.customer.name.toLowerCase().includes(query) || o.customer.phone.includes(query));
  }
  const stages = Object.fromEntries(ORDER_STATUSES.map((value) => [value, 0]));
  for (const order of orders) if (Object.hasOwn(stages, order.status)) stages[order.status]++;
  if (view === 'active' || view === 'archive') orders = orders.filter((order) => isArchived(order.status) === (view === 'archive'));
  if (status) orders = orders.filter((o) => o.status === status);
  const offset = Number(url.searchParams.get('offset')) || 0;
  if (!Number.isSafeInteger(offset) || offset < 0) return NextResponse.json({ error: 'Ungültiger Offset' }, { status: 400 });
  if (view === 'active' || view === 'archive') {
    const cards = url.searchParams.get('cards') === '1';
    const records = view === 'active'
      ? prioritizeOrders(orders.map((order) => ({ ...summarizeOrder(order), order })), Date.now()).slice(offset, offset + 200)
      : orders.slice(offset, offset + 200).map((order) => ({ ...summarizeOrder(order), order }));
    return NextResponse.json({
      orders: records.map(({ order, ...summary }) => cards ? toOrderCard(order, summary) : summary),
      stages, nextOffset: offset + 200 < orders.length ? offset + 200 : null,
    });
  }
  const counts = { neu: 0, laufend: 0, abgeschlossen: 0, revenue: 0 };
  const date = berlinParts().dateStr;
  for (const o of orders) {
    if (o.status === 'neu') counts.neu++;
    if (['in_bearbeitung', 'bereit', 'unterwegs'].includes(o.status)) counts.laufend++;
    if (o.status === 'abgeschlossen') counts.abgeschlossen++;
    if (o.status !== 'storniert' && berlinParts(new Date(o.createdAt)).dateStr === date) counts.revenue += o.total;
  }
  return NextResponse.json({
    orders: orders.slice(offset, offset + 200).map((o) => ({
      id: o.id, code: o.code, mode: o.mode, status: o.status, total: o.total, createdAt: o.createdAt,
      request: o.request, ort: o.address?.ort ?? null, customer: { name: o.customer.name },
    })),
    statuses: ORDER_STATUSES, counts, nextOffset: offset + 200 < orders.length ? offset + 200 : null,
  });
}

export async function POST(req: Request) {
  let body;
  try { body = await readJson(req, 64 * 1024); } catch (error) { return invalidRequest(error); }
  const s = await getSessionUser();
  if (s && isDemo(s.user)) return NextResponse.json({ error: 'Demo-Konto' }, { status: 403 });
  if (!consumeLimit('order:public', 45, 60_000)) return NextResponse.json({ error: 'Zu viele Anfragen' }, { status: 429 });
  const invalid = (error: string) => NextResponse.json({ error }, { status: 400 });
  const mode = body.mode;
  if (mode !== 'Lieferung' && mode !== 'Abholung') return invalid('Bitte Abholung oder Lieferung wählen');
  if ((body.request !== undefined && typeof body.request !== 'boolean') || (body.test !== undefined && body.test !== false)) return invalid('Ungültiges Bestellformat');
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (email && !isMailbox(email)) return invalid('Bitte gib eine gültige E-Mail-Adresse an');
  const phoneDigits = phone.replace(/\D/g, '');
  if (name.length < 2 || name.length > 80) return invalid('Bitte gib deinen Namen an');
  if (phoneDigits.length < 6 || phoneDigits.length > 20 || phone.length > 40 || !/^[\d+()/ .-]+$/.test(phone)) return invalid('Bitte gib eine Telefonnummer an');
  const pay = body.pay ?? 'Bar';
  if (pay !== 'Bar' && !(mode === 'Abholung' && pay === 'EC-Karte') && pay !== 'Online') return invalid('Zahlungsart nicht verfügbar');
  const checkoutKey = typeof body.checkoutKey === 'string' && /^[a-f0-9]{32}$/.test(body.checkoutKey) ? body.checkoutKey : null;
  if (!checkoutKey || ((pay === 'Online' || body.expectedTotal !== undefined) && !Number.isSafeInteger(body.expectedTotal))) return invalid('Unvollständige Bestellanfrage');
  const when = body.when ?? '';
  if (typeof when !== 'string') return invalid('Ungültiger Bestellzeitpunkt');
  if (!Array.isArray(body.items) || !body.items.length || body.items.length > 100) return invalid('Ungültiger Warenkorb');
  const requestedItems: { pid: string; qty: number; sel: Record<string, unknown>; note: string }[] = [];
  let quantity = 0;
  for (const raw of body.items) {
    if (!isRecord(raw) || typeof raw.pid !== 'string' || raw.pid.length > 100 || typeof raw.qty !== 'number' ||
        !Number.isInteger(raw.qty) || raw.qty < 1 || raw.qty > 20) return invalid('Ungültiger Warenkorbartikel');
    quantity += raw.qty;
    if (quantity > 200) return invalid('Warenkorb zu groß');
    const selected = raw.sel ?? {};
    if (!isRecord(selected) || Object.keys(selected).length > 30) return invalid('Ungültige Produktauswahl');
    const entries = Object.entries(selected).sort(([a], [b]) => a.localeCompare(b));
    if (entries.some(([group, labels]) => group.length > 80 || !Array.isArray(labels) || labels.length > 100 ||
        labels.some((label) => typeof label !== 'string' || label.length > 120))) return invalid('Ungültige Produktauswahl');
    requestedItems.push({ pid: raw.pid, qty: raw.qty, sel: Object.fromEntries(entries), note: typeof raw.note === 'string' ? raw.note.slice(0, 140) : '' });
  }
  const customer = { name, phone, email: email || undefined, note: typeof body.note === 'string' ? body.note.slice(0, 500) : '' };
  const keyHash = sha256(checkoutKey);
  const deliveryFields = mode === 'Lieferung' ? [body.ort, body.street, body.hnr, body.plz].map((value) => typeof value === 'string' ? value.trim() : '') : [];
  const intent = sha256(JSON.stringify([mode, pay, when, customer, deliveryFields, body.request === true, body.expectedTotal, requestedItems]));
  const respond = (order: OrderRec, status = 200) => {
    if (order.status === 'storniert' || order.status === 'zahlung_abgebrochen') return restartCheckout();
    return NextResponse.json({ order: {
      id: order.id, code: order.code, status: order.status, total: order.total, mode: order.mode, trackingToken: order.trackingToken,
    } }, { status });
  };
  const proofHash = email ? await emailProofHash() : null;
  const askForConfirmation = () => NextResponse.json({
    error: 'Bitte bestätige deine E-Mail-Adresse für diese Bestellung.', verifyEmail: true,
  }, { status: 422 });
  const db = await loadDB();
  const known = db.orders.find((order) => order.submission?.keyHash === keyHash || order.checkout?.keyHash === keyHash);
  if (known?.submission && known.submission.fingerprint !== intent) {
    return NextResponse.json({ error: 'Die Bestellanfrage passt nicht zum ursprünglichen Warenkorb.' }, { status: 409 });
  }
  if (known && !known.checkout) return respond(known);
  const checkout = pay === 'Online' ? stripeCheckout(db.settings) : null;
  if (known?.submission && checkout) return openOnlinePayment(checkout, known, known.checkout?.fingerprint ?? '');
  const now = new Date();
  const orderTime = when ? (when.endsWith(':00') ? parseBerlinSlot(when) : null) : now;
  if (!orderTime || (when && (orderTime.getTime() < now.getTime() + 55 * 60_000 || orderTime.getTime() > now.getTime() + 45 * 86400_000))) {
    return invalid('Ungültiger Bestellzeitpunkt');
  }
  if (canVerifyEmail(db) && !email) {
    return invalid('Bitte gib deine E-Mail-Adresse an.');
  }
  if (email && db.settings.smtp.enabled && emailProofInDB(db, proofHash, keyHash)?.email !== email) {
    return askForConfirmation();
  }
  if (pay === 'Online' && (!checkout || body.request === true)) return invalid('Online-Zahlung ist für diese Bestellung nicht verfügbar.');
  if (!db.settings.onlineOrders || !db.settings.acceptingOrders) {
    return NextResponse.json({ error: 'Wir nehmen gerade keine Online-Bestellungen an.' }, { status: 409 });
  }
  const hoursKey = mode === 'Lieferung' ? 'delivery' : 'pickup';
  const manual = db.settings.manualOff[hoursKey];
  const manualOn = db.settings.manualOn?.[hoursKey];
  const manualOnActive = !!manualOn && new Date(manualOn.until).getTime() > orderTime.getTime();
  if ((manual && new Date(manual.until).getTime() > orderTime.getTime()) || (!manualOnActive && !isOpenAt(db.settings.hours[hoursKey], orderTime, db.settings.specialHours?.[hoursKey], db.settings.vacations))) {
    return NextResponse.json({ error: mode + ' ist zum gewählten Zeitpunkt geschlossen.' }, { status: 409 });
  }
  const items: OrderItem[] = [];
  let subtotal = 0;
  let deposit = 0;
  for (const raw of requestedItems) {
    const product = findProduct(db, raw.pid, orderTime);
    if (!product) return invalid('Produkt nicht verfügbar');
    const priced = priceItem(product, raw.sel ?? {});
    if ('error' in priced) return invalid(priced.error);
    const itemDeposit = productDeposit(product);
    if (!isCents(itemDeposit)) return invalid('Produkt nicht verfügbar');
    deposit += itemDeposit * raw.qty;
    const total = priced.unit * raw.qty;
    items.push({ pid: product.id, name: product.name, qty: raw.qty, unitPrice: priced.unit, total, selections: priced.selections,
      note: raw.note });
    subtotal += total;
  }
  const request = body.request === true;
  let address: OrderRec['address'] = null;
  let fee = 0;
  if (mode === 'Lieferung') {
    const [ort, street, hnr, plz] = deliveryFields;
    if (!ort || ort.length > 100 || !street || street.length > 120 || !hnr || hnr.length > 20 || !/^\d{5}$/.test(plz)) {
      return invalid('Bitte Lieferadresse vollständig ausfüllen');
    }
    const zone = db.zones.find((z) => z.active && z.places.includes(ort));
    if (!zone || !zone.plz.includes(plz) || (Object.hasOwn(PLZOF, ort) && PLZOF[ort] !== plz) || !isCents(zone.min) || !isCents(zone.fee)) {
      return invalid('Adresse liegt außerhalb der verfügbaren Liefergebiete');
    }
    if (subtotal < zone.min && !request) return invalid('Mindestbestellwert für die Lieferzone nicht erreicht');
    if (request && (!db.settings.requestEnabled || subtotal <= 0 || subtotal >= zone.min)) return invalid('Lieferanfrage nicht verfügbar');
    address = { ort, street, hnr, plz };
    fee = zone.fee;
  } else if (request) {
    return invalid('Lieferanfragen sind nur für Lieferungen verfügbar');
  }
  const total = subtotal + fee + deposit;
  const fingerprint = checkout ? sha256(JSON.stringify([mode, when, { ...customer, email }, address, items, fee, deposit])) : '';
  if (body.expectedTotal !== undefined && body.expectedTotal !== total) {
    return NextResponse.json({ error: 'Der Gesamtbetrag hat sich geändert. Bitte prüfe den Warenkorb erneut.' }, { status: 409 });
  }
  if (checkout && (total < 50 || items.length + Number(fee > 0) + Number(deposit > 0) > 100)) {
    return invalid('Warenkorb ist für die Online-Zahlung nicht geeignet.');
  }
  if (!known && !consumeLimit('order:phone:' + sha256(phoneDigits), 5, 600_000)) {
    return NextResponse.json({ error: 'Zu viele Bestellungen' }, { status: 429 });
  }
  const checkoutInputs = (source: typeof db) => JSON.stringify([
    source.settings.acceptingOrders, source.settings.onlineOrders, source.settings.requestEnabled,
    source.settings.hours[hoursKey], source.settings.specialHours?.[hoursKey], source.settings.vacations, source.settings.manualOff[hoursKey],
    source.settings.manualOn?.[hoursKey], source.settings.stripe, source.settings.smtp.enabled,
    ...requestedItems.map(({ pid }) => findProduct(source, pid, orderTime)),
    mode === 'Lieferung' ? source.zones.find((zone) => zone.active && zone.places.includes(deliveryFields[0])) : null,
  ]);
  const validatedInputs = checkoutInputs(db);
  const saved = await mutate((current) => {
    const existing = current.orders.find((entry) => entry.submission?.keyHash === keyHash || entry.checkout?.keyHash === keyHash);
    if (existing) return { order: existing, created: false };
    if (checkoutInputs(current) !== validatedInputs || canVerifyEmail(current) !== canVerifyEmail(db)) return { changed: true } as const;
    const proof = emailProofInDB(current, proofHash, keyHash);
    const confirmed = !!email && proof?.email === email;
    if (email && current.settings.smtp.enabled && !confirmed) return { needsConfirmation: true } as const;
    const ts = nowISO();
    const code = allocateOrderCode(current, false, new Date(ts));
    if (!code) return null;
    const order: OrderRec = {
      id: newId('o_'), code, mode, status: checkout ? 'zahlung_ausstehend' : 'neu', version: 1,
      createdAt: ts, updatedAt: ts, promisedAt: null, promisedMinutes: null, request, test: false,
      customer, address, items, subtotal, fee, deposit, total, pay, paymentStatus: 'offen', when,
      emailConfirmed: confirmed, submission: { keyHash, fingerprint: intent }, trackingToken: randomToken(),
      ...(checkout ? { checkout: { keyHash, fingerprint, live: checkout.live } } : {}),
      history: [{ ts, by: 'Kunde', from: '', to: checkout ? 'zahlung_ausstehend' : 'neu' }],
    };
    current.orders.push(order);
    if (confirmed && proof) {
      if (!proof.lastOrderId) proof.expiresAt = new Date(Date.now() + emailProofMaxAge * 1000).toISOString();
      proof.lastOrderId = order.id;
    }
    appendLog(current, 'kunde', 'order.created', 'order:' + order.code, request ? 'Lieferanfrage' :
      checkout ? 'Zahlung ausstehend' : 'Bestellung erfasst');
    if (!checkout) queueNewOrder(current, order);
    return { order, created: true };
  });
  if (!saved) return NextResponse.json({ error: 'Das Tageslimit für Online-Bestellungen ist erreicht.' }, { status: 409 });
  if ('changed' in saved) return NextResponse.json({ error: 'Der Betrieb oder Warenkorb wurde aktualisiert. Bitte prüfe die Bestellung erneut.' }, { status: 409 });
  if ('needsConfirmation' in saved) return askForConfirmation();
  const { order, created } = saved;
  if (order.submission && order.submission.fingerprint !== intent) {
    return NextResponse.json({ error: 'Die Bestellanfrage passt nicht zum ursprünglichen Warenkorb.' }, { status: 409 });
  }
  if (!checkout) {
    if (created) after(() => notifyTelegram(order));
    return respond(order, created ? 201 : 200);
  }
  return openOnlinePayment(checkout, order, fingerprint);
}

function restartCheckout() {
  return NextResponse.json({
    error: 'Der vorige Bestellvorgang ist beendet. Sende die Bestellung erneut.',
    restartCheckout: true,
  }, { status: 409 });
}

async function openOnlinePayment(checkout: NonNullable<ReturnType<typeof stripeCheckout>>, order: OrderRec, fingerprint: string) {
  if (order.checkout?.fingerprint === fingerprint && order.checkout.live === checkout.live &&
      (order.status === 'zahlung_abgebrochen' || order.status === 'storniert')) return restartCheckout();
  if (order.checkout?.fingerprint !== fingerprint || order.checkout.live !== checkout.live ||
      order.status !== 'zahlung_ausstehend' || Date.now() >= Date.parse(order.createdAt) + 20 * 60_000) {
    return NextResponse.json({ error: 'Dieser Zahlungsvorgang kann nicht erneut geöffnet werden. Prüfe den Zahlungsstatus oder kontaktiere uns.' }, { status: 409 });
  }
  try {
    const intent = await paymentIntent(checkout, order);
    const saved = await mutate((current) => {
      const row = current.orders.find((entry) => entry.id === order.id);
      if (!row?.checkout || row.status !== 'zahlung_ausstehend' || (row.paymentIntentId && row.paymentIntentId !== intent.paymentIntentId)) return false;
      row.paymentIntentId = intent.paymentIntentId;
      return true;
    });
    if (!saved) return NextResponse.json({ error: 'Der Zahlungsstatus hat sich geändert.' }, { status: 409 });
    return NextResponse.json({ order: {
      id: order.id, code: order.code, status: order.status, total: order.total, mode: order.mode, trackingToken: order.trackingToken,
    }, clientSecret: intent.clientSecret, publishableKey: checkout.publishableKey }, { status: 201 });
  } catch {
    return NextResponse.json({ error: 'Die Zahlung konnte nicht vorbereitet werden. Bitte versuche denselben Vorgang erneut.' }, { status: 502 });
  }
}

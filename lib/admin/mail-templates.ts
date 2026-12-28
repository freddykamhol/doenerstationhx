import { formatBerlinDateTime } from './hours';
import { orderDueAt } from './order-workflow';
import type { OrderRec } from './store';

export interface MailTemplate { subject: string; text: string; html: string }

const footer = 'Döner Station by Burak Döner & Co. · Brenkhäuser Straße 14 · 37671 Höxter · 05271 / 6949020';
const pickup = 'Döner Station am Kaufland, Brenkhäuser Straße 14, 37671 Höxter';
const eur = (cents: number) => (cents / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
const esc = (value: string) => value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
const paragraph = (value: string) => '<p style="margin:0 0 16px;line-height:1.55">' + esc(value) + '</p>';

function layout(subject: string, title: string, intro: string, content: { html: string; text: string }, origin: string | null, link?: { label: string; url: string }): MailTemplate {
  const logo = origin ? '<img src="' + esc(origin + '/img/logo.webp') + '" width="132" alt="Döner Station" style="display:block;width:132px;height:auto;color:#fff4da">' : '<strong>DÖNER STATION</strong>';
  const button = link ? '<table role="presentation" cellspacing="0" cellpadding="0" style="margin-top:22px"><tr><td bgcolor="#fac858" style="border-radius:8px"><a href="' + esc(link.url) + '" style="display:inline-block;padding:14px 18px;font-weight:bold;color:#1b140a;text-decoration:none">' + esc(link.label) + '</a></td></tr></table>' : '';
  return {
    subject,
    text: [title, intro, content.text, link ? link.label + '\n' + link.url : '', footer].filter(Boolean).join('\n\n'),
    html: `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#f4efe6;font-family:Arial,Helvetica,sans-serif;color:#231a12">
<div style="display:none;max-height:0;max-width:0;overflow:hidden;mso-hide:all">${esc(intro)}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#f4efe6"><tr><td align="center" style="padding:20px 10px">
<!--[if mso]><table role="presentation" width="600"><tr><td><![endif]-->
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#fffdf8;color:#231a12">
<tr><td bgcolor="#1c1710" style="padding:18px 22px;color:#fff4da;border-bottom:4px solid #fac858">${logo}</td></tr>
<tr><td style="padding:26px 22px"><h1 style="margin:0 0 14px;font-size:26px;line-height:1.18">${esc(title)}</h1>${paragraph(intro)}${content.html}${button}</td></tr>
<tr><td bgcolor="#efe7d9" style="padding:18px 22px;color:#4f4132;font-size:13px;line-height:1.5">${esc(footer)}${origin ? '<br><a style="color:#45321b" href="' + esc(origin + '/impressum') + '">Impressum</a> · <a style="color:#45321b" href="' + esc(origin + '/datenschutz') + '">Datenschutz</a>' : ''}</td></tr>
</table><!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`,
  };
}

const events = {
  received: ['Bestellung eingegangen', 'Wir haben deine Bestellung erhalten. Die Annahme folgt separat.'],
  staff: ['Neue Bestellung', 'Ein neuer Auftrag wartet in der Bestellzentrale.'],
  accepted: ['Bestellung angenommen', 'Wir haben deine Bestellung angenommen.'],
  updated: ['Geschätzte Zeit aktualisiert', 'Wir haben die voraussichtliche Abhol- oder Lieferzeit angepasst.'],
  ready: ['Abholbereit', 'Deine Bestellung wartet bei uns auf dich.'],
  driving: ['Fahrer unterwegs', 'Deine Bestellung ist auf dem Weg zu dir.'],
  completed: ['Bestellung abgeschlossen', 'Danke für deine Bestellung und guten Appetit!'],
  rejected: ['Bestellung abgelehnt', 'Wir können diesen Auftrag leider nicht annehmen.'],
  cancelled: ['Bestellung storniert', 'Dein Auftrag wurde storniert.'],
  paid: ['Online-Zahlung bestätigt', 'Deine Zahlung war erfolgreich. Die Bestellung liegt zur Annahme vor.'],
  expired: ['Zahlung abgelaufen', 'Der Checkout ist abgelaufen. Daraus ist kein Auftrag zur Zubereitung entstanden.'],
  refunded: ['Erstattung bestätigt', 'Die Erstattung wurde durch Stripe bestätigt.'],
} as const;

export type OrderMailEvent = keyof typeof events;

export function orderMail(order: OrderRec, event: OrderMailEvent, origin: string | null) {
  const [title, intro] = order.request && event === 'received'
    ? ['Lieferanfrage eingegangen', 'Wir prüfen, ob wir deine Lieferung übernehmen können. Die Zusage folgt separat.']
    : order.request && event === 'rejected'
      ? ['Lieferanfrage abgelehnt', 'Wir können die Lieferung für diese Anfrage leider nicht übernehmen.']
      : events[event];
  const address = order.address ? [order.address.street + ' ' + order.address.hnr, order.address.plz + ' ' + order.address.ort].join(', ') : pickup;
  const due = orderDueAt(order);
  const payment = { offen: 'Offen', bezahlt: 'Bezahlt', teilweise_erstattet: 'Teilweise erstattet', erstattet: 'Erstattet' }[order.paymentStatus ?? 'offen'];
  const details = [
    ['Bestellung', '#' + order.code + ' · ' + formatBerlinDateTime(new Date(order.createdAt))],
    [order.mode, address],
    ...(due ? [['Voraussichtlich', formatBerlinDateTime(new Date(due))]] : []),
    ['Zahlung', order.pay + ' · ' + payment],
    ...(order.checkout?.refunded ? [['Erstattet', eur(order.checkout.refunded)]] : []),
    ...(order.status === 'storniert' && event === 'refunded' ? [['Auftrag', 'Storniert']] : []),
  ];
  const costs = [['Zwischensumme', eur(order.subtotal)], ...(order.fee ? [['Liefergebühr', eur(order.fee)]] : []),
    ...(order.deposit ? [['Pfand', eur(order.deposit)]] : []), ['Gesamt', eur(order.total)]];
  const items = order.items.map((item) => ({
    name: item.qty + ' × ' + item.name,
    extras: item.selections.map(({ group, label, price }) => group + ' · ' + label + (price ? ' (' + eur(price) + ')' : '')),
    amount: eur(item.total),
    unit: eur(item.unitPrice) + ' pro Stück',
  }));
  const row = (label: string, value: string) => '<tr><td style="padding:9px 5px 9px 0;border-bottom:1px solid #ece1d2;overflow-wrap:anywhere">' +
    label + '</td><td align="right" style="padding:9px 0 9px 5px;border-bottom:1px solid #ece1d2">' + value + '</td></tr>';
  const content = {
    text: [...details.map(([key, value]) => key + ' · ' + value),
      ...items.map((item) => [item.name + ' · ' + item.amount + ' · ' + item.unit, ...item.extras].join('\n')),
      ...costs.map(([key, value]) => key + ' · ' + value)].join('\n'),
    html: details.map(([key, value]) => paragraph(key + ' · ' + value)).join('') +
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;line-height:1.45">' +
      items.map((item) => row('<strong>' + esc(item.name) + '</strong><br>' + esc(item.unit) +
        (item.extras.length ? '<br>' + item.extras.map(esc).join('<br>') : ''), esc(item.amount))).join('') +
      costs.map(([key, value]) => row(esc(key), '<strong>' + esc(value) + '</strong>')).join('') + '</table>',
  };
  const link = origin && (event === 'staff'
    ? { label: 'Bestellzentrale öffnen', url: origin + '/admin/orders' }
    : order.trackingToken ? { label: 'Bestellung verfolgen', url: origin + '/bestellstatus#' + order.trackingToken } : undefined);
  return layout(title + ' · #' + order.code, title, intro, content, origin, link || undefined);
}

export function emailConfirmMail(token: string, origin: string) {
  return layout('E-Mail-Adresse bestätigen', 'E-Mail-Adresse bestätigen', 'Bestätige deine E-Mail-Adresse, um Nachrichten zu deiner Bestellung zu erhalten.', {
    html: paragraph('Der Link ist 30 Minuten gültig. Wenn du ihn nicht angefordert hast, kannst du diese Nachricht ignorieren.'),
    text: 'Der Link ist 30 Minuten gültig. Wenn du ihn nicht angefordert hast, kannst du diese Nachricht ignorieren.',
  }, origin, { label: 'E-Mail-Adresse bestätigen', url: origin + '/email-bestaetigen#' + token });
}

export function smtpTestMail(origin: string | null) {
  return layout('Döner Station · SMTP-Test', 'E-Mail-Versand getestet', 'Diese Testnachricht wurde über die konfigurierte SMTP-Verbindung versendet.',
    { html: '', text: '' }, origin);
}

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import ts from 'typescript';

async function moduleUrl(name, dependencies = {}) {
  const source = await readFile(new URL('../lib/admin/' + name + '.ts', import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } });
  const linked = outputText.replace(/from '(\.\/[a-z-]+)'/g, (original, path) => dependencies[path] ? "from '" + dependencies[path] + "'" : original);
  return 'data:text/javascript;base64,' + Buffer.from(linked).toString('base64');
}

const hours = await moduleUrl('hours');
const workflow = await moduleUrl('order-workflow', { './hours': hours });
const { orderMail, emailConfirmMail, smtpTestMail } = await import(await moduleUrl('mail-templates', {
  './hours': hours, './order-workflow': workflow,
}));

const origin = 'https://restaurant.example.invalid';
const token = 'ab'.repeat(32);
const order = {
  code: '20261228-0001', createdAt: '2026-12-28T13:00:00Z', promisedAt: '2026-12-28T13:45:00Z', when: '',
  mode: 'Lieferung', status: 'in_bearbeitung', paymentStatus: 'teilweise_erstattet', pay: 'Online', trackingToken: token,
  address: { street: 'Lange Beispielstraße & Nebenweg', hnr: '8', plz: '37671', ort: 'Höxter' },
  subtotal: 2400, fee: 400, deposit: 50, total: 2850, checkout: { refunded: 300 },
  items: [{
    name: 'Kebab <Spezial> mit frisch gebackenem Brot und einer langen Zutatenbezeichnung', qty: 2, total: 2400, unitPrice: 1200,
    selections: Array.from({ length: 10 }, (_, index) => ({ group: 'Extra', label: 'Option ' + index + ' & Beilage', price: 100 })),
  }],
};

const mailEvents = ['received', 'staff', 'accepted', 'updated', 'ready', 'driving', 'completed', 'rejected', 'cancelled', 'paid', 'expired', 'refunded'];

test('Alle Bestellvorlagen liefern HTML und Text mit unveränderten Preisen und sicherer Darstellung', () => {
  for (const event of mailEvents) {
    for (const mode of ['Abholung', 'Lieferung']) {
      const fixture = { ...order, mode, address: mode === 'Lieferung' ? order.address : null };
      const mail = orderMail(fixture, event, origin);
      assert.match(mail.subject, /#20261228-0001/);
      assert.match(mail.html, /<html lang="de">/);
      assert.match(mail.html, /mso-hide:all/);
      assert.match(mail.html, /<table role="presentation"/);
      assert.match(mail.html, /&lt;Spezial&gt;/);
      assert.doesNotMatch(mail.html, /<Spezial>/);
      assert.match(mail.html, /Option 9 &amp; Beilage/);
      assert.match(mail.text, /Option 9 & Beilage/);
      assert.match(mail.text, /28,50/);
      assert.match(mail.text, /12,00/);
      assert.match(mail.text, /14:45/);
      assert.match(mail.text, mode === 'Lieferung' ? /Lange Beispielstraße/ : /Brenkhäuser Straße/);
      assert(mail.text.includes(event === 'staff' ? '/admin/orders' : '/bestellstatus#' + token));
    }
  }
  assert.match(orderMail({ ...order, request: true }, 'received', origin).subject, /Lieferanfrage/);
  assert.match(orderMail({ ...order, request: true }, 'rejected', origin).subject, /Lieferanfrage/);
});

test('SMTP-Test und Verifizierung enthalten eine Textalternative und keine Bestelldaten', () => {
  const verification = emailConfirmMail(token, origin);
  assert.match(verification.html, /E-Mail-Adresse bestätigen/);
  assert(verification.text.includes('/email-bestaetigen#' + token));
  assert.doesNotMatch(verification.text, /20261228-0001/);
  const testMail = smtpTestMail(origin);
  assert.match(testMail.subject, /SMTP-Test/);
  assert.match(testMail.text, /SMTP-Verbindung/);
  assert.doesNotMatch(testMail.html, /bestellstatus/);
});

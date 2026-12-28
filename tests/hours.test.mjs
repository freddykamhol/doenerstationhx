import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import ts from 'typescript';

const source = await readFile(new URL('../lib/admin/hours.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } });
const { parseBerlinSlot, isOpenAt, nextClosing, nextOpening, publicHoursSchedule, validateVacations } = await import('data:text/javascript;base64,' + Buffer.from(outputText).toString('base64'));

test('Europe/Berlin löst Sommerzeitlücke und doppelte Winterzeit eindeutig auf', () => {
  assert.equal(parseBerlinSlot('2026-03-29 02:00'), null);
  assert.equal(parseBerlinSlot('2026-10-25 02:00').toISOString(), '2026-10-25T00:00:00.000Z');
  assert.equal(parseBerlinSlot('2026-10-25 03:00').toISOString(), '2026-10-25T02:00:00.000Z');
  assert.equal(parseBerlinSlot('2026-02-31 12:00'), null);
  assert.equal(nextOpening({ 0: { open: '02:30', close: '05:00' } }, new Date('2026-03-29T00:00:00Z')).toISOString(),
    '2026-03-29T01:00:00.000Z');
});

test('Mitternachtsübergreifende Öffnung endet am folgenden Kalendertag', () => {
  const hours = { 6: { open: '18:00', close: '02:00' } };
  const sunday = new Date('2026-12-27T00:15:00Z');
  assert.equal(isOpenAt(hours, sunday), true);
  assert.equal(nextClosing(hours, sunday).toISOString(), '2026-12-27T01:00:00.000Z');
  assert.equal(isOpenAt(hours, new Date('2026-12-27T01:00:00Z')), false);
});

test('Ein Sondertag überschreibt seine Wochenzeiten und übernimmt die Nachtöffnung des Vortags', () => {
  const hours = { 6: { open: '18:00', close: '02:00' }, 0: { open: '12:00', close: '20:00' } };
  const morning = new Date('2026-12-27T00:15:00Z');
  const midday = new Date('2026-12-27T12:15:00Z');
  assert.equal(isOpenAt(hours, morning, { '2026-12-27': null }), true);
  assert.equal(isOpenAt(hours, midday, { '2026-12-27': null }), false);
  assert.equal(nextOpening(hours, morning, { '2026-12-27': { open: '16:00', close: '18:00' } }).toISOString(),
    '2026-12-27T15:00:00.000Z');
});

test('Urlaubszeitraum schließt den Shop, Sondertag hat Vorrang', () => {
  const hours = { 1: { open: '11:30', close: '21:00' }, 2: { open: '11:30', close: '21:00' } };
  const vacations = [{ from: '2026-12-28', to: '2026-12-29' }];
  const monday = new Date('2026-12-28T12:00:00Z');
  const tuesday = new Date('2026-12-29T12:00:00Z');
  assert.equal(isOpenAt(hours, monday, {}, vacations), false);
  assert.equal(isOpenAt(hours, tuesday, {}, vacations), false);
  assert.equal(isOpenAt(hours, monday, { '2026-12-28': { open: '12:00', close: '20:00' } }, vacations), true);
  assert.equal(nextOpening(hours, monday, {}, vacations).toISOString(), '2027-01-04T10:30:00.000Z');
});

test('validateVacations prüft Datumsreihenfolge, Überlappung und Hinweis', () => {
  assert.equal(validateVacations([{ from: '2026-12-24', to: '2026-12-26', note: 'Betriebsurlaub' }]), true);
  assert.equal(validateVacations([{ from: '2026-12-26', to: '2026-12-24' }]), false);
  assert.equal(validateVacations([{ from: '2026-02-30', to: '2026-03-01' }]), false);
  assert.equal(validateVacations([{ from: '2026-12-24', to: '2026-12-26' }, { from: '2026-12-25', to: '2026-12-27' }]), false);
  assert.equal(validateVacations([{ from: '2026-12-24', to: '2026-12-26', note: 'x'.repeat(121) }]), false);
  assert.equal(validateVacations('2026-12-24'), false);
});

test('Öffnungszeiten zeigen aktuellen Urlaub und berücksichtigen eine Sonderöffnung pro Bestellart', () => {
  const config = {
    now: '2026-12-27T23:15:00Z',
    vacations: [{ from: '2026-12-24', to: '2026-12-26' }, { from: '2026-12-28', to: '2026-12-30' }],
    specialHours: {
      pickup: { '2026-12-28': { open: '14:00', close: '17:00' }, '2027-01-20': null },
      delivery: { '2026-12-27': null, '2026-12-29': { open: '17:00', close: '19:00' } },
    },
  };
  const schedule = publicHoursSchedule(config);
  assert.deepEqual(schedule.overrides, { pickup: 'Heute 14:00–17:00 Uhr', delivery: 'Heute geschlossen' });
  assert.equal(schedule.hero.title, 'Sonderöffnungszeiten');
  assert.match(schedule.hero.detail, /28\.12\.2026.*Abholung 14:00–17:00 Uhr/);
  assert.match(schedule.notices[0].detail, /Sonderöffnungen beachten/);
  assert.deepEqual(schedule.notices.map((notice) => notice.date), ['2026-12-28', '2026-12-28', '2026-12-29', '2027-01-20']);

  const afterVacation = publicHoursSchedule({ ...config, now: '2026-12-31T12:00:00Z' });
  assert.equal(afterVacation.hero, undefined);
  assert.deepEqual(afterVacation.overrides, {});
  assert.equal(afterVacation.notices.length, 1);
});

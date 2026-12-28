import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import ts from 'typescript';

const source = await readFile(new URL('../lib/admin/hours.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } });
const { parseBerlinSlot, isOpenAt, nextClosing, nextOpening } = await import('data:text/javascript;base64,' + Buffer.from(outputText).toString('base64'));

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

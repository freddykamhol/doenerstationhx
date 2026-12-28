import { NextResponse } from 'next/server';
import { readJson, invalidRequest } from '@/lib/admin/request';
import { mutate } from '@/lib/admin/store';
import { getSessionUser, sessionInDB, checkCsrf, isDemo } from '@/lib/admin/auth';
import { appendLog } from '@/lib/admin/log';
import { nextClosing, nextOpening } from '@/lib/admin/hours';

export async function POST(req: Request) {
  const s = await getSessionUser();
  if (!s) return NextResponse.json({ error: 'Nicht angemeldet' }, { status: 401 });
  if (!checkCsrf(req, s.csrf) || isDemo(s.user)) return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 });
  let b;
  try { b = await readJson(req, 4096); } catch (error) { return invalidRequest(error); }
  const { mode, action, reason } = b;
  if ((mode !== 'delivery' && mode !== 'pickup') || (action !== 'on' && action !== 'off' && action !== 'open') ||
      (reason !== undefined && (typeof reason !== 'string' || reason.length > 120))) {
    return NextResponse.json({ error: 'Modus oder Aktion ungültig' }, { status: 400 });
  }
  return mutate((db) => {
    const current = sessionInDB(db, s.tokenHash);
    if (!current || isDemo(current.user)) return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 });
    db.settings.manualOn = db.settings.manualOn ?? { pickup: null, delivery: null };
    const until = action === 'off' ? nextOpening(db.settings.hours[mode], new Date(), db.settings.specialHours?.[mode], db.settings.vacations)?.toISOString()
      : action === 'open' ? nextClosing(db.settings.hours[mode], new Date(), db.settings.specialHours?.[mode], db.settings.vacations)?.toISOString() : null;
    if (action !== 'on' && until === null) {
      return NextResponse.json({ error: 'Keine nächste Öffnung berechenbar. Bitte Öffnungszeiten prüfen.' }, { status: 422 });
    }
    if (action === 'off') {
      db.settings.manualOff[mode] = { until: until!, by: current.user.username, reason: typeof reason === 'string' ? reason : '' };
      db.settings.manualOn[mode] = null;
    } else if (action === 'open') {
      db.settings.manualOn[mode] = { until: until!, by: current.user.username, reason: typeof reason === 'string' ? reason : '' };
      db.settings.manualOff[mode] = null;
    } else {
      db.settings.manualOff[mode] = null;
      db.settings.manualOn[mode] = null;
    }
    appendLog(db, current.user.username, 'mode.' + action, 'mode:' + mode,
      action === 'off' ? 'Pausiert bis ' + until : action === 'open' ? 'Außerplanmäßig geöffnet bis ' + until : 'Wieder aktiviert');
    return NextResponse.json({ ok: true, nextOpening: until });
  });
}

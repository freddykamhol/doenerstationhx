import { mariaConfig, mariaRequested } from '@/lib/admin/mariadb-store';
import { NextResponse } from 'next/server';
import { loadDB, mutate, type DB } from '@/lib/admin/store';
import { getSessionUser, sessionInDB, checkCsrf, canAccessSettings, masterActive, MASTER_TTL_MS, setMasterUntil, verifyPassword, hashPassword, validNewPassword, isDemo } from '@/lib/admin/auth';
import { addLog, appendLog } from '@/lib/admin/log';
import { decryptSecret, encryptSecret } from '@/lib/admin/crypto';
import { parseBerlinSlot, validateHours, validateVacations, type DayHours, type SpecialHours, type WeekHours } from '@/lib/admin/hours';
import { isRecord, readJson, invalidRequest, InvalidRequest } from '@/lib/admin/request';
import { isChatId, isTelegramToken, isMailbox, targetConfigured, validHost, validPort } from '@/lib/admin/integrations';
import { checkoutOrigin, stripeCheckout, webhookSecret } from '@/lib/admin/stripe';
import { consumeLimit, resetLimit } from '@/lib/admin/rate-limit';

function publicSettings({ settings: s }: DB) {
  const activeStore = mariaRequested() ? mariaConfig() : null;
  const maria = activeStore ?? s.mariadb;
  return {
    hours: s.hours, specialHours: s.specialHours ?? { pickup: {}, delivery: {} }, vacations: s.vacations ?? [], manualOff: s.manualOff,
    telegram: { enabled: s.telegram.enabled, chatId: s.telegram.chatId, hasToken: !!s.telegram.botToken, chats: s.telegram.chats ?? { orders: { enabled: false, chatId: '' }, driver: { enabled: false, chatId: '' } } },
    smtp: { enabled: s.smtp.enabled, host: s.smtp.host, port: s.smtp.port, secure: s.smtp.secure, user: s.smtp.user, from: s.smtp.from, orderEmail: s.smtp.orderEmail, hasPass: !!s.smtp.pass },
    mariadb: { activeStore: !!activeStore, enabled: !!activeStore || s.mariadb.enabled,
      host: maria.host, port: maria.port, database: maria.database, user: maria.user, ssl: activeStore ? 'verify-ca' : s.mariadb.ssl,
      hasPass: !!activeStore || !!s.mariadb.pass },
    stripe: { enabled: !!stripeCheckout(s), hasSecret: !!s.stripe?.secretKey, hasPublishable: !!s.stripe?.publishableKey, ready: !!checkoutOrigin() && !!webhookSecret() },
    stripeEnv: { mode: process.env.STRIPE_MODE === 'test' || process.env.STRIPE_MODE === 'live', origin: !!checkoutOrigin(), webhook: !!webhookSecret() },
    demoEnabled: s.demoEnabled, acceptingOrders: s.acceptingOrders, onlineOrders: s.onlineOrders,
    requestEnabled: s.requestEnabled, allowPrivateHosts: s.allowPrivateHosts,
  };
}

const unauthorized = () => NextResponse.json({ error: 'Nicht angemeldet' }, { status: 401 });
const forbidden = () => NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 });
const locked = () => NextResponse.json({ error: 'Masterpasswort erforderlich', needMaster: true }, { status: 423 });

export async function GET() {
  const s = await getSessionUser();
  if (!s) return unauthorized();
  if (!canAccessSettings(s.user)) return forbidden();
  if (!masterActive(s.masterUntil)) return locked();
  return NextResponse.json({ settings: publicSettings(await loadDB()) });
}

const flags = ['acceptingOrders', 'onlineOrders', 'requestEnabled', 'allowPrivateHosts', 'demoEnabled'] as const;
function bool(value: unknown, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  if (typeof value !== 'boolean') throw new InvalidRequest();
  return value;
}
function str(value: unknown, fallback: string, limit: number): string {
  if (value === undefined) return fallback;
  if (typeof value !== 'string') throw new InvalidRequest();
  const trimmed = value.trim();
  if (trimmed.length > limit || /[\r\n\x00]/.test(trimmed)) throw new InvalidRequest();
  return trimmed;
}
function safeHours(hours: WeekHours): WeekHours {
  return Object.fromEntries(Array.from({ length: 7 }, (_, i) => {
    const day = hours[i];
    return [i, day ? { open: day.open, close: day.close } : null];
  }));
}

function safeSpecialHours(value: unknown): SpecialHours {
  if (!isRecord(value) || Object.keys(value).length > 100) throw new InvalidRequest();
  return Object.fromEntries(Object.entries(value).map(([date, hours]) => {
    if (!parseBerlinSlot(date + ' 00:00') || !validateHours({ 0: hours })) throw new InvalidRequest();
    const day = hours as DayHours;
    return [date, day ? { open: day.open, close: day.close } : null];
  }));
}

export async function PUT(req: Request) {
  const s = await getSessionUser();
  if (!s) return unauthorized();
  if (!canAccessSettings(s.user) || !checkCsrf(req, s.csrf)) return forbidden();
  if (!masterActive(s.masterUntil)) return locked();
  let body;
  try { body = await readJson(req, 16_384); } catch (error) { return invalidRequest(error); }
  if (body.mariadb !== undefined && mariaRequested()) {
    return NextResponse.json({ error: 'MariaDB-Verbindungsdaten werden in der Serverumgebung verwaltet.' }, { status: 409 });
  }

  try {
    return await mutate((db) => {
      const current = sessionInDB(db, s.tokenHash);
      if (!current || !canAccessSettings(current.user)) return forbidden();
      if (!masterActive(current.masterUntil)) return locked();
      const st = db.settings;
      if (body.hours !== undefined) {
        if (!isRecord(body.hours) || !validateHours(body.hours.pickup) || !validateHours(body.hours.delivery)) throw new InvalidRequest();
        st.hours = { pickup: safeHours(body.hours.pickup), delivery: safeHours(body.hours.delivery) };
      }
      if (body.specialHours !== undefined) {
        if (!isRecord(body.specialHours)) throw new InvalidRequest();
        st.specialHours = { pickup: safeSpecialHours(body.specialHours.pickup), delivery: safeSpecialHours(body.specialHours.delivery) };
      }
      if (body.vacations !== undefined) {
        if (!validateVacations(body.vacations)) throw new InvalidRequest();
        st.vacations = body.vacations.map((v) => ({ from: v.from, to: v.to, ...(v.note ? { note: v.note } : {}) }));
      }
      for (const key of flags) st[key] = bool(body[key], st[key]);
      if (body.demoEnabled === false) {
        const ids = new Set(db.users.filter(isDemo).map((u) => u.id));
        db.sessions = db.sessions.filter((session) => !ids.has(session.userId));
      }
      if (body.telegram !== undefined) {
        if (!isRecord(body.telegram)) throw new InvalidRequest();
        const token = str(body.telegram.botToken, '', 160);
        const chatId = str(body.telegram.chatId, st.telegram.chatId, 40);
        const enabled = bool(body.telegram.enabled, st.telegram.enabled);
        const chats = body.telegram.chats;
        const parsedChats = st.telegram.chats ?? { orders: { enabled: false, chatId: '' }, driver: { enabled: false, chatId: '' } };
        if (chats !== undefined) {
          if (!isRecord(chats)) throw new InvalidRequest();
          for (const key of ['orders', 'driver'] as const) {
            if (chats[key] !== undefined) {
              if (!isRecord(chats[key])) throw new InvalidRequest();
              const c = chats[key];
              parsedChats[key] = { enabled: bool(c.enabled, parsedChats[key].enabled), chatId: str(c.chatId, parsedChats[key].chatId, 40) };
              if (parsedChats[key].enabled && !parsedChats[key].chatId) throw new InvalidRequest();
            }
          }
        }
        if ((token && !isTelegramToken(token)) || (chatId && !isChatId(chatId)) || (enabled && (!chatId || (!token && !st.telegram.botToken)))) throw new InvalidRequest();
        st.telegram = { enabled, chatId, botToken: token ? encryptSecret(token) : st.telegram.botToken, chats: parsedChats };
      }
      if (body.smtp !== undefined) {
        const old = st.smtp;
        const patch = body.smtp;
        if (!isRecord(patch)) throw new InvalidRequest();
        const host = str(patch.host, old.host, 253).toLowerCase();
        const port = patch.port ?? old.port;
        const user = str(patch.user, old.user, 120);
        const from = str(patch.from, old.from, 254);
        const orderEmail = str(patch.orderEmail, old.orderEmail, 254);
        const pass = str(patch.pass, '', 1024);
        const enabled = bool(patch.enabled, old.enabled);
        const secure = bool(patch.secure, old.secure);
        if (!validPort(port)) throw new InvalidRequest(400, 'SMTP-Port ist ungültig.');
        if (host && !validHost(host)) throw new InvalidRequest(400, 'SMTP-Host muss ein DNS-Name sein (z. B. smtp.example.de).');
        if (from && !isMailbox(from)) throw new InvalidRequest(400, 'Absender ist keine gültige E-Mail-Adresse.');
        if (orderEmail && !isMailbox(orderEmail)) throw new InvalidRequest(400, 'Bestell-Empfänger ist keine gültige E-Mail-Adresse.');
        if (enabled && !targetConfigured('smtp', host, port)) {
          throw new InvalidRequest(400, 'ADMIN_SMTP_TARGETS enthält ' + host + ':' + port + ' nicht. Bitte in der Serverumgebung eintragen und neu starten.');
        }
        if (enabled && (!user || !isMailbox(from || user) || !orderEmail || (!pass && !old.pass))) {
          throw new InvalidRequest(400, 'Für SMTP aktiv: Benutzername, Absender und Passwort angeben.');
        }
        if (!pass && old.pass && (host !== old.host.toLowerCase() || port !== old.port || user !== old.user)) {
          throw new InvalidRequest(400, 'Passwort neu eingeben, wenn Host, Port oder Benutzer geändert werden.');
        }
        st.smtp = { enabled, host, port, secure, user, from, orderEmail, pass: pass ? encryptSecret(pass) : old.pass };
      }
      if (body.mariadb !== undefined) {
        const old = st.mariadb;
        const patch = body.mariadb;
        if (!isRecord(patch)) throw new InvalidRequest();
        const host = str(patch.host, old.host, 253).toLowerCase();
        const port = patch.port ?? old.port;
        const database = str(patch.database, old.database, 80);
        const user = str(patch.user, old.user, 80);
        const pass = str(patch.pass, '', 1024);
        const enabled = bool(patch.enabled, old.enabled);
        const ssl = patch.ssl ?? (old.ssl === 'none' ? 'verify-ca' : old.ssl);
        if (!validPort(port) || (host && !validHost(host)) || (ssl !== 'required' && ssl !== 'verify-ca') ||
            (enabled && (!targetConfigured('mariadb', host, port) || !user || !database)) ||
            (!pass && old.pass && (host !== old.host.toLowerCase() || port !== old.port || user !== old.user || database !== old.database))) throw new InvalidRequest();
        st.mariadb = { enabled, host, port, database, user, pass: pass ? encryptSecret(pass) : old.pass, ssl };
      }
      if (body.stripe !== undefined) {
        if (!isRecord(body.stripe)) throw new InvalidRequest();
        const old = db.settings.stripe ?? { enabled: false, secretKey: '', publishableKey: '' };
        const secret = str(body.stripe.secretKey, '', 256).replace(/\s+/g, '');
        const publishable = str(body.stripe.publishableKey, '', 256).replace(/\s+/g, '');
        const enabled = bool(body.stripe.enabled, old.enabled);
        if (secret && !/^(?:sk|rk)_(test|live)_[A-Za-z0-9]{16,}$/.test(secret)) {
          throw new InvalidRequest(400, 'Secret Key muss mit sk_… oder rk_… beginnen (mind. 16 Zeichen danach).');
        }
        if (publishable && !/^pk_(test|live)_[A-Za-z0-9]{16,}$/.test(publishable)) {
          throw new InvalidRequest(400, 'Publishable Key muss mit pk_… beginnen (mind. 16 Zeichen danach).');
        }
        if (enabled) {
          const key = secret || (old.secretKey ? decryptSecret(old.secretKey) : '');
          const pk = publishable || old.publishableKey || '';
          if (process.env.STRIPE_MODE !== 'test' && process.env.STRIPE_MODE !== 'live') {
            throw new InvalidRequest(400, 'STRIPE_MODE fehlt in der Serverumgebung (test oder live).');
          }
          if (!checkoutOrigin()) {
            throw new InvalidRequest(400, 'ADMIN_ORIGIN fehlt oder ist ungültig (z. B. https://doenerstation-hoexter.de).');
          }
          if (!webhookSecret()) {
            throw new InvalidRequest(400, 'STRIPE_WEBHOOK_SECRET fehlt oder ist ungültig (whsec_…).');
          }
          if (!new RegExp('^(?:sk|rk)_' + process.env.STRIPE_MODE + '_[A-Za-z0-9]{16,}$').test(key)) {
            throw new InvalidRequest(400, 'Secret Key passt nicht zu STRIPE_MODE=' + process.env.STRIPE_MODE + ' (z. B. rk_test_… oder sk_test_…).');
          }
          if (!new RegExp('^pk_' + process.env.STRIPE_MODE + '_[A-Za-z0-9]{16,}$').test(pk)) {
            throw new InvalidRequest(400, 'Publishable Key passt nicht zu STRIPE_MODE=' + process.env.STRIPE_MODE + ' (z. B. pk_test_…).');
          }
        }
        st.stripe = { enabled, secretKey: secret ? encryptSecret(secret) : old.secretKey, publishableKey: publishable || old.publishableKey || '' };
      }
      const changed = ['hours', 'specialHours', 'vacations', ...flags, 'telegram', 'smtp', 'mariadb', 'stripe'].filter((key) => Object.hasOwn(body, key));
      appendLog(db, s.user.username, 'settings.update', 'settings', changed.join(', '));
      return NextResponse.json({ settings: publicSettings(db) });
    });
  } catch (error) {
    if (error instanceof InvalidRequest) return invalidRequest(error);
    return NextResponse.json({ error: 'Einstellungen konnten nicht gespeichert werden' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const s = await getSessionUser();
  if (!s) return unauthorized();
  if (!canAccessSettings(s.user) || !checkCsrf(req, s.csrf)) return forbidden();
  let body;
  try { body = await readJson(req, 4096); } catch (error) { return invalidRequest(error); }
  const { masterPassword, newMasterPassword } = body;
  if (typeof masterPassword !== 'string' || !masterPassword || masterPassword.length > 256 ||
      (newMasterPassword !== undefined && (!validNewPassword(newMasterPassword) || newMasterPassword === masterPassword))) {
    return invalidRequest(new InvalidRequest());
  }
  const key = 'master';
  if (!consumeLimit(key, 5, 900_000)) return NextResponse.json({ error: 'Zu viele Versuche' }, { status: 429, headers: { 'Retry-After': '900' } });
  const masterHash = (await loadDB()).settings.masterHash;
  if (!masterHash || !await verifyPassword(masterPassword, masterHash)) {
    await addLog(s.user.username, 'master.failed', 'settings', 'Master-Prüfung fehlgeschlagen', false);
    return NextResponse.json({ error: 'Masterpasswort falsch oder nicht eingerichtet' }, { status: 401 });
  }
  if (typeof newMasterPassword === 'string') {
    if (await verifyPassword(newMasterPassword, s.user.passwordHash)) return invalidRequest(new InvalidRequest());
    const replacement = await hashPassword(newMasterPassword);
    const changed = await mutate((db) => {
      const current = sessionInDB(db, s.tokenHash);
      if (!current || !canAccessSettings(current.user) || db.settings.masterHash !== masterHash) return false;
      db.settings.masterHash = replacement;
      for (const session of db.sessions) session.masterUntil = null;
      appendLog(db, s.user.username, 'master.rotate', 'settings', 'Masterpasswort geändert');
      return true;
    });
    if (!changed) return forbidden();
    resetLimit(key);
    return NextResponse.json({ ok: true, masterUntil: null });
  }
  const until = new Date(Date.now() + MASTER_TTL_MS).toISOString();
  if (!(await setMasterUntil(s, until, masterHash))) return forbidden();
  resetLimit(key);
  return NextResponse.json({ ok: true, masterUntil: until });
}

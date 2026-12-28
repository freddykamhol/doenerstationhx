import { mariaRequested } from '@/lib/admin/mariadb-store';
import { NextResponse } from 'next/server';
import { connect } from 'node:net';
import { loadDB } from '@/lib/admin/store';
import { getSessionUser, checkCsrf, canAccessSettings, masterActive } from '@/lib/admin/auth';
import { addLog } from '@/lib/admin/log';
import { decryptSecret } from '@/lib/admin/crypto';
import { readJson, invalidRequest } from '@/lib/admin/request';
import { isChatId, isTelegramToken, isMailbox, targetConfigured, resolveTarget, sendSmtp, sendTelegram, validPort } from '@/lib/admin/integrations';
import { smtpTestMail } from '@/lib/admin/mail-templates';
import { mailOrigin } from '@/lib/admin/mail-queue';
import { consumeLimit } from '@/lib/admin/rate-limit';

export async function POST(req: Request) {
  const s = await getSessionUser();
  if (!s) return NextResponse.json({ error: 'Nicht angemeldet' }, { status: 401 });
  if (!canAccessSettings(s.user) || !checkCsrf(req, s.csrf)) return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 });
  if (!masterActive(s.masterUntil)) return NextResponse.json({ error: 'Masterpasswort erforderlich', needMaster: true }, { status: 423 });
  let b;
  try { b = await readJson(req, 8192); } catch (error) { return invalidRequest(error); }
  const kind = b.kind;
  if (kind !== 'telegram' && kind !== 'smtp' && kind !== 'mariadb') {
    return NextResponse.json({ error: 'Unbekannter Typ' }, { status: 400 });
  }
  if (!consumeLimit('integration:' + s.user.id, 10, 60_000)) return NextResponse.json({ error: 'Zu viele Tests' }, { status: 429 });
  if (kind === 'mariadb' && mariaRequested()) {
    try {
      await loadDB();
      await addLog(s.user.username, 'mariadb.test', 'mariadb', 'Aktiver MariaDB-Datenstore geprüft');
      return NextResponse.json({ ok: true, message: 'Aktiver MariaDB-Datenstore erreichbar.' });
    } catch { return NextResponse.json({ error: 'Aktiver MariaDB-Datenstore ist nicht erreichbar.' }, { status: 502 }); }
  }
  const { settings } = await loadDB();
  const invalid = () => NextResponse.json({ error: 'Ungültige oder nicht freigegebene Verbindungsdaten' }, { status: 400 });
  try {
    if (kind === 'telegram') {
      const token = b.botToken || (settings.telegram.botToken && decryptSecret(settings.telegram.botToken));
      const chatId = b.chatId ?? settings.telegram.chatId;
      if (!isTelegramToken(token) || !isChatId(chatId)) return invalid();
      await sendTelegram(token, chatId, 'Testnachricht von Döner Station Admin');
    } else {
      const saved = settings[kind];
      const host = b.host ?? saved.host;
      const port = b.port ?? saved.port;
      const user = b.user ?? saved.user;
      if (!validPort(port) || !targetConfigured(kind, host, port) || typeof user !== 'string' || !user || user.length > 120 ||
          (b.pass !== undefined && (typeof b.pass !== 'string' || b.pass.length > 1024))) return invalid();
      const sameCredentials = host.toLowerCase() === saved.host.toLowerCase() && port === saved.port && user === saved.user;
      if (!b.pass && !sameCredentials) return invalid();
      if (kind === 'smtp') {
        const to = b.to;
        const from = b.from ?? settings.smtp.from;
        const secure = b.secure ?? settings.smtp.secure;
        if (!isMailbox(to) || (from !== '' && !isMailbox(from)) || typeof secure !== 'boolean') return invalid();
        const password = b.pass || (saved.pass && decryptSecret(saved.pass));
        if (typeof password !== 'string' || !password) return invalid();
        const mail = smtpTestMail(mailOrigin());
        await sendSmtp({ ...settings.smtp, host, port, user, from, secure }, password, settings.allowPrivateHosts, to,
          mail.subject, mail.text, mail.html);
      } else {
        const database = b.database ?? settings.mariadb.database;
        if (typeof database !== 'string' || !database || database.length > 80 || (!b.pass && database !== settings.mariadb.database) ||
            b.ssl === 'none' || (b.ssl !== undefined && b.ssl !== 'required' && b.ssl !== 'verify-ca') ||
            (b.ssl === undefined && settings.mariadb.ssl === 'none')) return invalid();
        const password = b.pass || (saved.pass && decryptSecret(saved.pass));
        if (typeof password !== 'string') return invalid();
        const mysql = (await import('mysql2/promise')).default;
        const address = await resolveTarget('mariadb', host, port, settings.allowPrivateHosts);
        const socket = connect({ host: address, port });
        const deadline = setTimeout(() => socket.destroy(new Error('Datenbank-Zeitlimit')), 8000);
        try {
          const conn = await mysql.createConnection({
            host, port, database, user, password, stream: socket, connectTimeout: 8000,
            ssl: { rejectUnauthorized: true, verifyIdentity: true, minVersion: 'TLSv1.2' },
          });
          await conn.query({ sql: 'SELECT 1', timeout: 5000 });
        } finally {
          clearTimeout(deadline);
          socket.destroy();
        }
      }
    }
    await addLog(s.user.username, kind + '.test', kind, 'Verbindung erfolgreich');
    return NextResponse.json({ ok: true, message: 'Test erfolgreich' });
  } catch {
    await addLog(s.user.username, kind + '.test', kind, 'Verbindung fehlgeschlagen', false);
    return NextResponse.json({ error: 'Verbindung fehlgeschlagen. Konfiguration und Zugangsdaten prüfen.' }, { status: 502 });
  }
}

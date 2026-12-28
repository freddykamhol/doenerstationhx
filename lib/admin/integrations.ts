import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { setTimeout } from 'node:timers/promises';
import type { Settings } from './store';

const nonPublicV4 = new BlockList();
for (const [ip, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
] as const) nonPublicV4.addSubnet(ip, prefix);

const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
const nonPublicV6 = new BlockList();
for (const [ip, prefix] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]] as const) {
  nonPublicV6.addSubnet(ip, prefix, 'ipv6');
}

export function validHost(host: unknown): host is string {
  return typeof host === 'string' && host.length <= 253 && !isIP(host) &&
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(host);
}

export function validPort(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 65535;
}

export function isMailbox(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 254 &&
    /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z0-9-]+$/i.test(value);
}

export function isTelegramToken(value: unknown): value is string {
  return typeof value === 'string' && /^\d{1,20}:[A-Za-z0-9_-]{20,128}$/.test(value);
}

export function isChatId(value: unknown): value is string {
  return typeof value === 'string' && /^(-?\d{1,20}|@[a-zA-Z0-9_]{5,32})$/.test(value);
}

function entries(value: string | undefined) {
  return (value || '').split(',').map((entry) => entry.trim().toLowerCase());
}

export function targetConfigured(kind: 'smtp' | 'mariadb', host: unknown, port: unknown): host is string {
  return validHost(host) && validPort(port) && entries(kind === 'smtp' ? process.env.ADMIN_SMTP_TARGETS : process.env.ADMIN_MARIADB_TARGETS)
    .includes(host.toLowerCase() + ':' + port);
}

export async function resolveTarget(kind: 'smtp' | 'mariadb', host: string, port: number, allowPrivate: boolean): Promise<string> {
  if (!targetConfigured(kind, host, port)) throw new Error('Verbindungsziel nicht freigegeben');
  const controller = new AbortController();
  const records = await Promise.race([
    lookup(host, { all: true }),
    setTimeout(5000, undefined, { signal: controller.signal }).then(() => { throw new Error('DNS-Zeitlimit'); }),
  ]).finally(() => controller.abort());
  const privateIps = allowPrivate ? entries(process.env.ADMIN_PRIVATE_INTEGRATION_IPS) : [];
  if (!records.length || records.some(({ address, family }) => {
    const publicAddress = family === 4 ? !nonPublicV4.check(address) :
      family === 6 && globalV6.check(address, 'ipv6') && !nonPublicV6.check(address, 'ipv6');
    return !publicAddress && !privateIps.includes(address.toLowerCase());
  })) throw new Error('Verbindungsziel nicht freigegeben');
  return records[0].address;
}

export async function sendTelegram(token: string, chatId: string, text: string, replyMarkup?: { inline_keyboard: { text: string; url: string }[][] }) {
  if (!isTelegramToken(token) || !isChatId(chatId)) throw new Error('Ungültige Telegram-Konfiguration');
  const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'error',
    body: JSON.stringify({ chat_id: chatId, text, ...(replyMarkup ? { reply_markup: replyMarkup } : {}) }), signal: AbortSignal.timeout(8000),
  });
  await response.body?.cancel();
  if (!response.ok) throw new Error('Telegram-Anfrage fehlgeschlagen');
}

export async function sendSmtp(settings: Settings['smtp'], password: string, allowPrivate: boolean, to: string, subject: string, text: string, html?: string, messageId?: string) {
  const { host, port, secure, user, from } = settings;
  if (!isMailbox(to) || !isMailbox(from || user)) throw new Error('Ungültige E-Mail-Adresse');
  const address = await resolveTarget('smtp', host, port, allowPrivate);
  const nodemailer = (await import('nodemailer')).default;
  const transport = nodemailer.createTransport({
    host: address, port, secure, requireTLS: !secure, servername: host,
    tls: { servername: host, rejectUnauthorized: true, minVersion: 'TLSv1.2' },
    auth: { user, pass: password }, connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 8000,
    disableFileAccess: true, disableUrlAccess: true,
  });
  try {
    await transport.sendMail({ from: from || user, to, subject, text, html, messageId });
  } finally {
    transport.close();
  }
}

import { decryptSecret, randomToken } from './crypto';
import { isMailbox, sendSmtp, targetConfigured } from './integrations';
import { mariaRequested } from './mariadb-store';
import { appendLog } from './log';
import { configuredAdminOrigin } from './request';
import type { MailTemplate } from './mail-templates';
import { loadDB, mutate, type DB } from './store';

const delays = [30_000, 120_000, 600_000, 1_800_000];
const confirmationDelays = [5_000, 20_000, 60_000, 180_000];
const retention = 30 * 86_400_000;
type MailLane = 'confirmation' | 'orders';
const worker = globalThis as typeof globalThis & {
  doenerMailWorker?: ReturnType<typeof setInterval>;
  doenerMailActiveLanes?: Set<MailLane>;
};
const activeLanes = worker.doenerMailActiveLanes ??= new Set<MailLane>();

export function mailOrigin() {
  const origin = configuredAdminOrigin();
  if (!origin) return null;
  const url = new URL(origin);
  return url.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(url.hostname) ? origin : null;
}

export function canVerifyEmail(db: DB) {
  const { smtp } = db.settings;
  return !!mailOrigin() && smtp.enabled && isMailbox(smtp.from || smtp.user) && targetConfigured('smtp', smtp.host, smtp.port);
}

export function enqueueMail(db: DB, id: string, kind: string, to: string | undefined, template: MailTemplate, orderCode?: string) {
  if (!db.settings.smtp.enabled || !isMailbox(to)) return;
  const now = Date.now();
  db.mailQueue = (db.mailQueue ?? []).filter((job) => job.state === 'pending' || job.createdAt > now - retention);
  if (db.mailQueue.some((job) => job.id === id)) return;
  db.mailQueue.push({ id, kind, orderCode, payload: { to, ...template }, state: 'pending', attempts: 0, createdAt: now, dueAt: now });
}

let lastPrune = 0;

async function prune(snapshot: DB, now: number) {
  if (now - lastPrune <= 60_000) return;
  lastPrune = now;
  const keepEmail = (entry: NonNullable<DB['emailTokens']>[number]) => !!entry.tokenHash && Date.parse(entry.expiresAt) > now;
  const keepJob = (entry: NonNullable<DB['mailQueue']>[number]) => now - entry.createdAt < retention;
  if (snapshot.emailTokens?.some((entry) => !keepEmail(entry)) || snapshot.mailQueue?.some((entry) => !keepJob(entry))) {
    await mutate((db) => {
      db.emailTokens = (db.emailTokens ?? []).filter(keepEmail);
      db.mailQueue = (db.mailQueue ?? []).filter(keepJob);
    });
  }
}

async function deliver(snapshot: DB, now: number, lane: MailLane) {
  const available = (entry: NonNullable<DB['mailQueue']>[number]) => entry.state === 'pending' &&
    (entry.kind === 'email.verify') === (lane === 'confirmation') &&
    entry.dueAt <= now && now - entry.createdAt < retention && !!entry.payload && (!entry.lease || entry.lease.until <= now);
  if (!snapshot.settings.smtp.enabled || !snapshot.mailQueue?.some(available)) return;
  const lease = mariaRequested() ? randomToken(16) : undefined;
  const current = lease ? null : await loadDB();
  const claim = lease ? await mutate((db) => {
    if (!db.settings.smtp.enabled) return null;
    const job = db.mailQueue?.find(available);
    if (!job) return null;
    job.lease = { token: lease, until: now + 120_000 };
    return { job, settings: db.settings };
  }) : current?.settings.smtp.enabled ? { job: current.mailQueue?.find(available), settings: current.settings } : null;
  const payload = claim?.job?.payload;
  if (!claim?.job || !payload) return;
  const { job } = claim;
  const { smtp, allowPrivateHosts } = claim.settings;
  let sent = false;
  try {
    if (job.kind !== 'email.verify' || now - job.createdAt < 30 * 60_000) {
      const domain = (smtp.from || smtp.user).split('@').at(-1);
      await sendSmtp(smtp, smtp.pass ? decryptSecret(smtp.pass) : '', allowPrivateHosts, payload.to,
        payload.subject, payload.text, payload.html, '<ds-' + job.id + '@' + domain + '>');
      sent = true;
    }
  } catch {
    // SMTP errors may include addresses or credentials.
  }
  await mutate((db) => {
    const entry = db.mailQueue?.find((item) => item.id === job.id && item.state === 'pending');
    if (!entry || (lease && entry.lease?.token !== lease)) return;
    delete entry.lease;
    entry.attempts++;
    if (sent) {
      entry.state = 'sent';
      entry.sentAt = Date.now();
      delete entry.payload;
    } else {
      const retryDelays = entry.kind === 'email.verify' ? confirmationDelays : delays;
      const delay = retryDelays[entry.attempts - 1];
      if (delay === undefined || (entry.kind === 'email.verify' && Date.now() + delay >= entry.createdAt + 30 * 60_000)) {
        entry.state = 'failed';
        if (entry.kind === 'email.verify') delete entry.payload;
        appendLog(db, 'system', 'mail.failed', entry.orderCode ? 'order:' + entry.orderCode : 'mail', entry.kind, false);
      } else {
        entry.dueAt = Date.now() + delay;
      }
    }
  });
}

async function deliverInLane(snapshot: DB, now: number, lane: MailLane) {
  if (activeLanes.has(lane)) return;
  activeLanes.add(lane);
  try { await deliver(snapshot, now, lane); }
  finally { activeLanes.delete(lane); }
}

export async function sendQueuedConfirmation() {
  try {
    if (!activeLanes.has('confirmation')) await deliverInLane(await loadDB(), Date.now(), 'confirmation');
  } catch {
    console.error('E-Mail-Bestätigung konnte nicht verarbeitet werden.');
  }
}

export function startMailWorker() {
  if (worker.doenerMailWorker) return;
  let reading = false;
  worker.doenerMailWorker = setInterval(async () => {
    if (reading || activeLanes.size === 2) return;
    reading = true;
    try {
      const snapshot = await loadDB();
      const now = Date.now();
      await prune(snapshot, now);
      for (const lane of ['confirmation', 'orders'] as const) {
        void deliverInLane(snapshot, now, lane)
          .catch(() => console.error('E-Mail-Warteschlange konnte nicht verarbeitet werden.'));
      }
    }
    catch { console.error('E-Mail-Warteschlange konnte nicht verarbeitet werden.'); }
    finally { reading = false; }
  }, 1000);
  worker.doenerMailWorker.unref();
}

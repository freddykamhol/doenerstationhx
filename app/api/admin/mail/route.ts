import { canManageCatalog, checkCsrf, getSessionUser, sessionInDB } from '@/lib/admin/auth';
import { appendLog } from '@/lib/admin/log';
import { invalidRequest, readJson } from '@/lib/admin/request';
import { loadDB, mutate } from '@/lib/admin/store';

export async function GET() {
  const session = await getSessionUser();
  if (!session) return Response.json({ error: 'Nicht angemeldet' }, { status: 401 });
  if (!canManageCatalog(session.user)) return Response.json({ error: 'Keine Berechtigung' }, { status: 403 });
  const { mailQueue, settings } = await loadDB();
  const jobs = (mailQueue ?? []).filter((job) => job.kind !== 'email.verify').slice().reverse().slice(0, 100)
    .map(({ id, kind, orderCode, state, attempts, createdAt, sentAt }) => ({ id, kind, orderCode, state, attempts, createdAt, sentAt }));
  return Response.json({ jobs, enabled: settings.smtp.enabled });
}

export async function POST(req: Request) {
  const session = await getSessionUser();
  if (!session) return Response.json({ error: 'Nicht angemeldet' }, { status: 401 });
  if (!canManageCatalog(session.user) || !checkCsrf(req, session.csrf)) return Response.json({ error: 'Keine Berechtigung' }, { status: 403 });
  let body;
  try { body = await readJson(req, 2048); } catch (error) { return invalidRequest(error); }
  if (typeof body.id !== 'string' || !/^o_[a-f0-9]{16}-\d{1,12}-[a-z]+$/.test(body.id)) return invalidRequest(null);
  return mutate((db) => {
    const current = sessionInDB(db, session.tokenHash);
    if (!current || !canManageCatalog(current.user)) return Response.json({ error: 'Keine Berechtigung' }, { status: 403 });
    const job = db.mailQueue?.find((entry) => entry.id === body.id);
    if (!db.settings.smtp.enabled || job?.state !== 'failed' || !job.payload || Date.now() - job.createdAt > 30 * 86_400_000) {
      return Response.json({ error: 'Diese Nachricht kann nicht erneut eingeplant werden.' }, { status: 409 });
    }
    job.state = 'pending';
    job.attempts = 0;
    job.dueAt = Date.now();
    appendLog(db, current.user.username, 'mail.retry', 'order:' + job.orderCode, job.kind);
    return Response.json({ ok: true }, { status: 202 });
  });
}

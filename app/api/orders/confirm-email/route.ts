import { getSessionUser, isDemo } from '@/lib/admin/auth';
import { after, NextResponse } from 'next/server';
import { readJson, invalidRequest } from '@/lib/admin/request';
import { mutate } from '@/lib/admin/store';
import { consumeLimit } from '@/lib/admin/rate-limit';
import { emailConfirmMail } from '@/lib/admin/mail-templates';
import { isMailbox } from '@/lib/admin/integrations';
import { randomToken, sha256 } from '@/lib/admin/crypto';
import { canVerifyEmail, enqueueMail, mailOrigin, sendQueuedConfirmation } from '@/lib/admin/mail-queue';
import { emailCookie, emailProofMaxAge, emailTokenFormat, verifiedEmail } from '@/lib/admin/email-verification';

export async function POST(req: Request) {
  let body;
  try { body = await readJson(req, 4096); } catch (error) { return invalidRequest(error); }
  if (body.token !== undefined) {
    if (typeof body.token !== 'string' || !emailTokenFormat.test(body.token)) return invalidRequest(null);
    if (!consumeLimit('email-confirm:verify', 60, 60_000)) return NextResponse.json({ error: 'Bitte versuche es später erneut.' }, { status: 429 });
    const target = sha256(body.token);
    const proof = randomToken();
    const found = await mutate((db) => {
      db.emailTokens = (db.emailTokens ?? []).filter((entry) => Date.parse(entry.expiresAt) > Date.now() && entry.tokenHash);
      const entry = db.emailTokens.find((item) => !item.verified && item.tokenHash === target);
      if (!entry?.checkoutKeyHash) return false;
      entry.tokenHash = sha256(proof);
      entry.verified = true;
      entry.expiresAt = new Date(Date.now() + 2 * 3600_000).toISOString();
      return true;
    });
    if (!found) return NextResponse.json({ error: 'Dieser Link ist abgelaufen oder wurde bereits verwendet.' }, { status: 404 });
    const response = NextResponse.json({ ok: true });
    response.cookies.set(emailCookie, proof, { path: '/', httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', maxAge: emailProofMaxAge });
    return response;
  }

  const session = await getSessionUser();
  if (session && isDemo(session.user)) return NextResponse.json({ error: 'Demo-Konto' }, { status: 403 });
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const checkoutKey = typeof body.checkoutKey === 'string' && /^[a-f0-9]{32}$/.test(body.checkoutKey) ? body.checkoutKey : null;
  if (!checkoutKey) return invalidRequest(null);
  if (!isMailbox(email)) return NextResponse.json({ error: 'Bitte gib eine gültige E-Mail-Adresse an.' }, { status: 400 });
  if (!consumeLimit('email-confirm:send', 30, 60_000) || !consumeLimit('email-confirm:address:' + sha256(email), 3, 600_000)) {
    return NextResponse.json({ error: 'Bitte warte kurz und versuche es erneut.' }, { status: 429 });
  }
  const origin = mailOrigin();
  const token = randomToken();
  const queued = await mutate((db) => {
    if (!origin || !canVerifyEmail(db)) return false;
    const tokenHash = sha256(token);
    const now = Date.now();
    db.emailTokens = (db.emailTokens ?? []).filter((entry) => Date.parse(entry.expiresAt) > now && entry.tokenHash);
    db.emailTokens.push({ email, tokenHash, checkoutKeyHash: sha256(checkoutKey), expiresAt: new Date(now + 30 * 60_000).toISOString() });
    enqueueMail(db, tokenHash, 'email.verify', email, emailConfirmMail(token, origin));
    return true;
  });
  if (!queued) return NextResponse.json({ error: 'Die E-Mail-Bestätigung ist zurzeit nicht verfügbar.' }, { status: 503 });
  after(sendQueuedConfirmation);
  return NextResponse.json({ queued: true }, { status: 202 });
}

export async function GET() {
  return NextResponse.json({ email: await verifiedEmail() }, { headers: { 'Cache-Control': 'private, no-store' } });
}

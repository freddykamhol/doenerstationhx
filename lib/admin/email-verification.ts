import { cookies } from 'next/headers';
import { sha256 } from './crypto';
import { loadDB, type DB } from './store';

export const emailCookie = process.env.NODE_ENV === 'production' ? '__Host-ds_email_verified' : 'ds_email_verified';
export const emailTokenFormat = /^[a-f0-9]{64}$/;
export const emailProofMaxAge = 30 * 24 * 3600;

export async function emailProofHash() {
  const proof = (await cookies()).get(emailCookie)?.value;
  return proof && emailTokenFormat.test(proof) ? sha256(proof) : null;
}

export function emailProofInDB(db: DB, hash: string | null, checkoutKeyHash?: string) {
  if (!hash) return null;
  const entry = db.emailTokens?.find((item) => item.verified && item.tokenHash === hash && Date.parse(item.expiresAt) > Date.now());
  if (!entry?.checkoutKeyHash) return null;
  if (!entry.lastOrderId) {
    return checkoutKeyHash === undefined || entry.checkoutKeyHash === checkoutKeyHash ? entry : null;
  }
  const lastOrder = db.orders.find((order) => order.id === entry.lastOrderId);
  return lastOrder && !lastOrder.test && lastOrder.customer.email === entry.email &&
    lastOrder.status === 'abgeschlossen' && lastOrder.paymentStatus === 'bezahlt' ? entry : null;
}

export async function verifiedEmail() {
  const hash = await emailProofHash();
  return hash ? emailProofInDB(await loadDB(), hash)?.email ?? null : null;
}

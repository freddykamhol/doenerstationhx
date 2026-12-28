import { cookies } from 'next/headers';
import { sha256 } from './crypto';
import { loadDB } from './store';

export const emailCookie = process.env.NODE_ENV === 'production' ? '__Host-ds_email_verified' : 'ds_email_verified';
export const emailTokenFormat = /^[a-f0-9]{64}$/;

export async function verifiedEmail() {
  const proof = (await cookies()).get(emailCookie)?.value;
  if (!proof || !emailTokenFormat.test(proof)) return null;
  const hash = sha256(proof);
  return (await loadDB()).emailTokens?.find((entry) => entry.verified && entry.tokenHash === hash && Date.parse(entry.expiresAt) > Date.now())?.email ?? null;
}

import Stripe from 'stripe';
import { decryptSecret } from './crypto';
import type { OrderRec, Settings } from './store';

export function checkoutOrigin() {
  const value = process.env.ADMIN_ORIGIN;
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.origin !== value) return null;
    if (process.env.STRIPE_MODE === 'live') return url.protocol === 'https:' ? url.origin : null;
    return url.origin;
  } catch { return null; }
}

export function webhookSecret() {
  const value = process.env.STRIPE_WEBHOOK_SECRET;
  return value && /^whsec_[A-Za-z0-9]{16,}$/.test(value) ? value : null;
}

export function stripeCheckout(settings: Pick<Settings, 'stripe'>) {
  const origin = checkoutOrigin();
  if (!origin || !webhookSecret() || !settings.stripe?.enabled || !settings.stripe.secretKey || !settings.stripe.publishableKey) return null;
  try {
    const key = decryptSecret(settings.stripe.secretKey);
    if (!new RegExp('^sk_' + process.env.STRIPE_MODE + '_[A-Za-z0-9]{16,}$').test(key)) return null;
    if (!new RegExp('^pk_' + process.env.STRIPE_MODE + '_[A-Za-z0-9]{16,}$').test(settings.stripe.publishableKey)) return null;
    return { origin, live: process.env.STRIPE_MODE === 'live', client: new Stripe(key, { timeout: 8000, maxNetworkRetries: 1 }), publishableKey: settings.stripe.publishableKey };
  } catch { return null; }
}

export async function paymentIntent(checkout: NonNullable<ReturnType<typeof stripeCheckout>>, order: OrderRec) {
  if (order.paymentIntentId) {
    const existing = await checkout.client.paymentIntents.retrieve(order.paymentIntentId);
    if (existing.status !== 'canceled' && existing.amount === order.total && existing.currency === 'eur' && existing.client_secret) {
      return { clientSecret: existing.client_secret, paymentIntentId: existing.id };
    }
  }
  const intent = await checkout.client.paymentIntents.create({
    amount: order.total, currency: 'eur', allowed_payment_method_types: ['card'], capture_method: 'automatic',
    metadata: { order_id: order.id, checkout: 'doenerstation' },
  }, { idempotencyKey: 'ds-pi-' + order.id });
  if (!intent.client_secret) throw new Error('Stripe hat kein Client Secret geliefert.');
  return { clientSecret: intent.client_secret, paymentIntentId: intent.id };
}

export function verifyStripeEvent(raw: Buffer, signature: string, secret: string) {
  return Stripe.webhooks.constructEvent(raw, signature, secret);
}

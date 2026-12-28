import { NextResponse, type NextRequest } from 'next/server';
import { COOKIE, canAccessSettings, canManageCatalog, sessionInDB } from './lib/admin/auth';
import { sha256 } from './lib/admin/crypto';
import { loadDB } from './lib/admin/store';

export async function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;
  const adminPage = path === '/admin' || path.startsWith('/admin/');
  const privateApi = path.startsWith('/api/admin/') || path.startsWith('/api/auth/') ||
    path === '/api/orders' || path.startsWith('/api/orders/');
  const isProd = process.env.NODE_ENV === 'production';
  let res = NextResponse.next();
  if (adminPage && path !== '/admin') {
    const token = req.cookies.get(COOKIE)?.value;
    const session = token && /^[a-f0-9]{64}$/.test(token) ? sessionInDB(await loadDB(), sha256(token)) : null;
    const section = path.split('/')[2];
    if (!session) res = NextResponse.redirect(new URL('/admin', req.url));
    else if ((section === 'settings' && !canAccessSettings(session.user)) ||
      (['users', 'products', 'zones', 'log', 'mail'].includes(section) && !canManageCatalog(session.user))) {
      res = NextResponse.redirect(new URL('/admin/dashboard', req.url));
    }
  }
  if (adminPage || privateApi) {
    res.headers.set('Cache-Control', 'private, no-store');
    res.headers.set('Referrer-Policy', 'no-referrer');
  } else if (['/bestellstatus', '/email-bestaetigen'].includes(path)) {
    res.headers.set('Referrer-Policy', 'no-referrer');
  } else {
    res.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  }
  res.headers.set('X-Content-Type-Options', 'nosniff');
  res.headers.set('X-Frame-Options', 'DENY');
  res.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  if (isProd) res.headers.set('Strict-Transport-Security', 'max-age=31536000');
  const scriptSrc = isProd ? "'self' 'unsafe-inline'" : "'self' 'unsafe-inline' 'unsafe-eval'";
  res.headers.set('Content-Security-Policy',
    `default-src 'self'; script-src ${scriptSrc} https://js.stripe.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://*.stripe.com; media-src 'self'; font-src 'self'; connect-src 'self' https://api.stripe.com https://checkout.stripe.com https://m.stripe.com; frame-src https://www.google.com https://maps.google.com https://js.stripe.com https://hooks.stripe.com https://checkout.stripe.com; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`);
  return res;
}

export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'] };

import type { ReactNode } from 'react';
import Link from 'next/link';
import SiteFooter from './SiteFooter';
import { CookieConsentProvider } from './CookieConsent';
import styles from './PublicOrderPage.module.css';
import { PHONE, TEL } from '@/lib/data';

export const businessEmail = 'burakdoenerundco@gmail.com';

export function BusinessContact() {
  return <address>
    <strong>Döner Station by Burak Döner &amp; Co.</strong><br />
    Burak Cakir, Einzelunternehmen<br />
    Brenkhäuser Straße 14<br />
    37671 Höxter<br />
    <a href={'tel:' + TEL}>{PHONE}</a><br />
    <a href={'mailto:' + businessEmail}>{businessEmail}</a>
  </address>;
}

export default function LegalPage({ title, path, children }: {
  title: string;
  path: '/impressum' | '/datenschutz' | '/cookies';
  children: ReactNode;
}) {
  return <CookieConsentProvider>
    <main className={styles.main}>
      <Link href="/" className={styles.home}>← Zur Startseite</Link>
      <article className={styles.panel}>
        <h1>{title}</h1>
        {children}
      </article>
    </main>
    <SiteFooter currentPage={path} />
  </CookieConsentProvider>;
}

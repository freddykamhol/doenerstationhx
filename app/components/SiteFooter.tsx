'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { PHONE, TEL } from '@/lib/data';
import { CookieBanner, CookieSettingsButton } from './CookieConsent';
import { formatWeekHours, publicHoursSchedule, type PublicHoursConfig, type WeekHours } from '@/lib/admin/hours';
import styles from './SiteFooter.module.css';

type LegalPage = '/impressum' | '/datenschutz' | '/cookies';
interface FooterProps {
  currentPage?: LegalPage;
  config?: PublicHoursConfig | null;
}

function hoursGroups(hours: WeekHours | undefined) {
  return hours ? formatWeekHours(hours).split(' · ') : ['Öffnungszeiten werden geladen …'];
}

export default function SiteFooter({ currentPage, config }: FooterProps) {
  const footerId = currentPage ? 'footer-' + currentPage.slice(1) : 'sec-recht';
  const [fetchedConfig, setFetchedConfig] = useState<PublicHoursConfig | null>(null);
  useEffect(() => {
    if (config !== undefined) return;
    const controller = new AbortController();
    fetch('/api/public/config', { signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((value) => { if (!controller.signal.aborted) setFetchedConfig(value); })
      .catch(() => {});
    return () => controller.abort();
  }, [config]);

  const shop = config === undefined ? fetchedConfig : config;
  const { notices, overrides } = publicHoursSchedule(shop);

  return <>
    <footer id={footerId} className={styles.footer}>
      <div className={styles.container}>
        <div className={styles.columns}>
          <div className={styles.location}>
            <Link href="/" className={styles.brand} aria-label="Döner Station – Startseite">
              <Image src="/img/logo.webp" alt="" width={106} height={50} />
            </Link>
            <address className={styles.address}>
              Am Kaufland<br />
              Brenkhäuser Straße 14<br />
              37671 Höxter
            </address>
          </div>

          <nav aria-labelledby={footerId + '-service'}>
            <h2 id={footerId + '-service'}>Service</h2>
            <ul className={styles.links}>
              <li><Link href="/#kategorien">Speisekarte</Link></li>
              <li><Link href="/#order">Bestellung starten</Link></li>
              <li><Link href="/#liefergebiete">Liefergebiete &amp; Gebühren</Link></li>
              <li><Link href="/#anfahrt">Anfahrt</Link></li>
              <li><Link href="/#allergene">Allergene &amp; Zusatzstoffe</Link></li>
            </ul>
          </nav>

          <section aria-labelledby={footerId + '-hours'}>
            <h2 id={footerId + '-hours'}>Öffnungszeiten</h2>
            <dl className={styles.hours}>
              <div><dt>Abholung</dt><dd>{(overrides.pickup ? [overrides.pickup] : hoursGroups(shop?.hours?.pickup)).map((g) => <span key={g} className={styles.hoursLine}>{g}</span>)}</dd></div>
              <div><dt>Lieferung</dt><dd>{(overrides.delivery ? [overrides.delivery] : hoursGroups(shop?.hours?.delivery)).map((g) => <span key={g} className={styles.hoursLine}>{g}</span>)}</dd></div>
            </dl>
            {notices.length > 0 && <Link className={styles.hoursNotice} href="/#oeffnungszeiten">
              <strong>{notices[0].title}</strong>
              <span>{notices[0].detail}</span>
            </Link>}
          </section>

          <section aria-labelledby={footerId + '-contact'}>
            <h2 id={footerId + '-contact'}>Kontakt</h2>
            <ul className={styles.links}>
              <li><a href={'tel:' + TEL} aria-label={'Anrufen unter ' + PHONE}>{PHONE}</a></li>
              <li>
                <a href="https://maps.app.goo.gl/JEXHz6p4YKTxLTEJ7" target="_blank" rel="noopener noreferrer">
                  Route planen <span className={styles.externalArrow} aria-hidden="true">↗</span>
                </a>
              </li>
              <li>
                <a
                  href="https://www.instagram.com/doenerstation.hoexter/"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Döner Station auf Instagram"
                  className={styles.social}
                >
                  <span className={styles.instagram} aria-hidden="true" />
                </a>
              </li>
            </ul>
          </section>
        </div>

        <div className={styles.bottom}>
          <div className={styles.ownership}>
            <p>© 2026 Döner Station</p>
            <small>Alle Preise in Euro inkl. MwSt.</small>
          </div>
          <nav aria-label="Rechtliches" className={styles.legal}>
            <Link href="/impressum" aria-current={currentPage === '/impressum' ? 'page' : undefined}>Impressum</Link>
            <Link href="/datenschutz" aria-current={currentPage === '/datenschutz' ? 'page' : undefined}>Datenschutz</Link>
            <Link href="/cookies" aria-current={currentPage === '/cookies' ? 'page' : undefined}>Cookies</Link>
            <CookieSettingsButton className={styles.cookieSettings} />
          </nav>
          <p className={styles.credit}>Powered by <strong>KA Technologies</strong></p>
        </div>
      </div>
    </footer>
    <CookieBanner />
  </>;
}

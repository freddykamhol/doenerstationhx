'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { PHONE, TEL } from '@/lib/data';
import styles from './SiteFooter.module.css';

type LegalPage = '/impressum' | '/datenschutz' | '/cookies';
type WeekHours = Record<number, { open: string; close: string } | null>;

function hoursGroups(hours: WeekHours | undefined): string[] {
  if (!hours) return ['Öffnungszeiten werden geladen …'];
  const order = [1, 2, 3, 4, 5, 6, 0];
  const names = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
  const key = (v: { open: string; close: string } | null | undefined) => (v ? v.open + '–' + v.close : 'geschlossen');
  const groups: { days: number[]; label: string }[] = [];
  for (const d of order) {
    const k = key(hours[d]);
    const last = groups[groups.length - 1];
    if (last && last.label === k) last.days.push(d);
    else groups.push({ days: [d], label: k });
  }
  const dayLabel = (days: number[]) => (days.length === 1 ? names[days[0]] : names[days[0]] + '–' + names[days[days.length - 1]]);
  return groups.map((g) => (g.label === 'geschlossen' ? dayLabel(g.days) + ' geschlossen' : dayLabel(g.days) + ' ' + g.label + ' Uhr'));
}

export default function SiteFooter({ currentPage }: { currentPage?: LegalPage }) {
  const footerId = currentPage ? 'footer-' + currentPage.slice(1) : 'sec-recht';
  const [hours, setHours] = useState<{ pickup?: WeekHours; delivery?: WeekHours } | null>(null);
  useEffect(() => {
    fetch('/api/public/config').then((r) => r.json()).then((c) => setHours(c.hours ?? null)).catch(() => {});
  }, []);

  return (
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
              <div><dt>Abholung</dt><dd>{hoursGroups(hours?.pickup).map((g) => <span key={g} className={styles.hoursLine}>{g}</span>)}</dd></div>
              <div><dt>Lieferung</dt><dd>{hoursGroups(hours?.delivery).map((g) => <span key={g} className={styles.hoursLine}>{g}</span>)}</dd></div>
            </dl>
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
          </nav>
          <p className={styles.credit}>Powered by <strong>KA Technologies</strong></p>
        </div>
      </div>
    </footer>
  );
}

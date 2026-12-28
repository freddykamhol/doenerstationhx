import type { Metadata } from 'next';
import Link from 'next/link';
import LegalPage from '../components/LegalPage';
import { CookieSettingsButton } from '../components/CookieConsent';

export const metadata: Metadata = { title: 'Cookie-Richtlinie | Döner Station Höxter' };

export default function Page() {
  return <LegalPage title="Cookie-Richtlinie" path="/cookies">
    <section>
      <h2>Notwendige Cookies</h2>
      <p>Bei E-Mail-Bestätigung speichert <code>__Host-ds_email_verified</code> einen zufälligen Nachweis für bis zu 30 Tage. Der Server ordnet ihn der E-Mail-Adresse zu und prüft, ob er für die aktuelle Bestellung gültig ist. In der Betriebsverwaltung hält <code>__Host-ds_admin</code> die Anmeldung höchstens zwölf Stunden aufrecht. Bei der Abmeldung wird die Sitzung beendet.</p>
    </section>
    <section>
      <h2>Speicherung im Browser</h2>
      <p>Der Shop hält Warenkorb, Bestellart und ausgewählte Zeiten im Sitzungsspeicher. Dort liegen auch vorübergehende Informationen für die Wiederaufnahme einer Bestellung und den zugehörigen Zahlungsstatus. Nach Anforderung eines E-Mail-Bestätigungslinks kann ein Checkout-Entwurf im selben Browser-Tab fortgesetzt werden. Der Shop verwirft den Entwurf beim nächsten Aufruf nach 30 Minuten und entfernt ihn nach erfolgreicher Bestellung.</p>
      <p>Wir speichern Ihre Auswahl für Google Maps bis zu 180 Tage im lokalen Speicher Ihres Browsers. Sie können Cookies und Website-Daten in den Einstellungen Ihres Browsers löschen. Dadurch können Warenkorb, Bestellverfolgung im Shop und aktive Anmeldungen verloren gehen.</p>
    </section>
    <section>
      <h2>Optionale Karte von Google Maps</h2>
      <p>Die Karte wird erst geladen, wenn Sie „Alle erlauben“ auswählen. Dabei verbindet sich Ihr Browser mit Google. Google kann dabei Cookies und andere Speichertechniken einsetzen. „Nur nötige“ und „Ablehnen“ schalten die Karte aus. Technisch notwendige Funktionen wie der Warenkorb bleiben verfügbar.</p>
      <CookieSettingsButton className="btn btn-line">Entscheidung bearbeiten</CookieSettingsButton>
    </section>
    <section>
      <h2>Rechtsgrundlage</h2>
      <p>Notwendige Zugriffe auf Ihr Endgerät dienen den von Ihnen aufgerufenen Funktionen (§ 25 Abs. 2 Nr. 2 TDDDG). Mehr zur Verarbeitung personenbezogener Daten steht in der <Link href="/datenschutz">Datenschutzerklärung</Link>.</p>
    </section>
  </LegalPage>;
}

import type { Metadata } from 'next';
import Link from 'next/link';
import LegalPage, { BusinessContact, businessEmail } from '../components/LegalPage';
import { CookieSettingsButton } from '../components/CookieConsent';

export const metadata: Metadata = { title: 'Datenschutzerklärung | Döner Station Höxter' };

export default function Page() {
  return <LegalPage title="Datenschutzerklärung" path="/datenschutz">
    <section>
      <h2>1. Verantwortlicher</h2>
      <BusinessContact />
    </section>
    <section>
      <h2>2. Website, Hosting und IT-Sicherheit</h2>
      <p>Beim Aufruf verarbeitet die Serverinfrastruktur technische Verbindungsdaten, unter anderem IP-Adresse, Zeitpunkt, angeforderte URL, Antwortstatus und Browserinformationen. Die Daten dienen der Auslieferung, Fehlerdiagnose und Abwehr missbräuchlicher Nutzung. Dafür stützen wir uns auf unser berechtigtes Interesse an einem sicheren Websitebetrieb nach Art. 6 Abs. 1 lit. f DSGVO.</p>
      <p>Empfänger sind die mit der technischen Betreuung und dem Hosting betrauten Dienstleister. Die technische Betreuung übernimmt KA Technologies (Karam Azmy Media). Die Infrastruktur stellt FameSystems bereit. Technische Protokolle werden für den Betriebs- und Sicherheitszweck vorgehalten. Bei einem Sicherheitsvorfall kann eine längere Aufbewahrung bis zu seiner Klärung erforderlich sein.</p>
      <p>In der Betriebsverwaltung werden Kontodaten und eine Anmeldesitzung verarbeitet. Ein auf berechtigte Rollen beschränktes Protokoll erfasst unter anderem Zeitpunkt, beteiligtes Konto, Aktion und Ergebnis zum Schutz des Betriebs und zur Nachvollziehbarkeit sicherheitsrelevanter Änderungen (Art. 6 Abs. 1 lit. f DSGVO).</p>
    </section>
    <section>
      <h2>3. Bestellung und Lieferanfrage</h2>
      <p>Wir verarbeiten Namen, Telefonnummer, ausgewählte Artikel und Extras, Preise, Hinweise, gewünschte Zeit, Bestellnummer und Zahlungsart. Bei einer Lieferung benötigen wir zusätzlich die Lieferadresse. Diese Angaben verwenden wir, um Bestellungen oder Lieferanfragen entgegenzunehmen, Rückfragen zu klären, den Auftrag abzuwickeln und den Status anzuzeigen (Art. 6 Abs. 1 lit. b DSGVO).</p>
      <p>Name und Telefonnummer sind für eine Online-Bestellung erforderlich. Für eine Lieferung ist eine vollständige Adresse erforderlich. Bei aktiviertem E-Mail-Bestellservice benötigen wir zusätzlich Ihre E-Mail-Adresse. Andernfalls ist die Angabe freiwillig. Freitextwünsche sind freiwillig. Bitte geben Sie in Hinweisen nur Informationen an, die für Ihren Auftrag nötig sind. Die Bestellverfolgung verwendet einen persönlichen Link und zeigt Bestellnummer, Status, gegebenenfalls die zugesagte Zeit sowie den Zahlungsstand. Teilen Sie den Link nur mit Personen, denen Sie diese Angaben zugänglich machen möchten. Er läuft 30 Tage nach der Bestellung ab.</p>
      <p>Bestelldaten sind für Mitarbeitende zugänglich, die sie für Bearbeitung, Abholung, Auslieferung oder Abrechnung benötigen. Wir bewahren die Daten auf, solange sie zur Vertragsabwicklung oder Klärung von Ansprüchen erforderlich sind. Soweit Belege handels- oder steuerrechtlichen Aufbewahrungspflichten unterliegen, speichern wir sie für die jeweils geltende Frist nach Art. 6 Abs. 1 lit. c DSGVO.</p>
    </section>
    <section>
      <h2>4. E-Mail-Bestätigung und Benachrichtigungen</h2>
      <p>Wenn Sie Bestellnachrichten per E-Mail anfordern, verarbeiten wir Ihre Adresse und die Bestätigung, dass Sie über das Postfach verfügen. Bestellnachrichten können Artikeldetails, Preise, die Abhol- oder Lieferadresse und einen Link zur Verfolgung enthalten. Wir verwenden die Angaben zur Kommunikation über den Auftrag (Art. 6 Abs. 1 lit. b DSGVO). Das Bestätigungsverfahren dient zusätzlich dem Schutz fremder Adressen vor missbräuchlichen Bestellungen (Art. 6 Abs. 1 lit. f DSGVO).</p>
      <p>Die Nachrichten werden über den vom Betrieb eingesetzten E-Mail-Dienst zugestellt. Für die Zustellung werden Empfängeradresse und Nachricht bis zum Versand oder zur Bearbeitung eines Zustellfehlers vorgehalten. Der Bestätigungslink gilt 30 Minuten. Eine bestätigte E-Mail-Adresse kann zwei Stunden für die begonnene Bestellung verwendet werden. Nach der ersten Bestellung kann der Nachweis im selben Browser bis zu 30 Tage für Folgebestellungen verwendet werden, solange die zuletzt damit aufgegebene Bestellung vollständig abgeschlossen und bezahlt wurde. Bei aktivierten internen Telegram-Meldungen verwenden wir Bestellnummer und Bearbeitungsereignis, um den Betrieb über neue Aufträge oder gestartete Auslieferungen zu informieren (Art. 6 Abs. 1 lit. f DSGVO).</p>
    </section>
    <section>
      <h2>5. Online-Zahlung über Stripe</h2>
      <p>Wenn Sie die angebotene Online-Zahlung auswählen, übermitteln wir an Stripe die interne Bestellreferenz, Artikel, Varianten und Preise sowie den Gesamtbetrag. Stripe erhebt Zahlungsdaten und gegebenenfalls Kontaktinformationen auf seiner Zahlungsseite. Unsere Anwendung erhält Referenzen und Angaben zum Zahlungsstatus, einschließlich möglicher Erstattungen. Rechtsgrundlage für unsere Verarbeitung zur Zahlungsabwicklung ist Art. 6 Abs. 1 lit. b DSGVO.</p>
      <p>Empfänger ist der Zahlungsdienstleister Stripe, für europäische Nutzer unter Beteiligung von Stripe Payments Europe, Limited. Stripe kann Daten außerhalb des Europäischen Wirtschaftsraums verarbeiten, insbesondere in den USA. Informationen zu beteiligten Stripe-Gesellschaften, Übermittlungsgrundlagen und Garantien finden Sie in der <a href="https://stripe.com/de/privacy">Datenschutzerklärung von Stripe</a> und der <a href="https://stripe.com/de/legal/dpa">Stripe-Datenverarbeitungsvereinbarung</a>.</p>
    </section>
    <section>
      <h2>6. Speicherung im Browser und externe Links</h2>
      <p>Der Shop speichert notwendige Informationen im Browser, um den Warenkorb und begonnene Bestell- oder Zahlungsvorgänge fortzuführen. Für die angeforderte E-Mail-Bestätigung und die Anmeldung an der Betriebsverwaltung werden Sitzungscookies verwendet. Einzelheiten stehen in der <Link href="/cookies">Cookie-Richtlinie</Link>. Unbedingt erforderliche Zugriffe auf Ihr Gerät erfolgen auf Grundlage von § 25 Abs. 2 Nr. 2 TDDDG. Die weitere Datenverarbeitung beruht je nach Zweck auf Art. 6 Abs. 1 lit. b oder f DSGVO.</p>
      <p>Externe Links, etwa zu Instagram, Google-Rezensionen und zur Routenplanung, öffnen die Website des jeweiligen Anbieters. Auf dieser Website setzen wir keine eigenen Analyse- oder Marketing-Cookies ein.</p>
    </section>
    <section>
      <h2>7. Eingebettete Karte von Google Maps</h2>
      <p>Unter „Anfahrt“ können Sie den Standort unseres Geschäfts auf einer Karte von Google Maps anzeigen. Anbieter für Nutzer im Europäischen Wirtschaftsraum ist Google Ireland Limited, Gordon House, Barrow Street, Dublin 4, Irland. Wenn Sie Google Maps erlauben, stellt Ihr Browser eine Verbindung zu Google her. Dabei erhält Google unter anderem Ihre IP-Adresse, technische Browserdaten und die Herkunft der Anfrage. Google kann Cookies und ähnliche Technologien einsetzen und Daten auch außerhalb des Europäischen Wirtschaftsraums verarbeiten.</p>
      <p>Für das Laden der Karte stützen wir uns auf Ihre Einwilligung nach Art. 6 Abs. 1 lit. a DSGVO und für Zugriffe auf Ihr Gerät auf § 25 Abs. 1 TDDDG. Sie können Ihre Einwilligung jederzeit mit Wirkung für die Zukunft unter „Cookie-Einstellungen“ widerrufen, indem Sie „Nur nötige“ oder „Ablehnen“ wählen. Die Adresse und der externe Routenlink bleiben verfügbar.</p>
      <p>Weitere Informationen finden Sie in der <a href="https://policies.google.com/privacy?hl=de">Datenschutzerklärung von Google</a> und bei den <a href="https://policies.google.com/privacy/frameworks?hl=de">Informationen von Google zu Datenübermittlungen</a>.</p>
      <CookieSettingsButton className="btn btn-line" />
    </section>
    <section>
      <h2>8. Kontakt und Ihre Rechte</h2>
      <p>Wenn Sie uns per Telefon oder E-Mail kontaktieren, verwenden wir Ihre Angaben zur Bearbeitung der Nachricht. Soweit die Anfrage einen Vertrag betrifft, gilt Art. 6 Abs. 1 lit. b DSGVO. In anderen Fällen stützen wir uns auf unser berechtigtes Interesse, Anfragen zu beantworten (Art. 6 Abs. 1 lit. f DSGVO). Wir bewahren die Kommunikation bis zur Klärung auf, soweit Ansprüche oder gesetzliche Pflichten keine längere Aufbewahrung erfordern.</p>
      <p>Sie können im Rahmen der gesetzlichen Voraussetzungen Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung und Datenübertragbarkeit verlangen (Art. 15–20 DSGVO). Gegen eine auf Art. 6 Abs. 1 lit. f DSGVO gestützte Verarbeitung können Sie aus Gründen Ihrer besonderen Situation Widerspruch einlegen (Art. 21 DSGVO). Schreiben Sie dazu an <a href={'mailto:' + businessEmail}>{businessEmail}</a>.</p>
      <p>Nach Art. 77 DSGVO können Sie sich bei einer Datenschutzaufsichtsbehörde beschweren, zum Beispiel bei der <a href="https://www.ldi.nrw.de/kontakt/ihre-beschwerde">Landesbeauftragten für Datenschutz und Informationsfreiheit Nordrhein-Westfalen</a>.</p>
    </section>
  </LegalPage>;
}

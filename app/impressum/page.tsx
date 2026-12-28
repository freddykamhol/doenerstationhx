import type { Metadata } from 'next';
import LegalPage, { BusinessContact } from '../components/LegalPage';

export const metadata: Metadata = { title: 'Impressum | Döner Station Höxter' };

export default function Page() {
  return <LegalPage title="Impressum" path="/impressum">
    <section>
      <h2>Angaben gemäß § 5 DDG</h2>
      <BusinessContact />
      <p>Umsatzsteuer-Identifikationsnummer gemäß § 27a UStG<br /><strong>DE448171149</strong></p>
    </section>
    <section>
      <h2>Redaktionelle Verantwortung</h2>
      <p>Burak Cakir, Brenkhäuser Straße 14, 37671 Höxter (§ 18 Abs. 2 MStV).</p>
    </section>
    <section>
      <h2>Technische Betreuung</h2>
      <p>KA Technologies (Karam Azmy Media), Inhaber Freddy Karam Azmy, Neue Straße 3, 37603 Holzminden.<br />
        <a href="mailto:info@katechnologies.de">info@katechnologies.de</a> · <a href="tel:+4915568126206">+49 155 68126206</a></p>
    </section>
    <section>
      <h2>Kontakt zu einer Bestellung</h2>
      <p>Für Rückfragen und Reklamationen nennen Sie uns bitte Ihre Bestellnummer. Soweit ein gesetzliches Widerrufsrecht besteht, können Sie uns Ihren Widerruf auch per E-Mail erklären. Das <a href="https://www.gesetze-im-internet.de/bgbeg/art_253anlage_2.html">gesetzliche Muster-Widerrufsformular</a> können Sie dafür verwenden.</p>
    </section>
    <section>
      <h2>Verbraucherstreitbeilegung</h2>
      <p>Wir sind weder verpflichtet noch bereit, an einem Streitbeilegungsverfahren vor einer Verbraucherschlichtungsstelle teilzunehmen.</p>
    </section>
  </LegalPage>;
}

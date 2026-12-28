# Döner Station – Admin-Dashboard

## Einrichtung und Upgrade

Die Node-Version steht in `.nvmrc`. Lokal startet `npm run dev` die Anwendung. Für den Produktionsbetrieb zuerst `npm run build` ausführen und anschließend mit `npm start` oder `node server.js` starten. Im Hosting-Panel den Projektstamm als Anwendungsstamm und `server.js` als Startdatei eintragen. Der Server verwendet die Variablen `PORT` und optional `HOST`.

Der Produktions-Build verwendet Webpack, damit er auf Hosts mit einer älteren glibc auch mit den WASM-Bindings von Next.js gebaut werden kann. Nutze dafür `npm run build` aus diesem Projekt.

| Variable | Verwendung |
|---|---|
| `ADMIN_ORIGIN` | Öffentliche Origin des Adminpanels und Shop-APIs inkl. Schema und ggf. Port, z. B. `https://shop.example.de`. Hinter einem Reverse Proxy in Produktion setzen. |
| `ADMIN_USER` | Name des ersten produktiven Webmaster-Kontos, standardmäßig `admin`. |
| `ADMIN_PASSWORD` | Initiales Webmaster-Passwort. Bei einer frischen Installation mindestens 15 Zeichen. |
| `ADMIN_MASTER_PASSWORD` | Initiales Masterpasswort. Mindestens 15 Zeichen und ein eigener Wert. |
| `ADMIN_SECRET_KEY` | 64 Hex-Zeichen als Schlüssel für gespeicherte Integrationseinstellungen. Alternativ wird bei der ersten Verwendung `data/.key` mit Modus `0600` erzeugt. Vorhandene verschlüsselte Einstellungen benötigen den ursprünglichen Schlüssel. |
| `DEMO_USER=1` | Legt bei der Ersteinrichtung den vorhandenen Demo-Zugang `demo` / `demo123` an. Ein bereits eingerichtetes Demo-Konto wird unter Einstellungen aktiviert oder deaktiviert. |
| `ADMIN_SMTP_TARGETS`, `ADMIN_MARIADB_TARGETS` | Kommagetrennte Freigabelisten mit exakten `hostname:port`-Paaren. Leere Listen sperren die jeweilige Integration. |
| `ADMIN_PRIVATE_INTEGRATION_IPS` | Kommagetrennte zugelassene nichtöffentliche Ziel-IP-Adressen für bereits freigegebene Host-Port-Paare. Zusätzlich muss im Webmaster-Bereich „Private Hosts erlauben“ aktiviert sein. |

Webmaster-Konto und Masterpasswort werden bei der ersten Anmeldung eingerichtet, sofern die entsprechenden Werte fehlen und die Umgebungsvariablen gültig sind. Bereits gespeicherte Passwort-Hashes bleiben bei einem Upgrade gültig. Produktiv bereits ausgegebene Initialpasswörter sollten einschließlich des Masterpassworts über die vorgesehenen Verwaltungsfunktionen rotiert werden. Umgebungsvariablen ersetzen vorhandene Hashes beim Neustart nicht. Bei fehlendem Webmaster-Zugang oder fehlendem Masterpasswort muss eine berechtigte Betriebsperson die Wiederherstellung offline am gesicherten Datenstore vornehmen.

Die Produktion verwendet jetzt das Cookie `__Host-ds_admin`. Nutzer müssen sich erneut anmelden. Die Master-Freigabe gilt für die aktuelle Sitzung und läuft nach zehn Minuten ab. Eine Masterpasswort-Änderung hebt alle vorhandenen Master-Freigaben auf. Änderungen von Passwort, Aktivstatus oder Rolle widerrufen alle Sitzungen des betroffenen Kontos.

### Anmeldung in Plesk

Für diese Website muss `ADMIN_ORIGIN` auf `https://doenerstation-hoexter.de` zeigen, wenn die Variable gesetzt ist. Gib in Plesk nur die öffentliche Adresse ein, ohne `/admin`. Falls `/api/health` HTTP 503 liefert, prüfe zuerst die Datenhaltung. Für eine neue MariaDB-Installation ohne lokalen Datenbestand muss `DS_MARIADB_INITIALIZE=1` einmalig gesetzt sein. Für eine ausdrücklich lokal betriebene Neuinstallation setze `ADMIN_STORE=json`. Einen laufenden MariaDB-Shop bei einer Störung nicht auf JSON umstellen.

## Rollen und Testdaten

- **Mitarbeiter** bearbeiten produktive Bestellungen und können Abholung oder Lieferung vorübergehend pausieren. Bestellungen gehören zum gemeinsamen Betriebsbestand. Das Projekt modelliert keine Zuweisung einzelner Bestellungen zu Mitarbeitern oder Filialen.
- **Administratoren** verwalten zusätzlich Katalog, Zonen und Mitarbeiterkonten und lesen das Action-Log. Zur Änderung des eigenen Passworts ist das aktuelle Passwort erforderlich.
- **Webmaster** verwalten nach Master-Freigabe privilegierte Konten und technische Einstellungen. Konto- und Masterpasswörter haben getrennte Änderungswege.
- **Demo** sieht und bearbeitet nur Bestellungen mit dem gespeicherten Kennzeichen `test: true`. Testbestellungen müssen synthetische Daten enthalten. Vor einer Demo-Freigabe vorhandene Testbestände darauf prüfen. Produktionsfunktionen, produktive Bestellungen, das Action-Log und Integrationen sind für dieses Konto gesperrt. Der öffentliche Checkout unter `/#test` simuliert den Bestellvorgang lokal im Browser.

## Schnittstellen

- **MariaDB** kann der primäre Datenstore für Bestellungen, Katalog, Verwaltung, Versandwarteschlange und hochgeladene Medien sein. Die Umstellung erfolgt über die Serverumgebung. Die Schritte stehen unter [MariaDB-Migration](#mariadb-migration).
- **SMTP** verwendet implizites TLS oder verpflichtendes STARTTLS. Hostname und Zertifikatskette werden geprüft. Die Ziel-Freigabeliste gilt für Test-E-Mails und laufende Bestellbenachrichtigungen. Nur einzelne Mailbox-Adressen als Absender und Empfänger angeben.
- **Telegram** verbindet sich per HTTPS mit `api.telegram.org`. Bot-Token und Chat-ID werden vor der Verbindung geprüft. Die Bestell- und Fahrer-Chats erhalten bei Aktivierung Bestellnummer und Ereignis. Fahrer lesen Adressen und Kontaktdaten in der angemeldeten Bestellzentrale.

## Produktion und verbleibende Risiken

1. Einen HTTPS-Reverse-Proxy betreiben, den Next-Port außerhalb des Proxys sperren und Host-Header auf den vorgesehenen Host begrenzen. Adminseiten und geschützte APIs aus CDN- und Proxy-Caches ausschließen. HTTPS, Weiterleitungen, Cookie-Flags und Header auf dem tatsächlichen Host prüfen.
2. Rate-Limits und Request-Limits zusätzlich am Reverse Proxy für Anmeldung, öffentliche Bestellungen und Upload setzen. Die Anwendungszähler sind pro Prozess aktiv und beginnen bei Neustart neu. Bestellungen sind weiterhin öffentlich aufgebbar und es gibt keine verifizierte Kundentelefonnummer.
3. Vor der Migration den JSON-Datenstore mit genau einem schreibenden Prozess und einem privaten, persistenten Laufwerk betreiben. In MariaDB werden Änderungen transaktional serialisiert. Die Anwendungs-Rate-Limits bleiben pro Prozess. Für parallele Shop-Instanzen sind zusätzlich gemeinsame Limits am Reverse Proxy erforderlich. Verschlüsselte Backups, Wiederherstellung und Löschfristen für Kundendaten betrieblich festlegen.
4. Egress per Firewall auf die nötigen DNS-, SMTP-, MariaDB- und Telegram-Ziele begrenzen. Freigegebene Endpunkte und Erneuerung ihrer Zertifikate überwachen. Erfolgreiche Verbindungen sowie Ablehnung abgelaufener und unpassender Zertifikate mit Testinstanzen prüfen.
5. Das Action-Log enthält Zeitpunkt, handelndes Konto, Aktion, Objekt und Ergebnis. Die App hält bis zu 5.000 Einträge für höchstens 180 Tage vor und prüft die verbleibenden Verkettungen. Für Schutz vor Manipulation mit Dateizugriff und Abschneiden des Logs zusätzlich eine externe, schreibgeschützte Auditablage einsetzen. Ältere Einträge und Backups können noch Daten aus der früheren Protokollierung enthalten.
6. Nexts statische Rendering-Konfiguration nutzt CSP mit Inline-Skripten. Bei erhöhten Anforderungen ist eine separat getestete nonce-basierte Auslieferung für Adminseiten erforderlich. Webmaster nutzen ein zeitlich begrenztes zweites Passwort. Für phishing-resistente Absicherung ist eine externe MFA- oder SSO-Lösung erforderlich.

## Lokale Sicherheitsprüfungen

```bash
npm test
SECURITY_TEST_PRODUCTION=1 npm test
npx tsc --noEmit
npm audit --omit=dev
```

Die Suite benötigt OpenSSL für das lokale SMTP-Testzertifikat und erstellt eine separate temporäre Projektkopie mit synthetischen Konten, Bestellungen, Bildern und Zugangsdaten. Sie startet Next.js auf Loopback. Produktive Nachrichten, Datenbanken und der vorhandene Datenstore werden dabei nicht verwendet.

## Online-Zahlung mit Stripe Checkout

**Der Schalter allein aktiviert die Online-Zahlung nicht.** Der Server verlangt einen passenden Stripe-Schlüssel, ein Webhook-Geheimnis und eine ausdrückliche Betriebsfreigabe. Die bestehenden Zahlarten vor Ort funktionieren unabhängig davon.

| Einstellung | Zweck |
|---|---|
| `STRIPE_MODE=test` | Stripe-Testmodus mit `sk_test_…`, ausschließlich bei einer Loopback-Origin. Für lokale Events Stripe CLI verwenden. |
| `STRIPE_MODE=live` | Live-Schlüssel `sk_live_…` und kanonische HTTPS-Origin in `ADMIN_ORIGIN` erforderlich. |
| `STRIPE_WEBHOOK_SECRET` | Signaturgeheimnis `whsec_…` des zugehörigen Endpunkts. Getrennte Secrets für Test und Live verwenden. |
| `STRIPE_CHECKOUT_APPROVED=1` | Explizite Betriebsfreigabe. Für Live erst nach Abschluss der unten aufgeführten Prüfungen setzen. |

Den Webhook für `/api/orders/stripe-webhook` in Stripe registrieren. Benötigte Events sind `payment_intent.succeeded`, `payment_intent.payment_failed`, `payment_intent.canceled` und `charge.refunded`. Das Geheimnis in der Laufzeitumgebung hinterlegen. Den Stripe Secret Key verschlüsselt in den Webmaster-Einstellungen speichern. Kartendaten werden im eingebetteten Stripe-Formular eingegeben. Der Checkout arbeitet mit den auf dem Server berechneten Preisen. Bestellungen werden erst nach passender Zahlungsbestätigung für die Abfertigung freigegeben. Bei Test und Live dieselbe Website-Origin verwenden, die im jeweiligen Betrieb ausdrücklich freigegeben wurde.

Erstattungen von Online-Zahlungen im Stripe-Dashboard auslösen. Eine bestätigte vollständige Erstattung storniert einen noch offenen Auftrag im Adminpanel. Bei Teilerstattungen den Auftrag und die verbleibende Leistung separat prüfen. Bei Zustellfehlern Webhook-Ereignisse in Stripe kontrollieren und erneut zustellen. Checkout-Entwürfe mit ausstehender oder abgelaufener Zahlung bei der betrieblichen Aufbewahrung berücksichtigen.

Vor Live-Freigabe sind insbesondere folgende Punkte zu klären und mit echten Stripe-Testereignissen zu prüfen:

- Stripe-Testzahlung mit und ohne Kundenauthentifizierung, wiederholte Zustellung desselben Events, Rückkehr zur Website, Ablauf und Teil- beziehungsweise Vollerstattung. Schlüssel, Webhooks, Zahlungsmethoden und Wallets im Dashboard prüfen.
- Die Annahme-E-Mail enthält den gespeicherten Auftrag, wenn eine Adresse verifiziert wurde und SMTP aktiv ist. Für Bestellungen ohne E-Mail und bei einem Zustellausfall einen betrieblichen Weg zur Vertragsbestätigung auf einem dauerhaften Datenträger festlegen. Vollständigkeit der vorvertraglichen Informationen, Vertragsannahme, Lieferbedingungen und Widerrufsbelehrung für das tatsächlich angebotene Sortiment prüfen. Für widerrufsfähige Online-Verträge ist die Anwendbarkeit der elektronischen Widerrufsfunktion nach [§ 356a BGB](https://www.gesetze-im-internet.de/bgb/__356a.html) vor Freigabe zu klären.
- Impressum und Datenschutz anhand des tatsächlichen Betriebs freigeben. Anbieter- und Registerangaben, eingesetzte Dienstleister, Auftragsverarbeitung, Drittlandübermittlungen, Protokollierung und Aufbewahrung anhand der Verträge und Einstellungen abgleichen.

Referenzen: [Stripe Checkout](https://docs.stripe.com/checkout/fulfillment), [Stripe-Webhooks](https://docs.stripe.com/webhooks/signature), [§ 312j BGB](https://www.gesetze-im-internet.de/bgb/__312j.html), [§ 312f BGB](https://www.gesetze-im-internet.de/bgb/__312f.html), [Art. 246a § 1 EGBGB](https://www.gesetze-im-internet.de/bgbeg/art_246a__1.html), [§ 7 PAngV](https://www.gesetze-im-internet.de/pangv_2022/__7.html).


## Versand, Bestellwiederholung und Betriebsprüfung

- Für einzelne Tage lassen sich Abholung und Lieferung im Webmaster-Bereich separat überschreiben oder schließen. Termine verwenden Europe/Berlin. Die geplante Abhol- oder Lieferzeit bleibt bei Annahme einer Vorbestellung erhalten, bis sie ausdrücklich geändert wird.

- Der Checkout erzeugt pro Bestellversuch einen zufälligen Schlüssel. Eine Wiederholung mit demselben Schlüssel und Warenkorb liefert den vorhandenen Auftrag. Stripe verwendet zusätzlich einen stabilen Schlüssel pro Auftrag. Bestellungen, fortlaufende Bestellnummern und Versandaufträge werden gemeinsam gespeichert. Neue E-Mail-Nachrichten an Kunden setzen eine im neuen Verfahren bestätigte Adresse voraus.
- Im identischen Prozess läuft die persistente E-Mail-Warteschlange. Sie nimmt nach Neustart offene Aufgaben wieder auf. Bestätigungslinks werden direkt nach der Antwort an den Browser in einer separaten Versandspur verarbeitet. Nach einem Fehler wird der Link nach 5, 20, 60 und 180 Sekunden erneut zum Versand eingeplant, solange er gültig ist. Bei Bestellmails bleiben die Abstände 30 Sekunden, zwei Minuten, zehn Minuten und 30 Minuten. Erfolg bedeutet, dass der SMTP-Server die Nachricht angenommen hat. Bei einem Prozessabbruch nach Annahme durch SMTP und vor der lokalen Bestätigung kann dieselbe Nachricht erneut zugestellt werden. Die Message-ID bleibt stabil. Fehlgeschlagene Bestellnachrichten können Administrator und Webmaster unter `/admin/mail` erneut einplanen.
- Bei aktivem E-Mail-Bestellservice ist die E-Mail-Adresse erforderlich. Der einmalige Link bestätigt den begonnenen Checkout. Folgebestellungen können denselben Nachweis im gleichen Browser bis zu 30 Tage nach der ersten Bestellung verwenden, wenn die letzte damit aufgegebene Bestellung abgeschlossen und vollständig bezahlt ist. Produktionsbetrieb benötigt eine kanonische HTTPS-URL in `ADMIN_ORIGIN`, die freigegebene SMTP-Verbindung und einen veröffentlichten Absender mit passenden SPF-, DKIM- und DMARC-Einstellungen. SMTP-Zugangsdaten, TLS und erlaubtes Ziel in der bestehenden Administrationsoberfläche einrichten. Zusätzliche Ende-zu-Ende-Zustelltests mit eigens eingerichteten Betriebsadressen durchführen. Bei deaktiviertem E-Mail-Bestellservice sind Bestellungen ohne E-Mail möglich. Absenderzustellung ist lokal vom erfolgreichen Speichern der Bestellung getrennt.
- Die Bestellverfolgung verwendet einen 30 Tage gültigen privaten Link. Versanddaten werden bei erfolgreicher SMTP-Annahme aus dem Warteschlangeneintrag entfernt. Fehlgeschlagene Aufgaben und Status bleiben im aktiven Datenstore höchstens 30 Tage, solange der Worker läuft. Für bestehende Bestellungen, alte Protokolle und Backups greifen die separaten betrieblichen Aufbewahrungsregeln.
- `GET /api/health` meldet, ob der Prozess den aktiven Datenstore lesen kann. Der Check gibt keine internen Details aus. Für den Produktionsbetrieb Alter fehlgeschlagener Bestellnachrichten, SMTP-Zustellung, Stripe-Webhooks, Dateisystem und Volumen separat überwachen. Einen Wiederherstellungstest mit einer isolierten Kopie aus Datenstore, Uploads und Verschlüsselungsschlüssel durchführen.
- Die automatisierten Browserprüfungen benötigen Chromium und Playwright. `BROWSER_TEST_MODULE` kann auf die lokale `index.mjs` des Playwright-Pakets zeigen. Mit `SECURITY_TEST_PRODUCTION=1` wird die Suite gegen einen isolierten Produktions-Build ausgeführt. Die Prüfinstanzen verwenden synthetische Daten, einen lokalen SMTP-Server und eine lokale Stripe-Attrappe.

## MariaDB-Migration

1. Vor dem Wechsel alle laufenden Shop-Instanzen beenden. `data/db.json`, `data/uploads/` und den bisherigen Verschlüsselungsschlüssel außerhalb des Shopservers verschlüsselt sichern. Falls der Schlüssel bisher in `data/.key` liegt, dessen vorhandenen Wert als `ADMIN_SECRET_KEY` in den Secret-Speicher des Shopservers übernehmen. Bei bestehendem `ADMIN_SECRET_KEY` denselben Wert weiterverwenden.
2. In MariaDB eine eigene Datenbank und einen Anwendungsbenutzer mit `SELECT`, `INSERT`, `UPDATE` und `CREATE` auf dieser Datenbank bereitstellen. Das Konto auf den Shopserver begrenzen und TLS verlangen. MariaDB auf Loopback binden, wenn beide Dienste auf demselben Server laufen. Bei getrennten Servern eine private Schnittstelle verwenden und den Datenbankport in der Firewall ausschließlich für den Shopserver freigeben. [MariaDB-Hinweise zum Netzwerkzugriff](https://mariadb.com/docs/platform/mariadb-platform-quickstart-guides/security) Das Serverzertifikat muss zum konfigurierten DNS-Namen passen. Bei privater CA dem Node-Prozess die CA mit `NODE_EXTRA_CA_CERTS` bereitstellen. Für Videos bis 20 MiB und den Datenbestand `max_allowed_packet` passend dimensionieren. 64 MiB sind ein Startwert.
3. Die Variablen in der Laufzeitumgebung des Next.js-Prozesses setzen und den Shop starten.

   | Variable | Wert |
   |---|---|
   | `ADMIN_STORE` | `mariadb` |
   | `DS_MARIADB_HOST` | DNS-Name aus dem Serverzertifikat |
   | `DS_MARIADB_PORT` | Standard `3306` |
   | `DS_MARIADB_DATABASE` | Eigene Datenbank für diesen Shop |
   | `DS_MARIADB_USER` und `DS_MARIADB_PASSWORD` | Zugangsdaten des Anwendungsbenutzers |
   | `ADMIN_MARIADB_TARGETS` | Freigegebenes Paar in der Form `db.example.de:3306` |
   | `ADMIN_PRIVATE_INTEGRATION_IPS` | Bei einem privaten Ziel zusätzlich dessen tatsächliche IP-Adresse |
   | `ADMIN_SECRET_KEY` | Der bisherige Schlüssel mit 64 Hex-Zeichen |

4. Den Status unter `/api/health` und in der Webmaster-Verwaltung prüfen. Der Server legt `ds_store` und `ds_uploads` an. Er speichert den bestehenden Datenbestand mit Konten, Sitzungen, Bestellungen, Katalog, Protokoll und Versandaufträgen sowie die Uploads in einer InnoDB-Transaktion. Nach anschließendem Rücklesen und Vergleich entfernt er lokale Uploads, die alte Datenbankdatei, die übernommene Schlüsseldatei und lokale temporäre Speicherdateien. Statische Dateien des Projekts sowie unbekannte Dateien und separate Backups bleiben erhalten. Bei einem Fehler vor der bestätigten Migration bleiben die lokalen Quelldaten erhalten.

Der Shop schreibt nach der Umstellung nur in MariaDB. Bei Ausfall der Datenbank meldet die Betriebsprüfung einen Fehler. Die lokale Datenhaltung wird dabei nicht wieder aktiviert. Die Laufzeitumgebung muss auch nach Neustarts auf MariaDB zeigen. Der Server legt bei einer neuen, leeren Installation nur mit `DS_MARIADB_INITIALIZE=1` einen leeren Datenbestand an. Diese Variable nach dem Erststart entfernen. Beim Umzug eines bestehenden Shops wird sie nicht benötigt. Eine leere lokale Produktionsinstallation muss ausdrücklich mit `ADMIN_STORE=json` eingerichtet werden.

Produkte und Kategorien gehören zum MariaDB-Datenbestand. Der Browser erhält über `GET /api/public/config` nur die Daten für die öffentliche Speisekarte. Änderungen erfolgen über die Verwaltung mit Administrator- oder Webmaster-Sitzung und CSRF-Prüfung. Preise und Produktverfügbarkeit prüft der Checkout aus dem aktiven Datenstore.

Der Datenbestand liegt als transaktionaler Snapshot in `ds_store`, Uploads als eigene Zeilen in `ds_uploads`. Den MariaDB-Backup- und Wiederherstellungsprozess für beide Tabellen zusammen mit dem extern verwalteten Schlüssel erproben. Änderungen werden über eine gemeinsame Datenbankzeile serialisiert. Die SMTP-Warteschlange reserviert fällige Aufträge für einen Prozess. Die Größe des Datenbestands und Wartezeiten auf Datenbanksperren beobachten.

Die MariaDB-Integrationsprüfung in der Test-Suite startet ausschließlich eine eigene lokale Testdatenbank. `MARIADB_TEST_BASE` muss auf eine MariaDB-Installation mit `bin/mariadbd`, `bin/mariadb` und `scripts/mariadb-install-db` zeigen.

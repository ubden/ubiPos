# ubiPos: Top #1 Open-Source-Kassensystem für Cafés und Restaurants

[English](README.md) | [Türkçe](README.tr.md) | **Deutsch**

<img src="docs/images/de/hero.webp" alt="ubiPos für Windows, Linux und Mac: Tischplan am Kassencomputer, Bestellung auf dem Kellner-Telefon" width="100%">

[![Live-Demo](https://img.shields.io/badge/Live--Demo-%C3%B6ffnen-e07a00)](https://ubden.github.io/ubiPos/?lang=de)
[![Version](https://img.shields.io/github/v/release/ubden/ubiPos?label=Version&color=1b4aa8)](https://github.com/ubden/ubiPos/releases/latest)
[![Prüfung](https://github.com/ubden/ubiPos/actions/workflows/check.yml/badge.svg)](https://github.com/ubden/ubiPos/actions/workflows/check.yml)
[![AGPL-3.0](https://img.shields.io/badge/Lizenz-AGPL--3.0-1b4aa8)](LICENSE)
[![Powered by Ubden®](https://img.shields.io/badge/powered%20by-Ubden%C2%AE-17325c)](https://www.ubden.com)

**Tische, Bestellungen, Küche, Kasse, QR-Karte, Lieferung, Reservierungen, Lager und Berichte in einem Programm.** Es läuft auf dem Computer an Ihrer Theke, unter Windows, Linux oder Mac. Telefone, Tablets und Küchenmonitor verbinden sich über Ihr eigenes WLAN mit dem Browser. Kein Konto, kein Abo, keine Cloud: Fällt das Internet aus, geht der Betrieb weiter, und Ihre Umsätze bleiben im Haus.

> **Hinweis für Deutschland:** Ohne zertifizierte TSE bleibt das Programm im Trainingsmodus und druckt keine echten Belege. Mehr dazu unter [Vor dem ersten Verkauf](#vor-dem-ersten-verkauf).

### [Im Browser ausprobieren](https://ubden.github.io/ubiPos/?lang=de)

Ohne Installation und ohne Anmeldung. Das echte Programm läuft mit einem erfundenen Restaurant in Ihrem Browser. Öffnen Sie Kellner-Telefon und Küchenmonitor nebeneinander und schicken Sie eine Bestellung ab. Ihre Eingaben verlassen den Browser nicht.

[Installation](#installation) · [Funktionen](#funktionen) · [Vergleich](#vergleich) · [Vor dem ersten Verkauf](#vor-dem-ersten-verkauf) · [Grenzen](#grenzen) · [Entwicklung](#entwicklung)

## Warum ubiPos

- **Alles ist live.** Wird ein Tisch an der Kasse abgerechnet, ist er auf allen Telefonen sofort frei, ohne Neuladen. Mit 30 Geräten und den Daten eines Jahres dauerte eine Bestellung auf unserem Testrechner rund 20 ms.
- **Keine Bestellung geht verloren.** Verliert ein Telefon das WLAN, wartet die Bestellung dort und wird genau einmal gesendet. Ist das Papier leer, wartet der Bon und wird später gedruckt.
- **Wenige Handgriffe.** Einmal tippen öffnet den Tisch, einmal tippen fügt den Artikel hinzu. Portion, Extras und Notiz erscheinen bei langem Druck.
- **Hält sich selbst aktuell.** Neue Versionen kommen von dieser Seite. Installiert wird, wenn kein Tisch offen ist, und erst nach einer Sicherung. Startet die neue Version nicht, kommt die alte zurück.
- **Keine Zusatzmodule.** QR-Karte, Küchenmonitor, Lieferung, Lager und Berichte sind enthalten, für beliebig viele Geräte.
- **Quelloffen.** Sie dürfen den Code unter AGPL-3.0 lesen, ändern und weitergeben.

## Installation

**1. Installieren** auf dem Kassencomputer:

| System | So geht es | Ab Version |
|---|---|---|
| **Windows** 10, 11 | `ubiPos-Setup-….exe` aus der [neuesten Version](https://github.com/ubden/ubiPos/releases/latest) ausführen. Die Datei ist noch nicht signiert, deshalb zeigt Windows unter Umständen einen blauen Hinweis: **Weitere Informationen › Trotzdem ausführen**. | 0.1.0 |
| **Linux** mit systemd, x64 oder ARM | `curl -fsSLO https://github.com/ubden/ubiPos/releases/latest/download/install.sh && sudo sh install.sh` | 0.2.0 |
| **Mac** mit Apple- oder Intel-Prozessor | derselbe Befehl im Terminal | 0.2.0 |
| **Docker** | `docker compose up -d`, auch mit PostgreSQL: [docs/docker.md](docs/docker.md#deutsch) | 0.2.0 |

**2. Einrichten.** `http://localhost:4100` öffnen (unter Windows geschieht das von selbst) und **neu einrichten** oder erst **mit Demodaten ausprobieren**.

**3. Geräte verbinden.** Unter **Einstellungen › Geräte** den QR-Code mit den Kellner-Telefonen und dem Küchenmonitor scannen. Das Telefon zeigt danach, wie ubiPos als App auf den Startbildschirm kommt.

- Eine SSD ist empfohlen, weil jeder Verkauf sofort auf die Platte geschrieben wird. 4 GB Arbeitsspeicher genügen.
- Das Programm läuft als Dienst und startet mit dem Computer. Bei einer Deinstallation bleiben Ihre Daten erhalten: `C:\ProgramData\ubiPos`, `/var/lib/ubipos` oder `/Library/Application Support/ubiPos`.
- Ab Version 0.2.0 installieren sich Updates von selbst. Unter **Einstellungen › Über das Programm** schalten Sie das ab oder aktualisieren mit einem Tippen.
- Die Daten liegen in einer einzigen SQLite-Datei. Wer einen eigenen Datenbankserver bevorzugt, nutzt PostgreSQL ab Version 14.
- Pakete für winget und den Microsoft Store sind vorbereitet, dort aber noch nicht gelistet.

Die Demodaten enthalten eine bebilderte Speisekarte, Tische, Personal, Lager und Umsätze von 45 Tagen. Belege tragen den Aufdruck DEMO. Zu Ihrer eigenen Einrichtung wechseln Sie jederzeit.

## Funktionen

<table>
<tr>
<td width="50%"><img src="docs/images/de/order.webp" alt="Bestellbildschirm mit Bildern auf den Artikeltasten und offener Rechnung"><br><b>Bestellung</b><br>Tischplan per Drag-and-drop, Artikeltasten mit Bildern, Portionen, Extras, Notizen und Gänge. Tische umsetzen, zusammenlegen, trennen. Schnellverkauf an der Theke.</td>
<td width="50%"><img src="docs/images/de/kitchen.webp" alt="Küchenmonitor mit wartenden Bestellungen"><br><b>Küche</b><br>Bestellungen gehen an die richtige Station, am Bildschirm oder als Bon. Farben zeigen die Wartezeit, „Fertig“ kommt auf dem Kellner-Telefon an.</td>
</tr>
<tr>
<td><img src="docs/images/de/payment.webp" alt="Eine Rechnung, geteilt auf vier Personen"><br><b>Bezahlen</b><br>Nach Person, Artikel oder Betrag teilen und Zahlungsarten mischen. Rabatt, Storno, Trinkgeld, Kundenkonto und geführter Tagesabschluss.</td>
<td><img src="docs/images/de/delivery.webp" alt="Lieferübersicht mit Fenster zum Anrufer"><br><b>Lieferung und Anruferkennung</b><br>Klingelt das Telefon, sehen Sie Name, Adresse und letzte Bestellung. Mit USB-Box, Fritz!Box, SIP-Diensten und Android-Telefonen.</td>
</tr>
<tr>
<td><img src="docs/images/de/reservations.webp" alt="Zeitplan der Reservierungen nach Tischen"><br><b>Reservierungen</b><br>Uhrzeit, Personenzahl und Name genügen, das Programm schlägt einen freien Tisch vor. Im Zeitplan verschieben. Mit Warteliste.</td>
<td><img src="docs/images/de/reports.webp" alt="Berichte mit Umsatzdiagramm"><br><b>Berichte</b><br>Umsatz, Artikel, Stoßzeiten, Personal, Steuer, Rentabilität und Lager. Als Excel oder PDF.</td>
</tr>
<tr>
<td colspan="2"><img src="docs/images/de/qr-menu.webp" alt="Vier der zwölf Designs der QR-Karte"><br><b>QR-Karte</b><br>12 Designs, Ihr Logo und Ihre Farben, Bilder und Allergene in mehreren Sprachen. Gäste bestellen am Tisch, rufen die Bedienung oder bitten um die Rechnung. In die Küche geht eine Bestellung erst, wenn Ihr Personal sie annimmt.</td>
</tr>
<tr>
<td colspan="2"><img src="docs/images/de/receipt.webp" alt="Bon-Einstellungen mit Vorschau"><br><b>Bons</b><br>Zeilen ein- und ausschalten, verschieben, vergrößern und eigenen Text ergänzen. Die Vorschau entspricht genau dem Ausdruck.</td>
</tr>
</table>

Außerdem enthalten:

- **Lager und Rezepte:** mehrere Lager, Einkauf, Inventur, Schwund und Kosten. Zutaten werden abgezogen, sobald die Bestellung in die Küche geht.
- **Regeln:** fertige Automatismen, mit einem Tippen eingeschaltet, etwa „Bescheid geben, wenn eine Bestellung länger als 20 Minuten dauert“ oder „Getränke von 17 bis 19 Uhr 20 % günstiger“.
- **Rechte und PIN:** Jede Person hat eigene Rechte. Bei Storno und Erstattung wird festgehalten, wer es war und wer zugestimmt hat.
- **Sicherung:** täglich und nach jedem Tagesabschluss, auf Wunsch zusätzlich in einen anderen Ordner, auf ein NAS oder einen S3-Speicher.
- **Sprachen:** Türkisch, Englisch und Deutsch. Steuerregeln für die Türkei und Deutschland.

## Vergleich

<picture>
<source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="docs/images/de/comparison-narrow-dark.webp">
<source media="(max-width: 600px)" srcset="docs/images/de/comparison-narrow.webp">
<source media="(prefers-color-scheme: dark)" srcset="docs/images/de/comparison-dark.webp">
<img src="docs/images/de/comparison.webp" alt="Vergleich von ubiPos mit SambaPOS V5 Pro, Adisyo, Loyverse, Odoo Restaurant und orderbird PRO. ubiPos ist kostenlos und quelloffen; Küchenmonitor, QR-Karte, Lager, Reservierungen und Anruferkennung sind enthalten. Alles steht in der Tabelle darunter." width="100%">
</picture>

<details>
<summary>Dasselbe als Tabelle, mit Anmerkungen und Quellen</summary>

Stand 28. Dezember 2026, nach den Angaben der Anbieter auf ihren eigenen Seiten.

| | ubiPos | SambaPOS V5 Pro | Adisyo | Loyverse | Odoo Restaurant | orderbird PRO |
|---|---|---|---|---|---|---|
| Preis | **0 €** | einmalig 339 $ | ab 1.250 ₺ im Monat | kostenlos, Zusätze ab 5 $ im Monat | eine App kostenlos, sonst nach Tarif | ab 99,90 € im Monat ¹ |
| Quelloffen | **ja, AGPL-3.0** | nein | nein | nein | Community-Version | nein |
| Wo es läuft | **auf Ihrem Computer**: Windows, Linux, Mac; Geräte per Browser | auf Ihrem Windows-Computer | Cloud | iPhone, iPad, Android | Cloud oder eigener Server, per Browser | iPad |
| Ohne Internet | **ja, alles in Ihrem Netz** ² | ja | Bestellungen, später abgeglichen | Verkauf, später abgeglichen | ja, später abgeglichen | – |
| Tischplan | ja | ja | ja | – | ja | – |
| Küchenmonitor | **enthalten** | 69 $ im Jahr je Gerät | ab Tarif Standart | enthalten | ja | 29,90 € im Monat je Bildschirm |
| QR-Karte | **enthalten, 12 Designs** | eigenes Produkt | +546 ₺ im Monat | – | Bestellung per Telefon | Bestellung, 39,90 € im Monat |
| Lager | enthalten, mit Rezepten | ja, mit Kosten | ab Tarif Standart, mit Rezepten | einfach, erweitert 25 $ im Monat | ja | – |
| Reservierungen | enthalten | – | – | – | ja | 59,90 € im Monat |
| Anruferkennung | enthalten | enthalten | ja, Gerät extra | – | – | – |
| Deutschland: TSE | fiskaly, Epson ³ | extra, Preis auf Anfrage | – | – | fiskaly | enthalten |
| Türkei: Fiskalgerät | Hugin ³ | Ingenico, 199 $ im Jahr | +565 ₺ im Monat | – | – | – |

– : auf den genannten Seiten nicht angegeben. ¹ 12 Monate Laufzeit, mit Kartenzahlung von orderbird. ² E-Mail, Hinweise auf gesperrte Telefone, Cloud-Sicherung und Cloud-TSE brauchen Internet. ³ Noch nicht mit echten Geräten geprüft, siehe [Grenzen](#grenzen). Preise wie veröffentlicht, Umsatzsteuer kommt gegebenenfalls hinzu.

Quellen: SambaPOS ([V5 Pro](https://sambapos.com/sambapos-v5-pro/), [KDS](https://sambapos.com/sambapos-kds/), [TSS](https://sambapos.com/regulation-tss-for-germany/), [Ingenico](https://sambapos.com/okc-for-ingenico-gmp3/)), Adisyo ([Produkt](https://adisyo.com/), [Preise](https://adisyo.com/adisyon-programi-pos-sistemi-fiyatlari)), Loyverse ([Preise](https://loyverse.com/pricing), [Restaurants](https://loyverse.com/restaurants-pos), [Küchenmonitor](https://loyverse.com/kitchen-display-system)), Odoo ([Restaurant](https://www.odoo.com/app/point-of-sale-restaurant), [Funktionen](https://www.odoo.com/app/point-of-sale-features), [Versionen](https://www.odoo.com/page/editions), [Preise](https://www.odoo.com/pricing)), orderbird ([Preise](https://www.orderbird.com/en/pricing), [Küchenmonitor](https://www.orderbird.com/de/kuechenmonitor)). Etwas stimmt nicht mehr? Bitte als [Issue](https://github.com/ubden/ubiPos/issues) melden, wir berichtigen es.

</details>

**Wann ein anderes Programm besser passt:** Sie brauchen Lieferplattformen, mehrere Filialen an einem Ort, Online-Zahlung oder vom ersten Tag an eine zertifizierte Lösung mit Supportvertrag. Dafür sind Cloud-Dienste wie orderbird gemacht.

## Vor dem ersten Verkauf

- **Deutschland:** Ohne zertifizierte TSE bleibt das Programm im Trainingsmodus. Vorbereitet sind fiskaly SIGN DE v2 (Vertrag nötig) und Epson TSE. DSFinV-K 2.4, TSE-Export und die Angaben für ELSTER finden Sie unter **Einstellungen › Fiskalgerät**. Dort steht auch, was vor dem ersten echten Verkauf noch fehlt, und eine Test-TSE lässt sich mit Probevorgängen prüfen. Mit zertifizierter TSE wird zu jedem Verkauf ein Beleg gedruckt.
- Den Entwurf der Verfahrensdokumentation müssen Sie mit Ihrer Steuerberatung vervollständigen.
- **Türkei:** Der gedruckte Bon ist kein Steuerbeleg. Der Anschluss eines Fiskalgeräts setzt einen Vertrag mit dem Hersteller voraus.
- Die Angaben zu Steuern und Belegen sind eine Recherche und keine Rechtsberatung.

## Grenzen

- Dies ist Version 0.3.0. Es gibt rund 380 automatische Tests, und ein ganzer Arbeitstag wird unter Windows, Linux, Mac und Docker im echten Browser durchgespielt. In einem echten Betrieb lief das Programm noch nicht.
- Drucker, Fiskalgeräte, TSE und Boxen zur Anruferkennung wurden mit Simulatoren geprüft, nicht mit echten Geräten. Die Unterlagen für die türkischen Fiskalgeräte von Pavo, Token (Beko) und Ingenico gibt es nur mit Vertrag, diese Anschlüsse fehlen noch.
- Unter Linux und Mac laufen USB-Drucker über CUPS, die Anruferbox CIDSHOW nur unter Windows.
- Lieferplattformen, Online-Zahlung, mehrere Filialen, Waagen und Etikettendrucker gibt es nicht.

## Entwicklung

Node 24.7 oder neuer und pnpm 12:

```sh
pnpm install
pnpm dev
node scripts/demo.ts DE
```

Durchgehend TypeScript: Fastify, SQLite oder PostgreSQL, React. Regeln und Ordner stehen in [CLAUDE.md](CLAUDE.md), die Funktionsweise in [docs/gelistirme.md](docs/gelistirme.md) (beide auf Türkisch). Für eine neue Sprache übersetzen Sie einen Ordner mit JSON-Dateien. Die [Browser-Demo](demo/README.md) entsteht aus demselben Code.

## Das frühere ubiPos

Bis 2019 lag hier ein anderes Programm gleichen Namens, eine Variante von SambaPOS 3. Es steht weiter im Branch [`master`](https://github.com/ubden/ubiPos/tree/master). Das heutige ubiPos wurde von Grund auf neu geschrieben und teilt keinen Code damit.

## Support

Ubden® · [support@ubden.com](mailto:support@ubden.com) · [www.ubden.com](https://www.ubden.com) · [Problem melden](https://github.com/ubden/ubiPos/issues)

## Lizenz und Datenschutz

© 2026 Ubden®. [AGPL-3.0](LICENSE). Wer das Programm ändert und anderen über ein Netz bereitstellt, muss ihnen den Quellcode der eigenen Version anbieten. Jede Installation stellt ihren Quellcode unter `/source.zip` bereit. Ubden® erhält keine Daten aus dem Programm, siehe [Datenschutz](PRIVACY.md#deutsch).

Alle Bildschirmfotos zeigen Demodaten, Personen und Betriebe sind erfunden. Die Produktbilder der Beispielkarte wurden mit KI erstellt.

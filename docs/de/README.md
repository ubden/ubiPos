# QrAdisyon

Quelloffenes Kassensystem für Cafés und Restaurants. Es läuft auf Ihrem eigenen Windows-Computer, arbeitet auch ohne Internet weiter und speichert alle Verkäufe lokal.

Powered by [Ubden®](https://www.ubden.com)

**Funktionen:** Tischplan und Bedienung, Kellner-Telefone, Küchenmonitor und Bons, geteilte Rechnungen und gemischte Zahlung, Tagesabschluss, QR-Karte mit 12 Designs und Tischbestellung, Lieferung mit Anruferkennung, Reservierungen, Lager und Rezepte, Berichte (Excel, PDF), einfache Regeln, Sicherung auf NAS oder S3. Türkisch, Englisch und Deutsch; Steuerregeln für die Türkei und Deutschland.

## Installation

1. `QrAdisyon-Kur-….exe` auf dem Kassencomputer ausführen (Windows 10 oder 11, 64 Bit, SSD empfohlen).
2. Im geöffneten Fenster die fünf Einrichtungsschritte abschließen.
3. Telefone und Küchenmonitor mit dem QR-Code unter **Einstellungen › Geräte** verbinden.

Das Programm läuft als Windows-Dienst. Die Daten liegen in `C:\ProgramData\QrAdisyon` und bleiben bei einer Deinstallation erhalten. Die Firewall wird nur für das lokale Netz geöffnet.

## Vor dem ersten Verkauf

- Ohne zertifizierte TSE bleibt das Programm im Trainingsmodus und druckt keine echten Belege. Unterstützt werden fiskaly SIGN DE v2 und Epson TSE.
- DSFinV-K 2.4, TSE-Export und die Angaben für ELSTER finden Sie unter **Einstellungen › Fiskalgerät**.
- Der Entwurf der Verfahrensdokumentation muss mit Ihrer Steuerberatung vervollständigt werden.
- Die Angaben zu Steuern und Belegen sind eine Recherche und keine Rechtsberatung.

## Support

Ubden® · [support@ubden.com](mailto:support@ubden.com) · [www.ubden.com](https://www.ubden.com)

## Lizenz

© 2026 Ubden®. [AGPL-3.0](../../LICENSE). Den Quellcode der laufenden Version gibt es unter `/source.zip`.

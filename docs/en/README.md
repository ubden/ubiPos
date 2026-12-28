# QrAdisyon

Open source point of sale for cafés and restaurants. It runs on your own Windows computer, keeps working without internet and stores all sales locally.

Powered by [Ubden®](https://www.ubden.com)

**Features:** floor plan and table service, waiter phones, kitchen display and tickets, split bills and mixed payments, end of day, QR menu with 12 themes and table ordering, delivery with caller ID, reservations, stock and recipes, reports (Excel, PDF), simple automation rules, backup to NAS or S3. Turkish, English and German; tax rules for Türkiye and Germany.

## Installation

1. Run `QrAdisyon-Kur-….exe` on the counter computer (Windows 10 or 11, 64 bit, SSD recommended).
2. Complete the five setup steps in the window that opens.
3. Connect phones and the kitchen screen with the QR code under **Settings › Devices**.

The program runs as a Windows service. Data is kept in `C:\ProgramData\QrAdisyon` and is not removed when you uninstall. The firewall is opened for the local network only.

## Before you sell

- **Türkiye:** the printed bill is not a fiscal document. Connecting a fiscal cash register requires a contract with its manufacturer.
- **Germany:** the program stays in training mode until a certified TSE is configured.
- Tax and document rules here are a research summary. Ask your accountant before going live.

## Support

Ubden® · [support@ubden.com](mailto:support@ubden.com) · [www.ubden.com](https://www.ubden.com)

## License

© 2026 Ubden®. [AGPL-3.0](../../LICENSE). The running version's source code is available at `/source.zip`.

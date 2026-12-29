# Changelog

## 0.3.0

- **Germany:** with a certified TSE a receipt is printed for every sale and can no longer be switched off (§ 146a (2) AO)
- **Germany:** **Settings › Fiscal device** lists what is still missing before the first real sale: TSE, legal name and address, tax number, printer and the ELSTER report with its last day. It also warns 90 days before the TSE certificate ends
- **Germany:** a test TSE can be tried with sample records: an order, a sale and a refund are signed and the answers are checked
- **Germany:** purchase date, BSI certification ID, business ID and report date go into the till documentation
- The log shows fiscal device entries in plain words

**Install:**

| | |
|---|---|
| Windows 10, 11 | `ubiPos-Setup-0.3.0.exe` |
| Linux, Mac | `curl -fsSLO https://github.com/ubden/ubiPos/releases/latest/download/install.sh && sudo sh install.sh` |
| Docker | [docs/docker.md](https://github.com/ubden/ubiPos/blob/main/docs/docker.md) |

**If you use 0.2.0,** this version installs itself when no table is open; with Docker, pull the new image. **If you use 0.1.0,** run the new file once. Your records stay in both cases. The files are not signed yet, so Windows may show a blue notice: choose **More info › Run anyway**.

Please read [Before you sell](https://github.com/ubden/ubiPos#before-you-sell) and [Limits](https://github.com/ubden/ubiPos#limits) first: fiscal devices, TSE, printers and caller ID boxes were tested with simulators only.

[Türkçe](https://github.com/ubden/ubiPos/blob/main/README.tr.md) · [Deutsch](https://github.com/ubden/ubiPos/blob/main/README.de.md) · [Demo](https://ubden.github.io/ubiPos/)

## 0.2.0

- **Linux and Mac:** packages for Linux (x64, ARM64) and Mac (Apple, Intel), installed as a service with one command
- **Docker:** an image for x64 and ARM64
- **PostgreSQL:** can be used instead of SQLite; backups move between the two
- **Updates by itself:** new versions are found on GitHub and installed when no table is open, after a backup. Under **Settings › About** you can update with one tap or switch it off
- **On the phone:** clear steps for adding ubiPos to the home screen, in the language of the phone. On iPhone the app takes over the pairing by itself. All screens are stored on the phone, and the icon shows unread notifications
- Product pictures on the order screens

**Install:**

| | |
|---|---|
| Windows 10, 11 | `ubiPos-Setup-0.2.0.exe` |
| Linux, Mac | `curl -fsSLO https://github.com/ubden/ubiPos/releases/latest/download/install.sh && sudo sh install.sh` |
| Docker | [docs/docker.md](https://github.com/ubden/ubiPos/blob/main/docs/docker.md) |

The files are not signed yet, so Windows may show a blue notice: choose **More info › Run anyway**. **If you use 0.1.0,** run the new file once; your records stay. Later versions install themselves.

Please read [Before you sell](https://github.com/ubden/ubiPos#before-you-sell) and [Limits](https://github.com/ubden/ubiPos#limits) first: fiscal devices, TSE, printers and caller ID boxes were tested with simulators only.

[Türkçe](https://github.com/ubden/ubiPos/blob/main/README.tr.md) · [Deutsch](https://github.com/ubden/ubiPos/blob/main/README.de.md) · [Demo](https://ubden.github.io/ubiPos/)

## 0.1.0

First public version.

- Floor plan, orders, kitchen display, payments with bill splitting, end of day
- QR menu with 12 themes and ordering from the table
- Delivery with caller ID, reservations, stock and recipes, reports as Excel and PDF
- Receipt editor, ready-made rules, email, backup to a folder, NAS or S3
- Demo data at first start: a complete sample restaurant with pictures and 45 days of sales
- Turkish, English and German; tax rules for Türkiye and Germany

**Install:** download `ubiPos-Setup-0.1.0.exe` and run it on the counter computer (Windows 10 or 11, 64 bit). The file is not signed yet, so Windows may show a blue notice: choose **More info › Run anyway**. Compare the checksum with `SHA256SUMS.txt` if you like.

Please read [Before you sell](https://github.com/ubden/ubiPos#before-you-sell) and [Limits](https://github.com/ubden/ubiPos#limits) first: fiscal devices, TSE, printers and caller ID boxes were tested with simulators only.

[Türkçe](https://github.com/ubden/ubiPos/blob/main/README.tr.md) · [Deutsch](https://github.com/ubden/ubiPos/blob/main/README.de.md) · [Demo](https://ubden.github.io/ubiPos/)

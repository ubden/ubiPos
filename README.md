# ubiPos: Top #1 open-source POS for cafés and restaurants

**English** | [Türkçe](README.tr.md) | [Deutsch](README.de.md)

<img src="docs/images/en/hero.webp" alt="ubiPos for Windows, Linux and Mac: the floor plan on the counter computer and the order screen on a waiter's phone" width="100%">

[![Live demo](https://img.shields.io/badge/live_demo-open-e07a00)](https://ubden.github.io/ubiPos/?lang=en)
[![Version](https://img.shields.io/github/v/release/ubden/ubiPos?label=version&color=1b4aa8)](https://github.com/ubden/ubiPos/releases/latest)
[![Check](https://github.com/ubden/ubiPos/actions/workflows/check.yml/badge.svg)](https://github.com/ubden/ubiPos/actions/workflows/check.yml)
[![AGPL-3.0](https://img.shields.io/badge/licence-AGPL--3.0-1b4aa8)](LICENSE)
[![Powered by Ubden®](https://img.shields.io/badge/powered%20by-Ubden%C2%AE-17325c)](https://www.ubden.com)

**Tables, orders, kitchen, payments, QR menu, delivery, reservations, stock and reports in one program.** It runs on the computer at your counter, with Windows, Linux or Mac. Phones, tablets and the kitchen screen join over your own Wi-Fi with a browser. There is no account, no subscription and no cloud: service goes on when the internet is down, and your sales stay in your venue.

### [Try it in your browser](https://ubden.github.io/ubiPos/?lang=en)

No installation and no sign-up. The real program runs inside your browser with an invented restaurant. Open a waiter phone and the kitchen screen next to each other and send an order. Nothing you enter leaves your browser.

[Install](#installation) · [Features](#features) · [Comparison](#comparison) · [Before you sell](#before-you-sell) · [Limits](#limits) · [Developers](#developers)

## Why ubiPos

- **Everything is live.** Close a table at the till and it is free on every phone at once, without reloading. With 30 devices and a year of data, an order took about 20 ms on our test computer.
- **Orders do not get lost.** If a phone drops off the Wi-Fi, the order waits on the phone and is sent exactly once. If the printer runs out of paper, the ticket waits and is printed later.
- **Few taps.** One tap opens a table, one tap adds a product. Hold a product for portions, extras and notes.
- **It keeps itself up to date.** New versions come from this page. They are installed when no table is open, after a backup, and the old version returns if the new one does not start.
- **No add-ons to buy.** QR menu, kitchen display, delivery, stock and reports are all included, for any number of devices.
- **Open source.** You can read, change and share the code under AGPL-3.0.

## Installation

**1. Install** on the computer at your counter:

| System | How | From version |
|---|---|---|
| **Windows** 10, 11 | Run `ubiPos-Setup-….exe` from the [latest version](https://github.com/ubden/ubiPos/releases/latest). It is not signed yet, so Windows may show a blue notice: choose **More info › Run anyway**. | 0.1.0 |
| **Linux** with systemd, x64 or ARM | `curl -fsSLO https://github.com/ubden/ubiPos/releases/latest/download/install.sh && sudo sh install.sh` | 0.2.0 |
| **Mac** with Apple or Intel processor | the same command in Terminal | 0.2.0 |
| **Docker** | `docker compose up -d`, also with PostgreSQL: [docs/docker.md](docs/docker.md) | 0.2.0 |

**2. Set up.** Open `http://localhost:4100` (on Windows it opens by itself) and start **from scratch**, or **with demo data** to look around first.

**3. Connect devices.** Scan the QR code under **Settings › Devices** with the waiter phones and the kitchen screen. The phone then shows how to add ubiPos to the home screen as an app.

- An SSD is recommended, because every sale is written to disk at once. 4 GB of memory is enough.
- The program runs as a service and starts with the computer. Your data stays when you uninstall: `C:\ProgramData\ubiPos`, `/var/lib/ubipos` or `/Library/Application Support/ubiPos`.
- Updates install themselves from version 0.2.0 on. You can switch this off, or update with one tap, under **Settings › About**.
- Records are kept in one SQLite file. If you prefer your own database server, PostgreSQL 14 or newer works too.
- Packages for winget and the Microsoft Store are prepared but not listed there yet.

The demo data brings a menu with pictures, tables, staff, stock and 45 days of sales. Its receipts are marked DEMO, and you can switch to your own setup at any time.

## Features

<table>
<tr>
<td width="50%"><img src="docs/images/en/order.webp" alt="Order screen with pictures on the product buttons and the open bill"><br><b>Orders</b><br>Drag-and-drop floor plan, product buttons with pictures, portions, extras, notes and courses. Move, merge and split tables. Quick sale for the counter.</td>
<td width="50%"><img src="docs/images/en/kitchen.webp" alt="Kitchen screen with waiting orders by age"><br><b>Kitchen</b><br>Orders are routed to stations, on screen or as tickets. Colours show the waiting time, and "ready" reaches the waiter's phone.</td>
</tr>
<tr>
<td><img src="docs/images/en/payment.webp" alt="Payment screen: a bill split between four people"><br><b>Payment</b><br>Split by person, by item or by amount and mix payment types. Discounts, refunds, tips, customer accounts and a guided end of day.</td>
<td><img src="docs/images/en/delivery.webp" alt="Delivery board with a window showing who is calling"><br><b>Delivery and caller ID</b><br>When the phone rings, you see name, address and last order. Works with USB boxes, Fritz!Box, SIP services and Android phones.</td>
</tr>
<tr>
<td><img src="docs/images/en/reservations.webp" alt="Reservation timeline by table"><br><b>Reservations</b><br>Time, party size and name are enough; the program suggests a free table. Drag bookings on the timeline. With a waiting list.</td>
<td><img src="docs/images/en/reports.webp" alt="Report overview with revenue chart"><br><b>Reports</b><br>Sales, products, busy hours, staff, tax, profitability and stock. Download as Excel or PDF.</td>
</tr>
<tr>
<td colspan="2"><img src="docs/images/en/qr-menu.webp" alt="Four of the twelve themes of the QR menu on phones"><br><b>QR menu</b><br>12 themes, your logo and colours, pictures and allergens in several languages. Guests can order from the table, call the waiter or ask for the bill. An order goes to the kitchen only after your staff accepts it.</td>
</tr>
<tr>
<td colspan="2"><img src="docs/images/en/receipt.webp" alt="Receipt settings with a live preview"><br><b>Receipts and kitchen tickets</b><br>Switch lines on and off, drag them, change their size and add your own text. The preview is exactly what the printer prints.</td>
</tr>
</table>

Also included:

- **Stock and recipes:** several stores, purchases, counts, waste and cost. Ingredients are deducted when an order goes to the kitchen.
- **Rules:** ready-made automations you switch on with one tap, such as "tell me when an order takes longer than 20 minutes" or "20% off drinks from 5 to 7 pm".
- **Roles and PIN:** every person has their own rights. Voids and refunds are logged with who did them and who approved them.
- **Backup:** daily and after every end of day, with copies to another folder, a NAS or S3 storage if you wish.
- **Languages:** Turkish, English and German. Tax rules for Türkiye and Germany.

## Comparison

<picture>
<source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="docs/images/en/comparison-narrow-dark.webp">
<source media="(max-width: 600px)" srcset="docs/images/en/comparison-narrow.webp">
<source media="(prefers-color-scheme: dark)" srcset="docs/images/en/comparison-dark.webp">
<img src="docs/images/en/comparison.webp" alt="Comparison of ubiPos with SambaPOS V5 Pro, Adisyo, Loyverse, Odoo Restaurant and orderbird PRO. ubiPos costs nothing, is open source and includes kitchen display, QR menu, stock, reservations and caller ID; the full table is below." width="100%">
</picture>

<details>
<summary>The same as a table, with notes and sources</summary>

As of 28 December 2026, from the vendors' own pages.

| | ubiPos | SambaPOS V5 Pro | Adisyo | Loyverse | Odoo Restaurant | orderbird PRO |
|---|---|---|---|---|---|---|
| Price | **€0** | $339 once | from ₺1,250 a month | free, add-ons from $5 a month | one app free, then by plan | from €99.90 a month ¹ |
| Open source | **yes, AGPL-3.0** | no | no | no | Community edition | no |
| Where it runs | **your own computer**: Windows, Linux, Mac; devices by browser | your own Windows computer | cloud | iPhone, iPad, Android | cloud or your own server, by browser | iPad |
| Without internet | **yes, everything on your network** ² | yes | taking orders, synced later | sales, synced later | yes, synced later | – |
| Floor plan | yes | yes | yes | – | yes | – |
| Kitchen display | **included** | $69 a year per device | from the Standard plan | included | yes | €29.90 a month per screen |
| QR menu | **included, 12 themes** | separate product | +₺546 a month | – | self-ordering by phone | ordering, €39.90 a month |
| Stock | included, with recipes | yes, with costs | from the Standard plan, with recipes | basic, advanced $25 a month | yes | – |
| Reservations | included | – | – | – | yes | €59.90 a month |
| Caller ID | included | included | yes, device sold separately | – | – | – |
| Germany: TSE | fiskaly, Epson ³ | separate, price on request | – | – | fiskaly | included |
| Türkiye: fiscal device | Hugin ³ | Ingenico, $199 a year | +₺565 a month | – | – | – |

– : not stated on the pages listed. ¹ 12-month term with orderbird card payment. ² Email, push messages to locked phones, cloud backup and cloud TSE need internet. ³ Not yet tested with real devices, see [Limits](#limits). Prices as published; VAT may be added.

Sources: SambaPOS ([V5 Pro](https://sambapos.com/sambapos-v5-pro/), [KDS](https://sambapos.com/sambapos-kds/), [TSS](https://sambapos.com/regulation-tss-for-germany/), [Ingenico](https://sambapos.com/okc-for-ingenico-gmp3/)), Adisyo ([product](https://adisyo.com/), [prices](https://adisyo.com/adisyon-programi-pos-sistemi-fiyatlari)), Loyverse ([prices](https://loyverse.com/pricing), [restaurants](https://loyverse.com/restaurants-pos), [kitchen display](https://loyverse.com/kitchen-display-system)), Odoo ([restaurant](https://www.odoo.com/app/point-of-sale-restaurant), [features](https://www.odoo.com/app/point-of-sale-features), [editions](https://www.odoo.com/page/editions), [prices](https://www.odoo.com/pricing)), orderbird ([prices](https://www.orderbird.com/en/pricing), [kitchen monitor](https://www.orderbird.com/de/kuechenmonitor)). Something out of date? Please open an [issue](https://github.com/ubden/ubiPos/issues) and we will correct it.

</details>

**When another program fits better:** you need delivery platforms connected, several branches in one place, online payment, or a certified solution with a support contract from day one. Cloud services such as Adisyo and orderbird are made for that.

## Before you sell

- **Germany:** without a certified TSE the program stays in training mode and prints no real receipts. fiskaly SIGN DE v2 (contract needed) and Epson TSE are prepared, as are DSFinV-K 2.4 and the details for ELSTER. **Settings › Fiscal device** lists what is still missing before the first real sale and tries a test TSE with sample records. With a certified TSE a receipt is printed for every sale.
- **Türkiye:** the printed bill is not a fiscal document. Sales must go through a fiscal cash register, and connecting one requires a contract with its manufacturer.
- Tax and document rules here are a research summary, not legal advice. Ask your accountant before going live.

## Limits

- This is version 0.2.0. It has about 380 automated tests, and a full working day is played through in a real browser on Windows, Linux, Mac and Docker, but it has not run in a real restaurant yet.
- Printers, fiscal devices, TSE and caller ID boxes were tested with simulators, not with real devices. For the fiscal devices of Pavo, Token (Beko) and Ingenico the documents come with a contract; their connection is not written yet.
- On Linux and Mac, USB printers are reached through CUPS, and the CIDSHOW caller ID box works on Windows only.
- There are no delivery platforms, online payment, multiple branches, scales or label printers.

## Developers

Node 24.7 or newer and pnpm 12:

```sh
pnpm install
pnpm dev
node scripts/demo.ts DE
```

TypeScript throughout: Fastify, SQLite or PostgreSQL, React. Start with [CLAUDE.md](CLAUDE.md) for the rules and the folder layout and [docs/gelistirme.md](docs/gelistirme.md) for how it works (both in Turkish). Adding a language means translating one folder of JSON files. The [browser demo](demo/README.md) is built from the same code.

## The earlier ubiPos

Until 2019 this repository held a different program of the same name, a variant of SambaPOS 3. It is still in the branch [`master`](https://github.com/ubden/ubiPos/tree/master). Today's ubiPos was written from scratch and shares no code with it.

## Support

Ubden® · [support@ubden.com](mailto:support@ubden.com) · [www.ubden.com](https://www.ubden.com) · [Report a problem](https://github.com/ubden/ubiPos/issues)

## Licence and privacy

© 2026 Ubden®. [AGPL-3.0](LICENSE). If you change the program and let others use it over a network, you must offer them the source code of your version. Every installation offers its own source code under `/source.zip`. Ubden® receives no data from the program, see [Privacy](PRIVACY.md).

All screenshots show demo data; people and businesses are invented. The product pictures of the sample menu were made with AI.

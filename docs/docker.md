# Docker

**English** · [Türkçe](#türkçe) · [Deutsch](#deutsch)

One container runs the whole program. The image is `ghcr.io/ubden/ubipos`, for x64 and ARM (Raspberry Pi 4 and newer with a 64 bit system).

```sh
mkdir ubipos && cd ubipos
curl -fsSLO https://raw.githubusercontent.com/ubden/ubiPos/main/compose.yaml
curl -fsSLO https://raw.githubusercontent.com/ubden/ubiPos/main/compose.postgres.yaml
curl -fsSL https://raw.githubusercontent.com/ubden/ubiPos/main/.env.example -o .env
```

1. Open `.env` and write this computer's address in the local network after `LAN_ADDRESS`. Phones connect to it, and it is printed in the QR codes.
2. Start it: `docker compose up -d`
3. Open `http://<address>:4100` and set up right away. Until setup is finished, anyone on your network can start it.

Records are kept in the `data` volume. `docker compose down` keeps it, `docker compose down -v` **deletes your sales**.

## With PostgreSQL

SQLite is the default and faster for a single restaurant. Choose PostgreSQL if you already run a database server and want its tools and backups.

Write a long random password after `POSTGRES_PASSWORD` in `.env` (`openssl rand -hex 24`) and add this line, so that every command uses both files:

```sh
COMPOSE_FILE=compose.yaml:compose.postgres.yaml
```

On Windows, put a semicolon between the names. Then run `docker compose up -d` as above.

**Your own server:** version 14 or newer, database encoding UTF8. Leave out `compose.postgres.yaml` and set `UBIPOS_DATABASE_URL: postgres://user@server:5432/ubipos` and `PGPASSWORD` in the `environment` of the `ubipos` service. Only one ubiPos may use a database at a time.

Measured on the same computer with one year of data and 30 devices:

| | SQLite | PostgreSQL |
|---|---|---|
| Send an order | 15 ms | 23 ms |
| Take a payment | 35 ms | 48 ms |
| Closed table is free on the other screens | 41 ms | 56 ms |

Middle values. With 30 devices sending every half second without a pause, PostgreSQL was 3 to 5 times slower.

## Moving between SQLite and PostgreSQL

A backup is the same file in both. Download one under **Settings › Backup**, start ubiPos with the new, empty database, and choose the file on the first setup screen.

## Update

```sh
docker compose pull && docker compose up -d
```

**Settings › About** shows when there is a new version. A container cannot replace itself, so this command is yours to run. Do it after the end of day. To stay on one version, write `UBIPOS_VERSION=0.2.0` in `.env`.

## Printers and backup

- Network printers work as usual: add them by IP address.
- For a USB printer, share it with CUPS on the host and add `CUPS_SERVER: <address>` to the `environment` of the `ubipos` service.
- Copies of the backup go to a NAS or S3 storage, set under **Settings › Backup**. For a folder on the host, mount it into the container and enter the path inside the container.

## Türkçe

Programın tamamı tek kapsayıcıda çalışır. İmajın adı `ghcr.io/ubden/ubipos`; x64 ve ARM (64 bit sistemli Raspberry Pi 4 ve üstü) içindir.

```sh
mkdir ubipos && cd ubipos
curl -fsSLO https://raw.githubusercontent.com/ubden/ubiPos/main/compose.yaml
curl -fsSLO https://raw.githubusercontent.com/ubden/ubiPos/main/compose.postgres.yaml
curl -fsSL https://raw.githubusercontent.com/ubden/ubiPos/main/.env.example -o .env
```

1. `.env` dosyasını açıp `LAN_ADDRESS` karşısına bu bilgisayarın yerel ağdaki adresini yazın. Telefonlar bu adrese bağlanır, karekodlara da bu yazılır.
2. Başlatın: `docker compose up -d`
3. `http://<adres>:4100` sayfasını açıp kurulumu hemen tamamlayın. Kurulum bitene kadar ağınızdaki herkes başlatabilir.

Kayıtlar `data` biriminde durur. `docker compose down` onu silmez, `docker compose down -v` **satışlarınızı siler**.

### PostgreSQL ile

Varsayılan SQLite'tır ve tek işletmede daha hızlıdır. Zaten bir veritabanı sunucunuz varsa, onun araçlarını ve yedeğini kullanmak istiyorsanız PostgreSQL'i seçin.

`.env` dosyasında `POSTGRES_PASSWORD` karşısına uzun, rastgele bir parola yazın (`openssl rand -hex 24`) ve her komut iki dosyayı da kullansın diye şu satırı ekleyin:

```sh
COMPOSE_FILE=compose.yaml:compose.postgres.yaml
```

Windows'ta adların arasına noktalı virgül koyun. Sonra yine `docker compose up -d`.

**Kendi sunucunuz:** 14 veya üstü sürüm, UTF8 veritabanı. `compose.postgres.yaml` dosyasını kullanmayın; `ubipos` hizmetinin `environment` bölümüne `UBIPOS_DATABASE_URL: postgres://kullanici@sunucu:5432/ubipos` ve `PGPASSWORD` yazın. Bir veritabanını aynı anda yalnız bir ubiPos kullanabilir.

Aynı bilgisayarda, bir yıllık veri ve 30 cihazla ölçtük:

| | SQLite | PostgreSQL |
|---|---|---|
| Sipariş gönderme | 15 ms | 23 ms |
| Ödeme alma | 35 ms | 48 ms |
| Kapanan masanın diğer ekranlarda boşalması | 41 ms | 56 ms |

Ortanca değerlerdir. 30 cihaz durmadan yarım saniyede bir işlem yapınca PostgreSQL 3-5 kat yavaş kaldı.

### SQLite ile PostgreSQL arasında geçiş

Yedek dosyası ikisinde de aynıdır. **Ayarlar › Yedekleme** bölümünden bir yedek indirin, ubiPos'u yeni ve boş veritabanıyla başlatın, ilk kurulum ekranında bu dosyayı seçin.

### Güncelleme

```sh
docker compose pull && docker compose up -d
```

Yeni sürüm çıkınca **Ayarlar › Program hakkında** haber verir. Kapsayıcı kendini değiştiremez, bu komutu siz çalıştırırsınız; gün sonundan sonra yapın. Bir sürümde kalmak için `.env` dosyasına `UBIPOS_VERSION=0.2.0` yazın.

### Yazıcı ve yedek

- Ağ yazıcıları her zamanki gibi IP adresiyle eklenir.
- USB yazıcıyı ana bilgisayarda CUPS ile paylaşın ve `ubipos` hizmetinin `environment` bölümüne `CUPS_SERVER: <adres>` ekleyin.
- Yedeğin kopyası NAS'a veya S3 depolamaya **Ayarlar › Yedekleme** bölümünden gider. Ana bilgisayardaki bir klasör için onu kapsayıcıya bağlayın ve kapsayıcının içindeki yolu yazın.

## Deutsch

Das ganze Programm läuft in einem Container. Das Image heißt `ghcr.io/ubden/ubipos`, für x64 und ARM (Raspberry Pi 4 und neuer mit 64-Bit-System).

```sh
mkdir ubipos && cd ubipos
curl -fsSLO https://raw.githubusercontent.com/ubden/ubiPos/main/compose.yaml
curl -fsSLO https://raw.githubusercontent.com/ubden/ubiPos/main/compose.postgres.yaml
curl -fsSL https://raw.githubusercontent.com/ubden/ubiPos/main/.env.example -o .env
```

1. In `.env` hinter `LAN_ADDRESS` die Adresse dieses Computers im lokalen Netz eintragen. Telefone verbinden sich damit, und sie steht in den QR-Codes.
2. Starten: `docker compose up -d`
3. `http://<Adresse>:4100` öffnen und gleich einrichten. Bis dahin kann jeder in Ihrem Netz die Einrichtung beginnen.

Die Daten liegen im Volume `data`. `docker compose down` behält es, `docker compose down -v` **löscht Ihre Umsätze**.

### Mit PostgreSQL

Standard ist SQLite, für einen einzelnen Betrieb ist es schneller. PostgreSQL lohnt sich, wenn Sie bereits einen Datenbankserver betreiben und dessen Werkzeuge und Sicherung nutzen möchten.

In `.env` hinter `POSTGRES_PASSWORD` ein langes zufälliges Passwort eintragen (`openssl rand -hex 24`) und diese Zeile ergänzen, damit jeder Befehl beide Dateien verwendet:

```sh
COMPOSE_FILE=compose.yaml:compose.postgres.yaml
```

Unter Windows steht zwischen den Namen ein Semikolon. Danach wie oben `docker compose up -d`.

**Eigener Server:** Version 14 oder neuer, Datenbank in UTF8. Lassen Sie `compose.postgres.yaml` weg und setzen Sie im Abschnitt `environment` des Dienstes `ubipos` die Werte `UBIPOS_DATABASE_URL: postgres://benutzer@server:5432/ubipos` und `PGPASSWORD`. Eine Datenbank darf nur von einem ubiPos zugleich benutzt werden.

Gemessen auf demselben Computer mit den Daten eines Jahres und 30 Geräten:

| | SQLite | PostgreSQL |
|---|---|---|
| Bestellung senden | 15 ms | 23 ms |
| Zahlung annehmen | 35 ms | 48 ms |
| Abgerechneter Tisch ist auf den anderen Bildschirmen frei | 41 ms | 56 ms |

Mittlere Werte. Wenn 30 Geräte ohne Pause jede halbe Sekunde etwas senden, war PostgreSQL 3- bis 5-mal langsamer.

### Wechsel zwischen SQLite und PostgreSQL

Die Sicherung ist in beiden Fällen dieselbe Datei. Laden Sie unter **Einstellungen › Sicherung** eine herunter, starten Sie ubiPos mit der neuen, leeren Datenbank und wählen Sie die Datei im ersten Einrichtungsschritt.

### Aktualisieren

```sh
docker compose pull && docker compose up -d
```

**Einstellungen › Über das Programm** meldet neue Versionen. Ein Container kann sich nicht selbst ersetzen, diesen Befehl führen Sie aus, am besten nach dem Tagesabschluss. Um bei einer Version zu bleiben, schreiben Sie `UBIPOS_VERSION=0.2.0` in `.env`.

### Drucker und Sicherung

- Netzwerkdrucker werden wie gewohnt mit ihrer IP-Adresse angelegt.
- Einen USB-Drucker geben Sie auf dem Host über CUPS frei und ergänzen `CUPS_SERVER: <Adresse>` im Abschnitt `environment` des Dienstes `ubipos`.
- Kopien der Sicherung gehen auf ein NAS oder in einen S3-Speicher, einstellbar unter **Einstellungen › Sicherung**. Einen Ordner des Hosts binden Sie in den Container ein und geben den Pfad im Container an.

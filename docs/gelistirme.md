# Geliştirici notları

Kurallar ve klasör düzeni [CLAUDE.md](../CLAUDE.md) dosyasındadır; katkı vermeden önce okuyun.

## Başlama

Node 24.7 veya üstü ve pnpm 12 gerekir.

```
pnpm install
pnpm dev
node scripts/demo.ts TR
```

`http://localhost:5173` personel arayüzü, `http://localhost:5174` misafir menüsüdür. `demo.ts` boş sunucuyu deneme verisiyle kurar; deneme PIN'leri dosyanın başında yazar. İlk kurulumdaki "Demo verisiyle dene" seçeneği aynı işi yapar (`apps/server/src/modules/system/demo.ts`).

## Nasıl çalışır

- Tek sunucu süreci (Fastify) ve tek SQLite dosyası vardır; istenirse aynı kod PostgreSQL ile çalışır (`apps/server/src/db/pg`, sorgular SQLite yazımıyla yazılır ve orada çevrilir). Yazan her istek tek işlemde biter: kayıt, denetim, stok, yazdırma işi ve olay birlikte yazılır.
- Cihazlar küçük komutlar yollar. Her komutun kimliği vardır; bağlantı kopup yeniden gönderilirse ikinci kez işlenmez.
- İşlem bitince WebSocket ile konu adı yayımlanır (`orders`, `floor`…), ekranlar ilgili sorguyu tazeler. Masa planı doğrudan değişiklik olarak gider.
- Yazıcı kuyruğu, yedek alma, raporlar ve arayan numara kutusu ayrı süreç veya iş parçacığındadır; hiçbiri satışı bekletmez.
- Misafir menüsü ayrı kapıdadır (4180) ve personel uçlarını hiç tanımaz.

| Kapı | Ne için |
|---|---|
| 4100 | personel arayüzü ve API |
| 4143 | aynısı, yerel sertifikayla |
| 4180 | misafir menüsü |
| 4181 | misafir menüsü önizlemesi, yerel sertifikayla |

## Yeni dil

1. `packages/i18n/src/index.ts` içindeki `LANGUAGES` listesine ekleyin.
2. `packages/i18n/locales/tr` klasörünü yeni kodla kopyalayıp çevirin.
3. `pnpm i18n:check` eksikleri gösterir.

## Yeni ülke

`packages/core/src/country.ts` içindeki `COUNTRIES` tablosuna profil ekleyin: para birimi, saat dilimi, tarihli vergi oranları, belge adları, yasaklar. Kodun başka yerinde ülke sorgulanmaz.

## Yeni yazarkasa veya arayan numara kaynağı

- Yazarkasa ve TSE: `apps/server/src/integrations/fiscal/` içindeki ortak arayüzü uygulayan bir dosya.
- Arayan numara: `apps/server/src/integrations/callerid/` içinde `start/stop/health` uygulayan bir kaynak.

## Tarayıcı demosu ve README görüntüleri

- `demo/` GitHub Pages'teki demodur: gerçek sunucu tarayıcıda çalışır. Ayrıntı: [demo/README.md](../demo/README.md).
- `node e2e/readme.ts` README görüntülerini, kapağı ve telefon kurulumunda görünen ekranları (`apps/web/public/shots`) üç dilde yeniden üretir (önce `pnpm build`).
- `node e2e/picture.ts` karşılaştırma görselini çizer. README'deki tablo değişirse dosyadaki `ROWS` da değişir.
- README üç dildedir: `README.md` (İngilizce), `README.tr.md`, `README.de.md`. Biri değişince üçü de güncellenir.

## Denetim

```
pnpm exec biome check .
pnpm typecheck
pnpm test
pnpm i18n:check
pnpm e2e
```

Sunucu testlerini PostgreSQL ile çalıştırmak için boş bir sunucunun adresini verin: `UBIPOS_TEST_POSTGRES=postgres://…  pnpm exec vitest run apps/server`. Her test dosyası kendi şemasını açar ve siler.

## Paketler

`node scripts/build.ts` çalıştığı sistemin paketini `installer/output` altına koyar: Windows'ta kurulum dosyası, Linux ve Mac'te `.tar.gz` ve `install.sh`. Docker imajı aynı betiği `--docker` ile kullanır. Lisansı AGPL ile bağdaşmayan bir paket eklenirse derleme durur. Çalışan sürümün kaynağı `/source.zip`, bileşen lisansları `/licenses.txt` adresinden indirilir. Winget, Microsoft Store ve sürüm yayımlama: [yayin.md](yayin.md).

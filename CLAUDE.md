# ubiPos geliştirme kuralları

Kafe/restoran adisyon programı. Bir bilgisayar (Windows, Linux, Mac veya Docker) sunucudur; kasa, garson telefonu, mutfak ekranı tarayıcıyla bağlanır. İnternet gerekmez. Lisans AGPL-3.0. Kod adları İngilizce, yorumlar ve commit mesajları Türkçe.

## Klasörler
- `packages/core` saf hesap (para, vergi, hesap bölme, iş günü, durum geçişleri). Yan etkisiz, testli.
- `packages/contracts` zod şemaları ve ekran görünüm tipleri (`zXxx`, `XxxView`), yetkiler, olaylar.
- `packages/i18n/locales/{tr,en,de}/<ns>.json` çeviriler.
- `apps/server/src/modules/<alan>/{schema,service,routes}.ts`, `integrations/{printing,fiscal,callerid,push}`, `kernel` çekirdek, `guest-server.ts` misafir kapısı.
- `demo/` programın tamamını tarayıcıda çalıştıran GitHub Pages demosu (`demo/README.md`). Yeni bir Node modülü veya paket kullanan sunucu kodu `demo/src/node/` karşılığını da ister.
- `apps/web/src/features/<alan>/` personel ekranları, `ui/` bileşenler, `lib/` ortak işler, `shell/` kabuk. `apps/menu` misafir menüsü.

## Bozulmaz kurallar
1. Para tam sayıdır (kuruş/cent). Miktar binde bir (1 adet = 1000). Oran on binde bir (%10 = 1000). Ondalık sayı ile para hesabı yapılmaz.
2. Bir komut = bir veritabanı işlemi: kayıt, `ctx.audit(...)`, stok, yazdırma işi ve `ctx.emit(...)` birlikte.
3. Mutfağa giden satır, kapanan hesap ve gün sonu değişmez; düzeltme ayrı kayıttır.
4. Ülke kuralı yalnız `packages/core/src/country.ts` profilindedir (`COUNTRIES[...]`), koda `if (country === 'TR')` yazılmaz.
5. Ekranda görünen her metin üç dilde çeviridir. Sunucu hatası `AppError('KOD')` ve `errors.json` karşılığıdır.
6. GPL/AGPL projelerden kod kopyalanmaz. Yeni bağımlılık eklemeden önce var olanla yapılabiliyor mu bak; eklenenin lisansı AGPL ile uyumlu olmalı.

## Sunucu
- Uçlar `Router` ile yazılır: `r.get(url, guard, handler)`, `r.post|put|patch|delete(url, guard, zod, handler)`. Komutlar **eşzamanlıdır** ve kendiliğinden tek işlemde çalışır; `x-command-id` ile iki kez işlenmez. Aynı anda gelenler `kernel/commands.ts` içinde tek diske yazmada toplanır (her biri ayrı kayıt noktası); `r.action` içinde aynısı `await app.commands.run(ctx, fn)`. Dış cihaz bekleyen iş için `r.action('POST'|'PUT', …)`; işlemi `ctx.tx(() => …)` ile kendin açarsın.
- Guard: `{ perm: 'stock.manage' }`, `{ anyPerm: [...] }`, `{ auth: 'user'|'device'|'none' }`. İşlem içinde `ctx.require('…')`; yetki yoksa ekran yönetici PIN'i sorar (`APPROVABLE`).
- Yeni kayıtların kimliğini istemci üretir (`newId()`), sunucu `PUT /x/:id` ile ekler/günceller. Silme yerine `archivedAt`.
- `ctx.emit('konu', id?)` ekranları tazeler; anlık veri gerekiyorsa `{ type, data }` eklenir. İşlem sonrası iş: `ctx.after(fn)`. İstek dışı işler: `new Ctx(app).run(() => …)`.
- Ayarlar: `app.settings.get/set`, tipler `kernel/settings.ts`. İş günü: `ctx.businessDate`. Boşluksuz sayaç: `ctx.next('anahtar')`.
- Kayıtlar SQLite'ta veya (`UBIPOS_DATABASE_URL`) PostgreSQL'dedir. Sorguyu SQLite yazımıyla yaz; `db/pg/translate.ts` çevirir, karşılığı olmayan işlevi oraya ekle. PostgreSQL denemesi: `UBIPOS_TEST_POSTGRES=postgres://… pnpm exec vitest run apps/server`.
- Drizzle, `sql` içindeki alt sorguda tablo adını düşürür: `customers.id` gibi elle yaz.
- Şema değişirse `bash scripts/reset-migrations.sh` (ilk sürüme kadar tek göç). `0001_guards.sql` elle yazılmıştır.
- TypeScript dosyaları doğrudan Node ile çalışır: `enum`, parametre özelliği, `namespace` yok; import yolları `.ts` uzantılı.

## Arayüz
- Bileşenler `ui/index.ts`'ten: Button, IconButton, Segmented, Chip, Modal (`side`, `bare`, `size`, `footer`), confirm, ReasonModal, Field, Input, Textarea, Select, MoneyInput, NumberInput, Switch, Checkbox, ColorPicker, SearchInput, ImagePicker, Badge, Card, Empty, Notice, PageHeader, Page, DataTable, Avatar, MoneyPad, PinPad. Yeni genel bileşen gerekiyorsa buraya eklenir.
- Veri: `useQuery({ queryKey: ['konu', …], queryFn: () => api.get(…) })`; anahtarın ilk parçası olay konusudur, böylece kendiliğinden tazelenir. Yazma: `useCommand(fn, { onDone, refresh })`; hata mesajını kendisi gösterir.
- Biçim: `useFormat()` (`money, plain, short, qty, percent, time, date, dateTime, day, elapsed`). Yetki: `useCan('…')`. Çeviri: `useTranslation('ns')`, başka alan `t('common:save')`.
- Yerel ağda sayfa `http://` ile açılır: `crypto.randomUUID`, pano, bildirim **yoktur**; kimlik için `newId()`.
- Renkler yalnız değişkenlerden (`bg-card, bg-sunk, text-muted, border-line, primary, teal, amber, coral, green` ve `-soft/-text`); koyu tema kendiliğinden çalışır. Sayılar `num` sınıfıyla. Yarıçap `rounded-ctl`, `rounded-card`.
- Dokunma alanı en az 44 px. Riskli olmayan işte onay sorma, "Geri al" sun. Her ekranın boş, yükleniyor ve hata hâli vardır. 375 px genişlikte de tam çalışır.
- Marka adı, iletişim ve telif satırı yalnız `packages/core/src/brand.ts` içindedir (`BRAND`, ekranda `PoweredBy`); kurulum dosyasındaki karşılığı `installer/ubipos.iss` ve `installer/service/Server.cs`.
- Tek seferde tek ana düğme (`tone="primary"`). Süs yok: geçiş rengi, parıltı, kenar şeridi, ortalanmış tanıtım bloğu, gereksiz simge ve açıklama eklenmez. Kısa, günlük dil; "Lütfen", ünlem ve teknik terim yok; hata metni ne yapılacağını söyler.

## Çeviri ekleme
`node scripts/i18n-add.ts` standart girdiden `{ ns: { anahtar: ['tr', 'en', 'de'] } }` okur. Çoğul: `x_one`, `x_other` ve `{{count}}`. Yeni `ns` dosyası eklenince web sunucusunu yeniden başlat. Denetim: `pnpm i18n:check`.

## Çalıştırma ve denetim
- `pnpm dev`; ayrı kopya için `UBIPOS_PORT`, `UBIPOS_GUEST_PORT`, `UBIPOS_HTTPS_PORT`, `UBIPOS_WEB_PORT` ver (veri `data/` klasöründedir, her çalışma kopyasının kendi verisi olur). `node scripts/demo.ts [TR|DE] http://localhost:<UBIPOS_PORT>` deneme verisi kurar.
- `node e2e/shot.ts <yol> <çıktı.png> --size 375x812 --dark --lang de --do "click:…; fill:…=…"` ekran görüntüsü alır (yolu baştaki `/` olmadan yaz).
- Bitmeden önce: `pnpm --filter <paket> exec tsc -p tsconfig.json`, `pnpm exec biome check .`, `pnpm exec vitest run`, `pnpm i18n:check`.
- `node scripts/build.ts` çalıştığı sistemin paketini üretir (`installer/output`: Windows `.exe`, Linux/Mac `.tar.gz`; `--docker` imajın içi). Ana sürecin yanında açılan sunucu dosyalarının adı `*-worker.ts` veya `*-child.ts` ile biter ki pakete girsin; paketli hâlde yanındaki `.js` aranır. `node e2e/pwa.ts [--push]` güvenli bağlantıyı, telefona kurulabilirliği ve önceden inen ekranları dener. `node e2e/bundle.ts` paketi kurmadan dener. Kurulumdan önce kaydet: pakete giren `source.zip` son git kaydındandır.
- Kurulu hizmet: `UBIPOS_SERVICE=ubiPos pnpm --filter @ubipos/e2e exec playwright test`, sonra `node e2e/installed.ts [kurulum.exe]` (yönetici olarak, yalnız deneme kurulumunda). Hizmet `NT SERVICE\ubiPos` hesabıyla çalışır; kişinin klasörlerini ve ağ parolalarını görmez.
- `e2e/unix.ts` (Linux/Mac kurulumu), `e2e/update.ts` (kendini güncelleme, bozuk sürümden dönme) ve `e2e/service.ts` (hizmeti açıp kapatma) yalnız GitHub'ın geçici makinesinde çalıştırılır: `gh workflow run release.yml -f only=unix`.
- `node e2e/pages.ts [klasör]` tarayıcı demosunu dener (önce `pnpm --filter @ubipos/demo run bake`, `… run build`). `node e2e/readme.ts` README görüntülerini, `node e2e/picture.ts` karşılaştırma görselini üretir (tabloyla birlikte değişir). README üç dildedir, birlikte güncellenir.
- Yayın: `docs/yayin.md`. `scripts/winget.ts` ve `scripts/store.ts` winget bildirimlerini ve Microsoft Store paketini yazar; `e2e/setup.ts` ve `e2e/store.ts` onları yalnız GitHub'ın geçici makinesinde kurup dener.
- Demo işletmesi `apps/server/src/modules/system/demo.ts` ile kurulur; yeni alan eklenince demo verisine de örnek ekle. Ürün görselleri `apps/server/assets/samples/`.
- Depo: `github.com/ubden/ubiPos` (herkese açık). Yalnız istenince gönder; kişisel veri, parola ve yerel yol girmesin.

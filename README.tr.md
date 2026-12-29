# ubiPos: Top #1 açık kaynak kafe ve restoran adisyon programı

[English](README.md) | **Türkçe** | [Deutsch](README.de.md)

<img src="docs/images/tr/hero.webp" alt="Windows, Linux ve Mac için ubiPos: kasa bilgisayarında masa planı, garson telefonunda sipariş ekranı" width="100%">

[![Canlı demo](https://img.shields.io/badge/canl%C4%B1_demo-a%C3%A7-e07a00)](https://ubden.github.io/ubiPos/?lang=tr)
[![Sürüm](https://img.shields.io/github/v/release/ubden/ubiPos?label=s%C3%BCr%C3%BCm&color=1b4aa8)](https://github.com/ubden/ubiPos/releases/latest)
[![Denetim](https://github.com/ubden/ubiPos/actions/workflows/check.yml/badge.svg)](https://github.com/ubden/ubiPos/actions/workflows/check.yml)
[![AGPL-3.0](https://img.shields.io/badge/lisans-AGPL--3.0-1b4aa8)](LICENSE)
[![Powered by Ubden®](https://img.shields.io/badge/powered%20by-Ubden%C2%AE-17325c)](https://www.ubden.com)

**Masa, sipariş, mutfak, kasa, QR menü, paket servis, rezervasyon, stok ve raporlar tek programda.** Kasadaki bilgisayarda çalışır; Windows, Linux veya Mac olabilir. Telefon, tablet ve mutfak ekranı kendi Wi-Fi ağınızdan tarayıcıyla bağlanır. Hesap açmak, abonelik ve bulut yoktur: internet kesilince servis durmaz, satış kayıtları işletmenizde kalır.

### [Tarayıcınızda deneyin](https://ubden.github.io/ubiPos/?lang=tr)

Kurulum ve üyelik gerekmez. Programın kendisi, uydurma bir lokantayla tarayıcınızın içinde çalışır. Garson telefonunu ve mutfak ekranını yan yana açıp sipariş gönderin. Yazdıklarınız tarayıcınızdan çıkmaz.

[Kurulum](#kurulum) · [Özellikler](#özellikler) · [Karşılaştırma](#karşılaştırma) · [Satıştan önce](#satışa-başlamadan-önce) · [Sınırlar](#sınırlar) · [Geliştiriciler](#geliştiriciler)

## Neden ubiPos

- **Her şey canlıdır.** Kasada kapanan masa bütün telefonlarda aynı anda boşalır, sayfa yenilenmez. 30 cihaz ve bir yıllık kayıtla bir sipariş, deneme bilgisayarımızda yaklaşık 20 ms sürdü.
- **Sipariş kaybolmaz.** Telefon Wi-Fi'dan koparsa sipariş telefonda bekler ve bir kez gider. Yazıcıda kâğıt biterse fiş bekler, sonra basılır.
- **Az dokunuş.** Bir dokunuş masayı açar, bir dokunuş ürünü ekler. Porsiyon, seçenek ve not için ürüne basılı tutun.
- **Kendini günceller.** Yeni sürüm bu sayfadan gelir. Açık masa yokken, önce yedek alınarak kurulur; yeni sürüm açılmazsa eskisine dönülür.
- **Ek modül ücreti yok.** QR menü, mutfak ekranı, paket servis, stok ve raporlar cihaz sınırı olmadan içindedir.
- **Açık kaynak.** Kodu AGPL-3.0 ile inceleyebilir, değiştirebilir ve paylaşabilirsiniz.

## Kurulum

**1. Kasa bilgisayarına kurun:**

| Sistem | Nasıl | Sürüm |
|---|---|---|
| **Windows** 10, 11 | [Son sürümden](https://github.com/ubden/ubiPos/releases/latest) `ubiPos-Setup-….exe` dosyasını çalıştırın. Henüz imzalı olmadığından Windows mavi bir uyarı gösterebilir: **Ek bilgi › Yine de çalıştır**. | 0.1.0'dan beri |
| **Linux**, systemd'li, x64 veya ARM | `curl -fsSLO https://github.com/ubden/ubiPos/releases/latest/download/install.sh && sudo sh install.sh` | 0.2.0'dan beri |
| **Mac**, Apple veya Intel işlemcili | Terminal'de aynı komut | 0.2.0'dan beri |
| **Docker** | `docker compose up -d`, PostgreSQL ile de: [docs/docker.md](docs/docker.md#türkçe) | 0.2.0'dan beri |

**2. Başlayın.** `http://localhost:4100` adresini açın (Windows'ta kendiliğinden açılır). **Baştan kurun** veya önce **demo verisiyle deneyin**.

**3. Cihazları bağlayın.** **Ayarlar › Cihazlar** bölümündeki QR kodu garson telefonlarına ve mutfak ekranına okutun. Telefon, ubiPos'u ana ekrana uygulama olarak nasıl ekleyeceğinizi gösterir.

- Her satış anında diske yazıldığı için SSD önerilir. 4 GB bellek yeterlidir.
- Program hizmet olarak çalışır ve bilgisayarla birlikte açılır. Kaldırınca kayıtlarınız silinmez: `C:\ProgramData\ubiPos`, `/var/lib/ubipos` veya `/Library/Application Support/ubiPos`.
- 0.2.0'dan sonraki sürümler kendiliğinden kurulur. **Ayarlar › Program hakkında** bölümünden kapatabilir veya tek dokunuşla güncelleyebilirsiniz.
- Kayıtlar tek bir SQLite dosyasındadır. Kendi veritabanı sunucunuzu isterseniz PostgreSQL 14 ve üstü de çalışır.
- Winget ve Microsoft Store paketleri hazır, ama henüz oralarda yayında değil.

Demo verisinde görselli menü, masalar, kişiler, stok ve 45 günlük satış vardır. Fişlerin üstünde DEMO yazar. Kendi kurulumunuza istediğiniz an geçersiniz.

Ayrıntılar: [Kullanım kılavuzu](docs/tr/kullanim.md) · [Kurulum ve bakım](docs/tr/kurulum.md) · [Mali konular](docs/tr/mali.md) · [Gerçek cihaz kontrol listesi](docs/tr/cihaz-kontrol.md)

## Özellikler

<table>
<tr>
<td width="50%"><img src="docs/images/tr/order.webp" alt="Görselli ürün düğmeleri ve açık adisyonla sipariş ekranı"><br><b>Sipariş</b><br>Sürükle-bırak masa planı, görselli ürün düğmeleri, porsiyon, seçenek, not ve servis sırası. Masa taşıma, birleştirme, ayırma. Tezgâh için hızlı satış.</td>
<td width="50%"><img src="docs/images/tr/kitchen.webp" alt="Bekleme süresine göre renklenen mutfak ekranı"><br><b>Mutfak</b><br>Sipariş istasyonlara ekranda veya fiş olarak dağılır. Renkler bekleme süresini gösterir, "Hazır" garsonun telefonuna düşer.</td>
</tr>
<tr>
<td><img src="docs/images/tr/payment.webp" alt="Dört kişiye bölünen hesap"><br><b>Kasa</b><br>Kişiye, ürüne veya tutara göre bölme, karışık ödeme. İndirim, ikram, iade, bahşiş, cari hesap ve adım adım gün sonu.</td>
<td><img src="docs/images/tr/delivery.webp" alt="Paket servis ekranı ve arayan müşteri penceresi"><br><b>Paket servis ve arayan numara</b><br>Telefon çalınca ad, adres ve son sipariş ekrana gelir. USB kutu, Fritz!Box, IP santral ve Android telefonla çalışır.</td>
</tr>
<tr>
<td><img src="docs/images/tr/reservations.webp" alt="Masalara göre rezervasyon çizelgesi"><br><b>Rezervasyon</b><br>Saat, kişi sayısı ve ad yeter; uygun masayı program önerir. Kaydı çizelgede sürükleyin. Bekleme listesi vardır.</td>
<td><img src="docs/images/tr/reports.webp" alt="Ciro grafiğiyle rapor ekranı"><br><b>Raporlar</b><br>Satış, ürün, yoğun saat, personel, vergi, kârlılık ve stok. Excel veya PDF olarak indirin.</td>
</tr>
<tr>
<td colspan="2"><img src="docs/images/tr/qr-menu.webp" alt="QR menünün on iki temasından dördü"><br><b>QR menü</b><br>12 tema, logonuz ve renginiz, çok dilli görselli menü ve alerjenler. Misafir masadan sipariş verir, garson çağırır, hesap ister. Sipariş siz onaylayınca mutfağa gider.</td>
</tr>
<tr>
<td colspan="2"><img src="docs/images/tr/receipt.webp" alt="Canlı önizlemeli fiş ayarları"><br><b>Fiş ve mutfak çıktısı</b><br>Satırları açıp kapatın, sürükleyin, boyutunu değiştirin, kendi yazınızı ekleyin. Önizleme yazıcıdan çıkanın aynısıdır.</td>
</tr>
</table>

Ayrıca:

- **Stok ve reçete:** birden çok depo, alış, sayım, fire ve maliyet. Sipariş mutfağa gidince malzeme kendiliğinden düşer.
- **Kurallar:** tek dokunuşla açılan hazır otomasyonlar. Örnek: "Sipariş mutfakta 20 dakikayı geçerse haber ver", "17.00–19.00 arasında içecekler %20 indirimli".
- **Yetki ve PIN:** herkesin yetkisi ayrıdır. İptal ve iadelerde kimin yaptığı ve kimin onayladığı kayıtlıdır.
- **Yedek:** her gün ve her gün sonundan sonra; isterseniz başka klasöre, NAS'a veya S3 depolamaya kopya.
- **Diller:** Türkçe, İngilizce ve Almanca. Türkiye ve Almanya vergi kuralları.

## Karşılaştırma

<picture>
<source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="docs/images/tr/comparison-narrow-dark.webp">
<source media="(max-width: 600px)" srcset="docs/images/tr/comparison-narrow.webp">
<source media="(prefers-color-scheme: dark)" srcset="docs/images/tr/comparison-dark.webp">
<img src="docs/images/tr/comparison.webp" alt="ubiPos ile SambaPOS V5 Pro, Adisyo, Loyverse, Odoo Restaurant ve orderbird PRO karşılaştırması. ubiPos ücretsiz ve açık kaynaktır; mutfak ekranı, QR menü, stok, rezervasyon ve arayan numara içindedir. Tamamı aşağıdaki tablodadır." width="100%">
</picture>

<details>
<summary>Aynısı tablo olarak, notlar ve kaynaklarla</summary>

28 Aralık 2026 itibarıyla, firmaların kendi sayfalarına göre.

| | ubiPos | SambaPOS V5 Pro | Adisyo | Loyverse | Odoo Restaurant | orderbird PRO |
|---|---|---|---|---|---|---|
| Fiyat | **0 ₺** | bir kez 339 $ | ayda 1.250 ₺'den | ücretsiz, ekler ayda 5 $'dan | tek uygulama ücretsiz, sonrası pakete göre | ayda 99,90 €'dan ¹ |
| Açık kaynak | **evet, AGPL-3.0** | hayır | hayır | hayır | Community sürümü | hayır |
| Nerede çalışır | **kendi bilgisayarınızda**: Windows, Linux, Mac; cihazlar tarayıcıyla | kendi Windows bilgisayarınızda | bulutta | iPhone, iPad, Android | bulutta veya kendi sunucunuzda, tarayıcıyla | iPad |
| İnternetsiz | **evet, ağınızdaki her şey** ² | evet | sipariş alınır, sonra eşitlenir | satış yapılır, sonra eşitlenir | evet, sonra eşitlenir | – |
| Masa planı | var | var | var | – | var | – |
| Mutfak ekranı | **içinde** | cihaz başına yılda 69 $ | Standart paketten itibaren | içinde | var | ekran başına ayda 29,90 € |
| QR menü | **içinde, 12 tema** | ayrı ürün | ayda +546 ₺ | – | telefondan sipariş | sipariş, ayda 39,90 € |
| Stok | içinde, reçeteli | var, maliyetli | Standart paketten itibaren, reçeteli | temel; gelişmişi ayda 25 $ | var | – |
| Rezervasyon | içinde | – | – | – | var | ayda 59,90 € |
| Arayan numara | içinde | içinde | var, cihazı ayrıca satılır | – | – | – |
| Türkiye: yazarkasa | Hugin ³ | Ingenico, yılda 199 $ | ayda +565 ₺ | – | – | – |
| Almanya: TSE | fiskaly, Epson ³ | ayrı, fiyatı sorulur | – | – | fiskaly | içinde |

– : belirtilen sayfalarda yazmıyor. ¹ 12 ay taahhüt ve orderbird kart ödemesiyle. ² E-posta, kilitli telefona bildirim, bulut yedeği ve bulut TSE internet ister. ³ Gerçek cihazla henüz denenmedi, bkz. [Sınırlar](#sınırlar). Fiyatlar yayımlandığı gibidir; KDV eklenebilir.

Kaynaklar: SambaPOS ([V5 Pro](https://sambapos.com/sambapos-v5-pro/), [KDS](https://sambapos.com/sambapos-kds/), [TSS](https://sambapos.com/regulation-tss-for-germany/), [Ingenico](https://sambapos.com/okc-for-ingenico-gmp3/)), Adisyo ([ürün](https://adisyo.com/), [fiyatlar](https://adisyo.com/adisyon-programi-pos-sistemi-fiyatlari)), Loyverse ([fiyatlar](https://loyverse.com/pricing), [restoran](https://loyverse.com/restaurants-pos), [mutfak ekranı](https://loyverse.com/kitchen-display-system)), Odoo ([restoran](https://www.odoo.com/app/point-of-sale-restaurant), [özellikler](https://www.odoo.com/app/point-of-sale-features), [sürümler](https://www.odoo.com/page/editions), [fiyatlar](https://www.odoo.com/pricing)), orderbird ([fiyatlar](https://www.orderbird.com/en/pricing), [mutfak ekranı](https://www.orderbird.com/de/kuechenmonitor)). Eskiyen bir bilgi görürseniz [bildirin](https://github.com/ubden/ubiPos/issues), düzeltelim.

</details>

**Başka bir program ne zaman daha uygun:** Yemeksepeti gibi platform bağlantıları, tek yerden çok şube, online ödeme veya ilk günden yazarkasa bağlantılı ve destek sözleşmeli bir çözüm istiyorsanız. Adisyo gibi bulut hizmetleri bunun için yapılmıştır.

## Satışa başlamadan önce

- **Türkiye:** programın verdiği fiş mali belge değildir. Satış yazarkasadan geçmelidir; yazarkasa bağlantısı üreticinin sözleşmesini gerektirir. Ayrıntı: [Mali konular](docs/tr/mali.md).
- **Almanya:** sertifikalı bir TSE tanımlanana kadar program eğitim modunda kalır ve gerçek fiş basmaz. **Ayarlar › Mali cihaz** ilk gerçek satıştan önceki eksikleri gösterir, deneme TSE'sini örnek kayıtlarla sınar. Sertifikalı TSE ile her satışta fiş basılır.
- Vergi ve belge kuralları araştırma özetidir, hukuki görüş değildir. Kullanmadan önce mali müşavirinize danışın.

## Sınırlar

- Sürüm 0.3.0'dır. Yaklaşık 380 otomatik testi vardır; bütün bir iş günü Windows, Linux, Mac ve Docker'da gerçek tarayıcıyla denenir, ama henüz gerçek bir işletmede çalışmadı.
- Yazıcı, yazarkasa, TSE ve arayan numara kutuları gerçek cihazla değil benzetimle denendi. Pavo, Token (Beko) ve Ingenico belgeleri sözleşmeyle verildiği için bu bağlantılar henüz yazılmadı.
- Linux ve Mac'te USB yazıcılar CUPS üzerinden çalışır; CIDSHOW arayan numara kutusu yalnız Windows'ta desteklenir.
- Yemek platformları, online ödeme, çoklu şube, terazi ve etiket yazıcısı yoktur.

## Geliştiriciler

Node 24.7 veya üstü ve pnpm 12:

```sh
pnpm install
pnpm dev
node scripts/demo.ts TR
```

Tamamı TypeScript: Fastify, SQLite veya PostgreSQL, React. Kurallar ve klasör düzeni [CLAUDE.md](CLAUDE.md), çalışma biçimi [docs/gelistirme.md](docs/gelistirme.md) dosyasındadır. Yeni dil eklemek için bir klasör JSON dosyasını çevirmek yeter. [Tarayıcı demosu](demo/README.md) aynı koddan üretilir.

## Önceki ubiPos

Bu depoda 2019'a kadar aynı adla başka bir program, SambaPOS 3'ün bir uyarlaması vardı. [`master`](https://github.com/ubden/ubiPos/tree/master) dalında duruyor. Bugünkü ubiPos sıfırdan yazıldı, onunla ortak kodu yoktur.

## Destek

Ubden® · [support@ubden.com](mailto:support@ubden.com) · [www.ubden.com](https://www.ubden.com) · [Sorun bildirin](https://github.com/ubden/ubiPos/issues)

## Lisans ve gizlilik

© 2026 Ubden®. [AGPL-3.0](LICENSE). Programı değiştirip ağ üzerinden başkalarına kullandırıyorsanız kendi sürümünüzün kaynağını da sunmanız gerekir. Her kurulum kendi kaynağını `/source.zip` adresinde verir. Ubden® programdan hiçbir veri almaz, bkz. [Gizlilik](PRIVACY.md#türkçe).

Ekran görüntülerinin hepsi demo verisidir; kişiler ve işletmeler uydurmadır. Örnek menünün ürün görselleri yapay zekâyla üretildi.

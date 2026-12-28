# Kurulum ve bakım

## Gerekenler

- Şunlardan biri; en az 4 GB bellek:
  - Windows 10 (1809 ve sonrası) veya Windows 11, 64 bit
  - systemd kullanan bir Linux, x64 veya ARM64
  - Mac, Apple veya Intel işlemcili
- **SSD disk.** Her satış elektrik kesintisine karşı anında diske yazılır; yavaş diskte ekran bekler.
- Telefon, tablet ve yazıcılarla aynı yerel ağ. Modem ayarından bu bilgisayara sabit adres verin.
- Mümkünse bilgisayar, modem ve yazarkasa için kesintisiz güç kaynağı

## İlk kurulum

Linux ve Mac için [aşağıya](#linux-ve-mac), Docker için [docker.md](../docker.md#türkçe) sayfasına bakın.

1. `ubiPos-Setup-….exe` dosyasını çalıştırın. Kurulum şunları yapar:
   - programı `C:\Program Files\ubiPos` klasörüne koyar,
   - "ubiPos" adlı Windows hizmetini açar; bilgisayar açılınca kimse giriş yapmasa da program çalışır,
   - güvenlik duvarında 4100, 4143, 4180 ve 4181 numaralı kapıları yalnız yerel ağa açar,
   - kayıtları `C:\ProgramData\ubiPos` klasöründe tutar; bu klasörü yalnız yönetici ve hizmet açabilir.
2. Açılan pencerede kurulum adımlarını tamamlayın. İlk kurulum yalnız bu bilgisayardan yapılabilir. "Nasıl başlayalım?" adımında iki yol vardır:
   - **Baştan kur:** işletme adı, masalar, menü ve yazıcı birkaç adımda girilir.
   - **Demo verisiyle dene:** görselli menü, masalar, kişiler, stok ve 45 günlük satışla hazır bir işletme açılır. Fişlerin üstünde DEMO yazar. Bitince üstteki şeritten kendi kurulumunuza geçersiniz; demo kayıtları silinir.
3. **Ayarlar › Yazıcılar** bölümünden deneme fişi basın.
4. **Ayarlar › Cihazlar** bölümünde "Cihaz ekle"ye basıp QR kodu telefon veya mutfak ekranına okutun.

### Linux ve Mac

```sh
curl -fsSLO https://github.com/ubden/ubiPos/releases/latest/download/install.sh
sudo sh install.sh
```

Betik bu bilgisayara uygun paketi indirir, özetini denetler ve programı hizmet olarak kurar. İnternetsiz bilgisayarda [sürüm sayfasındaki](https://github.com/ubden/ubiPos/releases/latest) `.tar.gz` dosyasını açıp klasörün içinde `sudo ./install.sh` çalıştırın.

| | Linux | Mac |
|---|---|---|
| Program | `/opt/ubipos` | `/opt/ubipos` |
| Kayıtlar | `/var/lib/ubipos` | `/Library/Application Support/ubiPos` |
| Ayar dosyası | `/etc/ubipos.env` | `/etc/ubipos.env` |
| Yeniden başlatma | `sudo systemctl restart ubipos` | `sudo launchctl kickstart -k system/com.ubden.ubipos` |
| Günlük | `journalctl -u ubipos` | `tail -n 50 /Library/Logs/ubiPos.log` |

- Güvenlik duvarı açıksa betik telefonlar için gereken komutu sonda yazar.
- **Ekranı olmayan sunucu:** ilk kurulum yalnız o bilgisayardan yapılabilir. Başka bir cihazdan yapmak için `/etc/ubipos.env` dosyasındaki `UBIPOS_ALLOW_LAN_SETUP=1` satırının başındaki `#` işaretini kaldırın, yeniden başlatın; kurulum bitince satırı silin.
- USB fiş yazıcısını sisteme (CUPS) ekleyin; **Ayarlar › Yazıcılar** listesinde görünür. Ağ yazıcısı doğrudan IP adresiyle eklenir.

### Kayıtlar PostgreSQL'de dursun

Gerekmez: SQLite kendiliğinden gelir ve tek işletmede daha hızlıdır. Kendi veritabanı sunucunuz varsa (14 veya üstü, UTF8) adresini verin:

- Linux ve Mac: `/etc/ubipos.env` dosyasına `UBIPOS_DATABASE_URL=postgres://kullanici@sunucu:5432/ubipos` ve `PGPASSWORD=…` yazıp yeniden başlatın.
- Docker: [docker.md](../docker.md#postgresql-ile).

Var olan kayıtları taşımak için önce **Ayarlar › Yedekleme** bölümünden yedek indirin, sonra yeni veritabanıyla açılan ilk kurulum ekranında bu dosyayı seçin. Ters yönde de aynıdır.

## Telefona uygulama gibi kurma ve kilitli ekran bildirimi

Telefon eşlenince ekranın üstünde "Uygulama olarak kurun" şeridi çıkar; "Nasıl kurulur" o telefona göre adımları gösterir. Aynı adımlar sonradan kişinin kendi sayfasında da durur.

- **Android:** "Kur"a basın veya tarayıcı menüsünden "Uygulamayı yükle"yi seçin.
- **iPhone:** Paylaş › "Ana Ekrana Ekle". Uygulama telefonun eşlemesini kendisi devralır, QR kodu yeniden okutmanız gerekmez; Safari'deki sekme kapanır.

Uygulama açılınca bütün ekranlar telefona iner. Bağlantı koptuğunda da açılır; siparişler telefonda bekler ve bağlantı gelince gider.

Tarayıcılar uygulama kurmayı ve kilitli ekran bildirimini yalnız güvenli (https) adreste açar.

1. **Ayarlar › Ağ ve bildirimler** bölümünde "Güvenli bağlantı"yı açın.
2. Her telefonda bir kez ekrandaki QR kodu okutun ve adımları izleyin. Telefona bu işletmeye özel bir sertifika yüklenir. Sertifika yalnız yerel ağ adreslerinde geçerlidir.
3. Bildirim için "Kilitli telefona bildirim"i açın; sonra herkes kendi telefonunda adına dokunup bildirimi açar. Bu özellik internet ister.

Ekran açıkken gelen ses, titreşim ve uyarılar için bunların hiçbiri gerekmez.

## Yedek

- Her gün kendiliğinden ve her gün sonundan sonra yedek alınır.
- **Ayarlar › Yedekleme** bölümünden ikinci bir yer ekleyin: başka disk, NAS paylaşımı veya S3 uyumlu depolama. Bilgisayar bozulursa kayıtlarınızı bu kopya kurtarır.
- Geri yükleme aynı ekrandadır. Eldeki kayıtlar silinmez, yanına adı değiştirilerek bırakılır.
- Başka bilgisayara geçince e-posta, NAS ve S3 parolalarını yeniden yazmanız gerekir; parolalar yedeğe konmaz.

## Güncelleme

0.2.0'dan başlayarak program günde iki kez GitHub'daki sürüm sayfasına bakar. İşletmenizle ilgili bilgi göndermez.

- Yeni sürüm **kendiliğinden** kurulur: açık masa yokken ve yarım saattir işlem yapılmamışken. Önce yedek alınır, inen dosyanın özeti denetlenir.
- Beklemek istemezseniz **Ayarlar › Program hakkında** bölümünde "Güncelle"ye basın. Program kısa süre kapanır ve ekranlar kendiliğinden geri gelir.
- Linux ve Mac'te yeni sürüm açılmazsa eskisine dönülür. Windows'ta kayıtlarınız önceki yedekle korunur; gerekirse eski kurulum dosyasını yeniden çalıştırın.
- İstemiyorsanız aynı yerden kapatın. O zaman yeni kurulum dosyasını veya `install.sh` betiğini kendiniz çalıştırırsınız.
- **0.1.0 kullanıyorsanız** bir kez elle güncelleyin; sonrakiler kendiliğinden gelir.
- Docker'da güncellemeyi bir komutla siz yaparsınız: [docker.md](../docker.md#güncelleme).

## Sorun giderme

| Belirti | Bakılacak yer |
|---|---|
| Program açılmıyor | Windows **Hizmetler** ekranında "ubiPos" çalışıyor mu? Neden `C:\ProgramData\ubiPos\logs\server.log` dosyasında yazar. Linux'ta `systemctl status ubipos` ve `journalctl -u ubipos`, Mac'te `/Library/Logs/ubiPos.log`. |
| Telefon bağlanmıyor | Telefon aynı Wi-Fi'da mı? Misafir ağı kasayı göremez. Bilgisayarın adresi değiştiyse **Ayarlar › Ağ ve bildirimler** ekranındaki adresi kullanın. |
| Fiş çıkmıyor | Kâğıt, kapak ve ağ kablosu. Basılamayan fişler kaybolmaz; sol menüdeki yazıcı simgesinden yeniden basılır. |
| Windows'a kurulu yazıcı listede yok | Yazıcıyı bütün kullanıcılar için kurun. Yalnız kendi oturumunuza ekli ağ yazıcısını hizmet göremez; ağ yazıcısını IP adresiyle eklemek daha sağlamdır. |

### Sahip PIN'ini yenileme

Bu bilgisayarda komut satırını **yönetici olarak** açıp yazın:

```
cd "C:\Program Files\ubiPos"
node.exe server.js yeni-pin
```

Linux'ta:

```sh
cd /opt/ubipos && sudo -u ubipos env UBIPOS_DATA_DIR=/var/lib/ubipos ./node --env-file-if-exists=/etc/ubipos.env server.js yeni-pin
```

Mac'te hesabın adı `_ubipos`, klasör `"/Library/Application Support/ubiPos"` olur. Docker'da: `docker compose exec ubipos node server.js yeni-pin`.

Ekranda altı haneli yeni PIN çıkar. İşlem, işlem kayıtlarına yazılır.

## Kaldırma

Windows **Uygulamalar** ekranından kaldırın. Satış kayıtlarınız silinmez, `C:\ProgramData\ubiPos` klasöründe kalır. Linux ve Mac'te `sudo sh install.sh --uninstall` programı kaldırır, kayıtlara dokunmaz. Yasal saklama süresi dolmadan bu klasörü silmeyin.

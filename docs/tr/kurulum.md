# Kurulum ve bakım

## Gerekenler

- Windows 10 (1809 ve sonrası) veya Windows 11, 64 bit; en az 4 GB bellek
- **SSD disk.** Her satış elektrik kesintisine karşı anında diske yazılır; yavaş diskte ekran bekler.
- Telefon, tablet ve yazıcılarla aynı yerel ağ. Modem ayarından bu bilgisayara sabit adres verin.
- Mümkünse bilgisayar, modem ve yazarkasa için kesintisiz güç kaynağı

## İlk kurulum

1. `QrAdisyon-Kur-….exe` dosyasını çalıştırın. Kurulum şunları yapar:
   - programı `C:\Program Files\QrAdisyon` klasörüne koyar,
   - "QrAdisyon" adlı Windows hizmetini açar; bilgisayar açılınca kimse giriş yapmasa da program çalışır,
   - güvenlik duvarında 4100, 4143, 4180 ve 4181 numaralı kapıları yalnız yerel ağa açar,
   - kayıtları `C:\ProgramData\QrAdisyon` klasöründe tutar; bu klasörü yalnız yönetici ve hizmet açabilir.
2. Açılan pencerede kurulum adımlarını tamamlayın. İlk kurulum yalnız bu bilgisayardan yapılabilir. "Nasıl başlayalım?" adımında iki yol vardır:
   - **Baştan kur:** işletme adı, masalar, menü ve yazıcı birkaç adımda girilir.
   - **Demo verisiyle dene:** görselli menü, masalar, kişiler, stok ve 45 günlük satışla hazır bir işletme açılır. Fişlerin üstünde DEMO yazar. Bitince üstteki şeritten kendi kurulumunuza geçersiniz; demo kayıtları silinir.
3. **Ayarlar › Yazıcılar** bölümünden deneme fişi basın.
4. **Ayarlar › Cihazlar** bölümünde "Cihaz ekle"ye basıp QR kodu telefon veya mutfak ekranına okutun.

## Telefona uygulama gibi kurma ve kilitli ekran bildirimi

Tarayıcılar bu iki özelliği yalnız güvenli (https) adreste açar.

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

Yeni kurulum dosyasını çalıştırmanız yeterlidir. Hizmet durur, dosyalar yenilenir ve hizmet yeniden başlar. Güncellemeyi gün sonundan sonra yapın.

## Sorun giderme

| Belirti | Bakılacak yer |
|---|---|
| Program açılmıyor | Windows **Hizmetler** ekranında "QrAdisyon" çalışıyor mu? Neden `C:\ProgramData\QrAdisyon\logs\server.log` dosyasında yazar. |
| Telefon bağlanmıyor | Telefon aynı Wi-Fi'da mı? Misafir ağı kasayı göremez. Bilgisayarın adresi değiştiyse **Ayarlar › Ağ ve bildirimler** ekranındaki adresi kullanın. |
| Fiş çıkmıyor | Kâğıt, kapak ve ağ kablosu. Basılamayan fişler kaybolmaz; sol menüdeki yazıcı simgesinden yeniden basılır. |
| Windows'a kurulu yazıcı listede yok | Yazıcıyı bütün kullanıcılar için kurun. Yalnız kendi oturumunuza ekli ağ yazıcısını hizmet göremez; ağ yazıcısını IP adresiyle eklemek daha sağlamdır. |

### Sahip PIN'ini yenileme

Bu bilgisayarda komut satırını **yönetici olarak** açıp yazın:

```
cd "C:\Program Files\QrAdisyon"
node.exe server.js yeni-pin
```

Ekranda altı haneli yeni PIN çıkar. İşlem, işlem kayıtlarına yazılır.

## Kaldırma

Windows **Uygulamalar** ekranından kaldırın. Satış kayıtlarınız silinmez, `C:\ProgramData\QrAdisyon` klasöründe kalır. Yasal saklama süresi dolmadan bu klasörü silmeyin.

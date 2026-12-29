# Sürüm yayımlama

Bir etiket göndermek yeter; gerisini `.github/workflows/release.yml` yapar. Her paketi kendi sisteminde derler, GitHub'ın geçici makinesine kurup bir iş gününü baştan sona dener, sonra hepsini tek sürümde yayımlar.

| İş | Makine | Çıkan dosya |
|---|---|---|
| Windows | Windows x64 | `ubiPos-Setup-….exe`, winget bildirimleri, Store paketi |
| Linux, Mac | Linux x64 ve ARM64, Mac Apple ve Intel | `ubiPos-…-linux-x64.tar.gz` gibi dört paket ve `install.sh` |
| Docker | x64 ve ARM64 | `ghcr.io/ubden/ubipos:<sürüm>` ve `latest` |

Windows, Linux ve Mac denemelerinde programın kendini güncellemesi ve bozuk sürümden dönmesi de sahte bir sürüm sayfasıyla denenir (`e2e/update.ts`).

1. `package.json` içindeki `version` değerini artırın, `CHANGELOG.md` dosyasına `## <sürüm>` başlığıyla değişiklikleri yazın, kaydedin.
2. Önce denemek için GitHub'da **Actions › Release › Run workflow**. Dosyalar çalışmanın sonunda indirilebilir, hiçbir şey yayımlanmaz. `only` alanından yalnız `windows`, `unix` veya `docker` seçilebilir.
3. `git tag v<sürüm>` ve `git push origin main v<sürüm>`.

Yayımlanan dosyaları sonradan değiştirmeyin: winget özeti tutmaz. Hata varsa yeni sürüm çıkarın.

**Kurulu programlar yeni sürümü kendiliğinden alır.** Etiket gönderildikten sonra 12 saat içinde haberleri olur ve işletme boşken kurarlar. Ön sürüm olarak işaretlenen sürüm kimseye gitmez. Dosya adları (`ubiPos-Setup-<sürüm>.exe`, `ubiPos-<sürüm>-linux-x64.tar.gz`…) güncelleyicinin aradığı adlardır, değiştirmeyin.

Docker imajı da aynı anda herkese açık yayımlanır. İmaj yüklenirken "denied" hatası çıkarsa çalışmayı **Re-run failed jobs** ile sürdürün; yayın adımı yalnız hepsi geçince çalışır.

Bu bilgisayarda aynı dosyalar:

```
node scripts/build.ts     # bu sistemin paketi: Windows'ta .exe, Linux ve Mac'te .tar.gz
node scripts/winget.ts    # installer/output/winget
node scripts/store.ts     # installer/output/store (Windows SDK ister)
```

## Winget

Paket adı `Ubden.ubiPos`. Kabul edilince `winget install Ubden.ubiPos` çalışır.

**İlk başvuru (bir kez, elle):**

1. Sürümdeki `ubiPos-winget-<sürüm>.zip` dosyasını açın.
2. Windows 10/11 bir bilgisayarda deneyin: `winget settings --enable LocalManifestFiles`, sonra `winget install --manifest <klasör>`.
3. [microsoft/winget-pkgs](https://github.com/microsoft/winget-pkgs) deposunu çatallayın, `manifests` klasörünü aynı yere koyun, "New package: Ubden.ubiPos version <sürüm>" başlığıyla birleştirme isteği açın. Microsoft'un katkı sözleşmesini (CLA) ilk seferde onaylamanız istenir.

**Sonraki sürümler kendiliğinden:** GitHub'da `public_repo` yetkili bir erişim anahtarı oluşturup depoya **Settings › Secrets › Actions** altında `WINGET_TOKEN` adıyla ekleyin. Anahtar yoksa bu adım atlanır.

## Microsoft Store

Store paketinde Windows hizmeti yoktur; Microsoft bunu çoğu durumda kabul etmez. Sunucu, oturum açılınca başlayan ve saatin yanında duran bir programın içinde çalışır.

| | Kurulum dosyası, winget | Microsoft Store |
|---|---|---|
| Sunucu | Windows hizmeti, kimse oturum açmadan çalışır | Oturum açılınca başlar |
| Kayıtlar | `C:\ProgramData\ubiPos` | `C:\Users\<ad>\ubiPos` |
| Ağ | Yerel ağa açık | Yalnız "Özel" ağa açık; Wi-Fi "Ortak" ise telefon bağlanamaz |
| Güncelleme | Program kendisi, GitHub'dan | Store kendiliğinden |
| İmza | Yok (mavi uyarı çıkabilir) | Microsoft imzalar, uyarı çıkmaz |

**İlk başvuru:**

1. [Partner Center](https://partner.microsoft.com/dashboard) hesabında **ubiPos** adını ayırın.
2. **Ürün kimliği** sayfasındaki üç değeri depoya **Settings › Secrets and variables › Actions › Variables** altında ekleyin: `STORE_NAME` (Package/Identity/Name), `STORE_PUBLISHER` (`CN=…`), `STORE_PUBLISHER_NAME`. Bunlar gizli değildir ama harfi harfine aynı olmalıdır.
3. **Release** iş akışını çalıştırın ve `microsoft-store` dosyasını indirin. İçindeki `.msix` dosyasını yükleyin; `screens/` klasöründe üç dilde ekran görüntüleri vardır.
4. Gizlilik adresi: `https://github.com/ubden/ubiPos/blob/main/PRIVACY.md`. Sayfa metinleri: [installer/store/sayfa.md](../installer/store/sayfa.md).
5. `runFullTrust` için sorulan gerekçe: "ubiPos is a desktop application. It runs a local web server (Node.js) that phones and kitchen screens on the same network connect to, and prints to receipt printers."

Store ilk sayısı 0 olan sürümü kabul etmez; paket sürümünün ilk sayısı bir fazladır (0.1.0 → 1.1.0.0).

# Tarayıcı demosu

`https://ubden.github.io/ubiPos/` adresindeki sayfa. Programın gerçek sunucusu, veritabanı ve ekranları ziyaretçinin tarayıcısında çalışır; hiçbir veri dışarı gitmez.

- `bake.ts` her dil için gerçek sunucuyla demo işletmesini kurar ve veritabanını `.data/` klasörüne koyar.
- `src/worker.ts` sunucuyu paylaşılan bir iş parçacığında açar; aynı tarayıcıdaki bütün sekmeler ona bağlanır.
- `src/node/` Node modüllerinin, Fastify'ın ve better-sqlite3'ün tarayıcıdaki karşılıkları. `src/instead/` programın demoda değişen birkaç dosyası.
- `src/shell.ts` sayfadaki `/api` ve `/ws` isteklerini bu sunucuya verir, `src/bar.ts` üstteki şerittir.

```sh
pnpm --filter @ubipos/demo run bake    # veritabanları, ~20 sn
pnpm --filter @ubipos/demo run build   # demo/dist
node e2e/pages.ts                  # gerçek tarayıcıda dener
```

Adres parametreleri: `?lang=tr|en|de`, `?as=owner|waiter|kitchen|courier`, `?setup=1` (boş veritabanı ve kurulum sihirbazı).

Yazıcı, yazarkasa, TSE, yedek, e-posta, bildirim ve PDF demoda yoktur; bu işler ekranda "kurulu programda çalışır" yanıtını verir.

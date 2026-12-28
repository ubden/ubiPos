/**
 * README'nin çizilen görselleri: kapak (readme.ts çağırır) ve karşılaştırma tablosu.
 *   node e2e/picture.ts    docs/images/<dil>/comparison[-narrow][-dark].webp dosyalarını yazar (sunucu gerekmez)
 * Karşılaştırma bilgisi README'deki tabloyla aynıdır; ikisi birlikte değiştirilir. Rakiplerin yalnız adı yazılır, logosu kullanılmaz.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { type Browser, chromium } from '@playwright/test';

const root = resolve(import.meta.dirname, '..');
const { createCanvas, loadImage } = createRequire(join(root, 'apps/server/package.json'))('@napi-rs/canvas');
export type Lang = 'tr' | 'en' | 'de';
export const LANGS: Lang[] = ['tr', 'en', 'de'];

const font = (pkg: string, file: string) => `data:font/woff2;base64,${readFileSync(join(root, `apps/web/node_modules/@fontsource-variable/${pkg}/files/${file}`)).toString('base64')}`;
const FONTS = ['latin-ext', 'latin'].map((set) => `
@font-face{font-family:C;src:url(${font('commissioner', `commissioner-${set}-wght-normal.woff2`)});font-weight:100 900;${set === 'latin' ? 'unicode-range:U+0000-00FF,U+0131,U+2013-2014,U+2018-201A,U+201C-201E,U+2022,U+20AC,U+2212' : ''}}
@font-face{font-family:A;src:url(${font('archivo', `archivo-${set}-wdth-normal.woff2`)});font-weight:100 900;font-stretch:62% 125%;${set === 'latin' ? 'unicode-range:U+0000-00FF,U+0131,U+2013-2014,U+2018-201A,U+20AC,U+2212' : ''}}`).join('');
const LOGO = readFileSync(join(root, 'apps/web/public/icon.svg'), 'utf8');

/** Sayfayı saydam zeminde çizer ve WebP yazar. */
async function draw(browser: Browser, html: string, file: string, width: number, dark = false): Promise<void> {
  const page = await browser.newPage({ viewport: { width, height: 400 }, deviceScaleFactor: 2, colorScheme: dark ? 'dark' : 'light' });
  await page.setContent(`<!doctype html><meta charset="utf-8"><style>${FONTS}*{box-sizing:border-box;margin:0}body{font-family:C;background:transparent}</style>${html}`);
  await page.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode())]));
  const png = await page.locator('#p').screenshot({ omitBackground: true });
  await page.close();
  const img = await loadImage(png);
  const c = createCanvas(img.width, img.height);
  c.getContext('2d').drawImage(img, 0, 0);
  writeFileSync(file, c.toBuffer('image/webp', 90));
}

// --- Kapak
const COVER: Record<Lang, { line: string; runs: string; and: string }> = {
  tr: { line: 'Kafe ve restoranlar için açık kaynak adisyon programı', runs: 'Windows, Linux ve Mac', and: 'Telefon ve tabletler tarayıcıyla bağlanır' },
  en: { line: 'Open-source POS for cafés and restaurants', runs: 'Windows, Linux and Mac', and: 'Phones and tablets join with a browser' },
  de: { line: 'Open-Source-Kasse für Cafés und Restaurants', runs: 'Windows, Linux und Mac', and: 'Handys und Tablets verbinden sich per Browser' },
};
export async function cover(lang: Lang, screen: Buffer, phone: Buffer, file: string): Promise<void> {
  const t = COVER[lang];
  const src = (b: Buffer) => `data:image/png;base64,${b.toString('base64')}`;
  const browser = await chromium.launch({ channel: process.env.UBIPOS_BROWSER ?? 'chrome' });
  await draw(browser, `<style>
#p{position:relative;width:960px;height:600px;overflow:hidden;border-radius:18px;background:#14202b;color:#fff;padding:36px 40px}
.top{display:flex;justify-content:space-between;align-items:flex-start;gap:32px}.name{display:flex;gap:16px;align-items:center}.name svg{width:60px;height:60px}
h1{font-size:42px;font-weight:800;letter-spacing:-.02em;line-height:1}.line{font-size:18px;color:#c6d2db;margin-top:8px}
.sys{text-align:right}.sys b{display:block;font-size:24px;font-weight:700;letter-spacing:-.01em;line-height:1.2}.sys span{display:block;font-size:16px;color:#c6d2db;margin-top:6px}
.screen{position:absolute;left:40px;top:142px;width:790px;border-radius:12px;display:block;outline:1px solid #40525f}
.phone{position:absolute;right:40px;top:178px;width:228px;border-radius:30px;border:7px solid #14202b;outline:2px solid #40525f;display:block;background:#14202b}
</style><div id="p"><div class="top"><div class="name">${LOGO}<div><h1>ubiPos</h1><p class="line">${t.line}</p></div></div><div class="sys"><b>${t.runs}</b><span>${t.and}</span></div></div>
<img class="screen" src="${src(screen)}"><img class="phone" src="${src(phone)}"></div>`, file, 960);
  await browser.close();
}

// --- Karşılaştırma
type Mark = 'yes' | 'part' | 'extra' | 'no' | 'none';
type Cell = Mark | [Mark, string] | [Mark, string, string];
const NAMES: [name: string, sub: string][] = [['ubiPos', ''], ['SambaPOS', 'V5 Pro'], ['Adisyo', ''], ['Loyverse', ''], ['Odoo', 'Restaurant'], ['orderbird', 'PRO']];
const WORDS = {
  tr: { yes: 'Fiyata dahil', part: 'Kısmen', extra: 'Ek ücretle', no: 'Yok', none: 'Kendi sayfasında yazmıyor', note: 'Firmaların kendi sayfalarına göre, 28 Aralık 2026' },
  en: { yes: 'Included', part: 'Partly', extra: 'Costs extra', no: 'No', none: 'Not stated on their pages', note: 'From the vendors’ own pages, 28 December 2026' },
  de: { yes: 'Enthalten', part: 'Teilweise', extra: 'Kostet extra', no: 'Nein', none: 'Auf der Website nicht angegeben', note: 'Nach den Seiten der Anbieter, 28. Dezember 2026' },
} satisfies Record<Lang, Record<Mark | 'note', string>>;
/** Fiyat satırı: büyük yazı ve altındaki açıklama. */
const PRICES: Record<Lang, [string, string][]> = {
  tr: [['0 ₺', 'hep ücretsiz'], ['339 $', 'bir kez'], ['1.250 ₺', 'ayda, en az'], ['0 $', 'ekler 5 $’dan'], ['0 $', 'tek uygulama'], ['99,90 €', 'ayda, en az']],
  en: [['€0', 'always free'], ['$339', 'once'], ['₺1,250', 'a month, from'], ['$0', 'add-ons from $5'], ['$0', 'one app only'], ['€99.90', 'a month, from']],
  de: [['0 €', 'immer kostenlos'], ['339 $', 'einmalig'], ['1.250 ₺', 'im Monat, ab'], ['0 $', 'Extras ab 5 $'], ['0 $', 'nur eine App'], ['99,90 €', 'im Monat, ab']],
};
const ROWS: Record<Lang, [string, Cell[]][]> = {
  tr: [
    ['Açık kaynak', ['yes', 'no', 'no', 'no', ['part', 'Community'], 'no']],
    ['Kendi bilgisayarınızda çalışır', [['yes', 'Win, Linux, Mac'], ['yes', 'Windows'], ['no', 'Bulut'], ['no', 'Telefon, tablet'], ['yes', 'veya bulut'], ['no', 'iPad']]],
    ['İnternet kesilince', [['yes', 'her şey sürer'], 'yes', ['part', 'sipariş alır'], ['part', 'satış yapar'], ['part', 'sonra eşitler'], 'none']],
    ['Masa planı', ['yes', 'yes', 'yes', 'none', 'yes', 'none']],
    ['Mutfak ekranı', ['yes', ['extra', '69 $/yıl'], ['extra', 'üst paket'], 'yes', 'yes', ['extra', '29,90 €/ay']]],
    ['QR menü', [['yes', '12 tema'], ['extra', 'ayrı ürün'], ['extra', '546 ₺/ay'], 'none', 'yes', ['extra', '39,90 €/ay']]],
    ['Stok', [['yes', 'reçeteli'], 'yes', ['extra', 'üst paket'], ['part', 'gelişmişi 25 $/ay'], 'yes', 'none']],
    ['Rezervasyon', ['yes', 'none', 'none', 'none', 'yes', ['extra', '59,90 €/ay']]],
    ['Arayan numara', ['yes', 'yes', ['part', 'cihazı ayrı'], 'none', 'none', 'none']],
    ['Yazarkasa bağlantısı', [['part', 'Hugin, denenmedi'], ['extra', '199 $/yıl'], ['extra', '565 ₺/ay'], 'none', 'none', 'none']],
  ],
  en: [
    ['Open source', ['yes', 'no', 'no', 'no', ['part', 'Community'], 'no']],
    ['Runs on your own computer', [['yes', 'Win, Linux, Mac'], ['yes', 'Windows'], ['no', 'Cloud'], ['no', 'Phone, tablet'], ['yes', 'or cloud'], ['no', 'iPad']]],
    ['When the internet is down', [['yes', 'all goes on'], 'yes', ['part', 'takes orders'], ['part', 'sells'], ['part', 'syncs later'], 'none']],
    ['Floor plan', ['yes', 'yes', 'yes', 'none', 'yes', 'none']],
    ['Kitchen display', ['yes', ['extra', '$69/year'], ['extra', 'higher plan'], 'yes', 'yes', ['extra', '€29.90/month']]],
    ['QR menu', [['yes', '12 themes'], ['extra', 'other product'], ['extra', '₺546/month'], 'none', 'yes', ['extra', '€39.90/month']]],
    ['Stock', [['yes', 'with recipes'], 'yes', ['extra', 'higher plan'], ['part', 'extras $25/month'], 'yes', 'none']],
    ['Reservations', ['yes', 'none', 'none', 'none', 'yes', ['extra', '€59.90/month']]],
    ['Caller ID', ['yes', 'yes', ['part', 'device extra'], 'none', 'none', 'none']],
    ['TSE for Germany', [['part', 'not yet tested'], ['extra', 'on request'], 'none', 'none', 'yes', 'yes']],
  ],
  de: [
    ['Open Source', ['yes', 'no', 'no', 'no', ['part', 'Community'], 'no']],
    ['Läuft auf dem eigenen Rechner', [['yes', 'Win, Linux, Mac'], ['yes', 'Windows'], ['no', 'Cloud'], ['no', 'Handy, Tablet'], ['yes', 'oder Cloud'], ['no', 'iPad']]],
    ['Ohne Internet', [['yes', 'alles läuft'], 'yes', ['part', 'nimmt auf'], ['part', 'verkauft'], ['part', 'gleicht später ab'], 'none']],
    ['Tischplan', ['yes', 'yes', 'yes', 'none', 'yes', 'none']],
    ['Küchenanzeige', ['yes', ['extra', '69 $/Jahr'], ['extra', 'höheres Paket'], 'yes', 'yes', ['extra', '29,90 €/Monat']]],
    ['QR-Speisekarte', [['yes', '12 Designs'], ['extra', 'eigenes Produkt'], ['extra', '546 ₺/Monat'], 'none', 'yes', ['extra', '39,90 €/Monat']]],
    ['Lager', [['yes', 'mit Rezepten'], 'yes', ['extra', 'höheres Paket'], ['part', 'Extras 25 $/Monat'], 'yes', 'none']],
    ['Reservierungen', ['yes', 'none', 'none', 'none', 'yes', ['extra', '59,90 €/Monat']]],
    ['Anruferkennung', ['yes', 'yes', ['part', 'Gerät extra'], 'none', 'none', 'none']],
    ['TSE', [['part', 'noch ungetestet'], ['extra', 'auf Anfrage'], 'none', 'none', 'yes', 'yes']],
  ],
};
const SIGN: Record<Mark, string> = {
  yes: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="var(--yes)"/><path d="m7 12.500 3.400 3.300L17 9" fill="none" stroke="#fff" stroke-width="2.600" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  part: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.800" fill="none" stroke="var(--part)" stroke-width="2.400"/><path d="M12 2.200a9.800 9.800 0 0 0 0 19.600Z" fill="var(--part)"/></svg>',
  extra: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.800" fill="none" stroke="var(--extra)" stroke-width="2.400"/><path d="M12 7.500v9M7.500 12h9" stroke="var(--extra)" stroke-width="2.400" stroke-linecap="round"/></svg>',
  no: '<svg viewBox="0 0 24 24"><path d="m7 7 10 10M17 7 7 17" stroke="var(--no)" stroke-width="2.600" stroke-linecap="round"/></svg>',
  none: '<svg viewBox="0 0 24 24"><path d="M8 12h8" stroke="var(--none)" stroke-width="2.400" stroke-linecap="round"/></svg>',
};
function table(lang: Lang, narrow: boolean): string {
  const w = WORDS[lang];
  const cell = (c: Cell, i: number) => {
    const [mark, text] = typeof c === 'string' ? [c, ''] : c;
    return `<div class="c${i ? '' : ' us'}">${SIGN[mark]}${text ? `<span>${text.replace(/ (?=[€₺$])/g, '\u00a0').replace('/', '/\u200b')}</span>` : ''}</div>`;
  };
  const row = (label: string, cells: string, cls = '') => `<div class="r ${cls}"><div class="l">${label}</div>${cells}</div>`;
  const head = row('', NAMES.map(([n, s], i) => `<div class="c h${i ? '' : ' us'}">${i ? '' : LOGO}<b>${n}</b>${s ? `<span>${s}</span>` : ''}</div>`).join(''), 'head');
  const price = row({ tr: 'Fiyat', en: 'Price', de: 'Preis' }[lang], PRICES[lang].map(([p, s], i) => `<div class="c${i ? '' : ' us'}"><b class="price">${p}</b><span>${s}</span></div>`).join(''), 'first');
  return `<style>
:root{--bg:#fff;--ink:#14202b;--muted:#566876;--line:#dae2e7;--us:#e4ecfb;--us-ink:#1746a2;--yes:#1a7f4b;--part:#9a6200;--extra:#b3401f;--no:#7b8b97;--none:#a3b0ba}
@media (prefers-color-scheme:dark){:root{--bg:#131c24;--ink:#e9eff3;--muted:#a3b3bf;--line:#2a3843;--us:#1a2f56;--us-ink:#a9c5ff;--yes:#2b9a60;--part:#e0a63a;--extra:#f08a68;--no:#8898a4;--none:#64747f}}
#p{width:${narrow ? 390 : 940}px;background:var(--bg);color:var(--ink);border:1px solid var(--line);border-radius:16px;padding:${narrow ? '10px 8px 12px' : '14px 16px 16px'}}
.r{display:grid;grid-template-columns:${narrow ? 'repeat(6,1fr)' : '188px repeat(6,1fr)'};border-top:1px solid var(--line)}
.head{border:0}.first{border-top:0}
.l{font-weight:650;font-size:${narrow ? 14 : 15}px;line-height:1.25;${narrow ? 'grid-column:1/-1;padding:9px 6px 0' : 'align-self:center;padding-right:10px'}}
.head .l{${narrow ? 'display:none' : ''}}
.c{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;text-align:center;min-width:0;padding:${narrow ? '6px 1px 8px' : '9px 4px'}}
.c svg{width:${narrow ? 22 : 24}px;height:${narrow ? 22 : 24}px;flex:none}
.c span{font-size:${narrow ? 10.5 : 13}px;line-height:1.15;color:var(--muted);overflow-wrap:anywhere}
.us{background:var(--us)}.us span{color:var(--us-ink);font-weight:600}
.h{justify-content:flex-end;padding-bottom:10px}.h b{font-size:${narrow ? 12 : 17}px;letter-spacing:-.01em}.h.us{border-radius:12px 12px 0 0;padding-top:12px}.h.us b{color:var(--us-ink)}.h svg{width:${narrow ? 28 : 36}px;height:${narrow ? 28 : 36}px;margin-bottom:3px}
.price{font-family:A;font-stretch:80%;font-size:${narrow ? 17 : 24}px;line-height:1.1}.us .price{color:var(--us-ink)}
.r:last-of-type .us{border-radius:0 0 12px 12px}
.key{display:flex;flex-wrap:wrap;gap:6px 18px;border-top:1px solid var(--line);padding:12px ${narrow ? 6 : 0}px 0;font-size:${narrow ? 12 : 13.5}px;color:var(--muted)}
.key div{display:flex;align-items:center;gap:6px}.key svg{width:17px;height:17px}.key p{${narrow ? 'width:100%' : 'margin-left:auto'}}
</style><div id="p">${head}${price}${ROWS[lang].map(([l, cells]) => row(l, cells.map(cell).join(''))).join('')}
<div class="key">${(['yes', 'part', 'extra', 'no', 'none'] as const).map((m) => `<div>${SIGN[m]}${w[m]}</div>`).join('')}<p>${w.note}</p></div></div>`;
}

if (import.meta.main) {
  const browser = await chromium.launch({ channel: process.env.UBIPOS_BROWSER ?? 'chrome' });
  for (const lang of LANGS) for (const narrow of [false, true]) for (const dark of [false, true]) {
    await draw(browser, table(lang, narrow), join(root, `docs/images/${lang}/comparison${narrow ? '-narrow' : ''}${dark ? '-dark' : ''}.webp`), narrow ? 390 : 940, dark);
  }
  await browser.close();
}

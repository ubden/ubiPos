/**
 * Winget bildirimlerini yazar: önce kurulum dosyası (`node scripts/build.ts`), sonra `node scripts/winget.ts`.
 * Çıktı: installer/output/winget/manifests/u/Ubden/ubiPos/<sürüm>/ ; microsoft/winget-pkgs deposundaki yerleşimin aynısıdır.
 * Adres, GitHub'daki sürüm dosyasıdır; dosya yayımlandıktan sonra değişmemelidir, yoksa özet tutmaz.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { BRAND } from '../packages/core/src/brand.ts';

const root = resolve(import.meta.dirname, '..');
const { version, repository } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string; repository: { url: string } };
const repo = repository.url.replace(/\.git$/, '');
const id = 'Ubden.ubiPos';
const schema = '1.28.0';
const setup = `ubiPos-Setup-${version}.exe`;
const sha = createHash('sha256').update(readFileSync(join(root, 'installer/output', setup))).digest('hex').toUpperCase();
const appId = /^AppId=\{(\{[0-9A-F-]+\})$/m.exec(readFileSync(join(root, 'installer/ubipos.iss'), 'utf8'))?.[1];
if (!appId) throw new Error('installer/ubipos.iss içinde AppId bulunamadı');
const base = join(root, 'installer/output/winget');
const dir = join(base, 'manifests/u/Ubden/ubiPos', version);
rmSync(base, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });

type Value = string | string[] | Record<string, string>[];
const text = (v: string) => (/^[\w./:+-][^:#'"{}[\]]*$/.test(v) && !/^[\d.]+$|\s$/.test(v) || /^https:\S+$/.test(v) ? v : `'${v.replaceAll("'", "''")}'`);
/** Bildirimlerde yalnız metin, liste ve tek düzey nesne listesi vardır. */
const yaml = (o: Record<string, Value>) => Object.entries(o).map(([k, v]) => {
  if (typeof v === 'string') return v.includes('\n') ? `${k}: |-\n${v.split('\n').map((l) => `  ${l}`.trimEnd()).join('\n')}` : `${k}: ${text(v)}`;
  return `${k}:\n${v.map((x) => (typeof x === 'string' ? `- ${text(x)}` : `- ${Object.entries(x).map(([a, b]) => `${a}: ${text(b)}`).join('\n  ')}`)).join('\n')}`;
}).join('\n');
const write = (type: string, name: string, body: Record<string, Value>) => writeFileSync(join(dir, `${id}${name}.yaml`), `# yaml-language-server: $schema=https://aka.ms/winget-manifest.${type}.${schema}.schema.json\n\n${yaml({ PackageIdentifier: id, PackageVersion: version, ...body, ManifestType: type, ManifestVersion: schema })}\n`);

write('version', '', { DefaultLocale: 'en-US' });
write('installer', '.installer', {
  Platform: ['Windows.Desktop'], MinimumOSVersion: '10.0.17763.0', InstallerType: 'inno', Scope: 'machine',
  InstallModes: ['interactive', 'silent', 'silentWithProgress'], UpgradeBehavior: 'install', ElevationRequirement: 'elevatesSelf', ProductCode: `${appId}_is1`,
  ReleaseDate: new Date().toISOString().slice(0, 10),
  Installers: [{ Architecture: 'x64', InstallerUrl: `${repo}/releases/download/v${version}/${setup}`, InstallerSha256: sha }],
});
const LOCALES = {
  'en-US': {
    readme: 'README.md', guide: 'Installation', short: 'Open-source point of sale for cafés and restaurants that runs on your own computer',
    long: 'ubiPos covers tables, orders, kitchen display, payments, QR menu, delivery with caller ID, reservations, stock and reports.\nIt runs as a service on the counter computer. Phones, tablets and the kitchen screen join over the local network with a browser. No account, no subscription, no cloud.\nA certified TSE (Germany) or a fiscal cash register (Türkiye) must be connected before real sales.',
    tags: ['adisyon', 'bar', 'cafe', 'kitchen-display', 'open-source', 'point-of-sale', 'pos', 'qr-menu', 'reservation', 'restaurant', 'self-hosted'],
  },
  'tr-TR': {
    readme: 'README.tr.md', guide: 'Kurulum', short: 'Kendi bilgisayarınızda çalışan açık kaynak kafe ve restoran adisyon programı',
    long: 'ubiPos masa, sipariş, mutfak ekranı, kasa, QR menü, arayan numaralı paket servis, rezervasyon, stok ve raporları tek programda toplar.\nKasa bilgisayarında hizmet olarak çalışır. Telefon, tablet ve mutfak ekranı yerel ağdan tarayıcıyla bağlanır. Hesap, abonelik ve bulut yoktur.\nProgramın verdiği fiş mali belge değildir; satış yazarkasadan geçmelidir.',
    tags: ['adisyon', 'kafe', 'mutfak-ekrani', 'pos', 'qr-menu', 'restoran', 'rezervasyon'],
  },
  'de-DE': {
    readme: 'README.de.md', guide: 'Installation', short: 'Quelloffenes Kassensystem für Cafés und Restaurants auf Ihrem eigenen Computer',
    long: 'ubiPos vereint Tische, Bestellungen, Küchenmonitor, Kasse, QR-Karte, Lieferung mit Anruferkennung, Reservierungen, Lager und Berichte.\nEs läuft als Dienst auf dem Kassencomputer. Telefone, Tablets und Küchenmonitor verbinden sich im lokalen Netz mit dem Browser. Kein Konto, kein Abo, keine Cloud.\nOhne zertifizierte TSE bleibt das Programm im Trainingsmodus.',
    tags: ['cafe', 'gastronomie', 'kasse', 'kassensystem', 'kuechenmonitor', 'pos', 'qr-menu', 'reservierung', 'restaurant'],
  },
} as const;
for (const [locale, l] of Object.entries(LOCALES)) {
  write(locale === 'en-US' ? 'defaultLocale' : 'locale', `.locale.${locale}`, {
    PackageLocale: locale, Publisher: BRAND.name, PublisherUrl: BRAND.url, PublisherSupportUrl: `${repo}/issues`, PrivacyUrl: `${repo}/blob/main/PRIVACY.md`, Author: BRAND.name,
    PackageName: 'ubiPos', PackageUrl: repo, License: 'AGPL-3.0-or-later', LicenseUrl: `${repo}/blob/main/LICENSE`, Copyright: BRAND.copyright,
    ShortDescription: l.short, Description: l.long, ...(locale === 'en-US' ? { Moniker: 'ubipos' } : {}), Tags: [...l.tags],
    ReleaseNotesUrl: `${repo}/releases/tag/v${version}`, Documentations: [{ DocumentLabel: l.guide, DocumentUrl: `${repo}/blob/main/${l.readme}` }],
  });
}
console.log(`${dir}\n${setup} ${sha}`);

/** Programın üstündeki şerit: bunun demo olduğu, ne anlama geldiği ve başka gözle bakma. */
import type { Link } from './link.ts';

export type Lang = 'tr' | 'en' | 'de';
const base = import.meta.env.BASE_URL;
const REPO = 'https://github.com/ubden/QrAdisyon';

export const TEXT = {
  tr: {
    title: 'Demo', body: ' Program ve veritabanı tarayıcınızda çalışıyor. Yazdıklarınız dışarı gitmez, sekmeler kapanınca silinir.',
    open: 'Başka ekran aç', screens: { owner: 'İşletme sahibi', waiter: 'Garson', kitchen: 'Mutfak ekranı', courier: 'Kurye', menu: 'Misafirin QR menüsü', setup: 'İlk kurulum' },
    language: 'Dil', install: 'Ücretsiz kur', less: 'Küçült', readme: 'README.tr.md#kurulum',
    starting: 'Demo hazırlanıyor', failed: 'Demo bu tarayıcıda açılamadı. Güncel bir Chrome, Edge, Firefox veya Safari ile deneyin.', again: 'Yeniden dene',
    notHere: 'Bu iş tarayıcı demosunda yapılamaz; kurulu programda çalışır.', device: { owner: 'Kasa', waiter: 'Garson telefonu', kitchen: 'Mutfak tableti' },
  },
  en: {
    title: 'Demo', body: ' The program and its database run in your browser. Nothing you enter leaves it, and it is gone when you close the tabs.',
    open: 'Open another screen', screens: { owner: 'Owner', waiter: 'Waiter', kitchen: 'Kitchen display', courier: 'Courier', menu: 'Guest QR menu', setup: 'First-time setup' },
    language: 'Language', install: 'Install for free', less: 'Make smaller', readme: 'README.md#installation',
    starting: 'Preparing the demo', failed: 'The demo could not start in this browser. Try a current Chrome, Edge, Firefox or Safari.', again: 'Try again',
    notHere: 'This does not work in the browser demo; it does in the installed program.', device: { owner: 'Till', waiter: 'Waiter phone', kitchen: 'Kitchen tablet' },
  },
  de: {
    title: 'Demo', body: ' Programm und Datenbank laufen in Ihrem Browser. Ihre Eingaben bleiben hier und sind weg, sobald Sie die Tabs schließen.',
    open: 'Weitere Ansicht öffnen', screens: { owner: 'Inhaber', waiter: 'Service', kitchen: 'Küchenmonitor', courier: 'Fahrer', menu: 'QR-Speisekarte', setup: 'Ersteinrichtung' },
    language: 'Sprache', install: 'Kostenlos installieren', less: 'Verkleinern', readme: 'README.de.md#installation',
    starting: 'Demo wird vorbereitet', failed: 'Die Demo konnte in diesem Browser nicht starten. Versuchen Sie es mit einem aktuellen Chrome, Edge, Firefox oder Safari.', again: 'Erneut versuchen',
    notHere: 'Das geht in der Browser-Demo nicht, nur im installierten Programm.', device: { owner: 'Kasse', waiter: 'Kellner-Handy', kitchen: 'Küchen-Tablet' },
  },
} as const;

const make = <K extends keyof HTMLElementTagNameMap>(name: K, more: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (string | Node)[]): HTMLElementTagNameMap[K] => {
  const el = Object.assign(document.createElement(name), more);
  el.append(...kids);
  return el;
};
export function bar({ lang, setup, link, menu }: { lang: Lang; setup: boolean; link: Link; menu: boolean }): void {
  const el = document.getElementById('demo');
  if (!el) return;
  const t = TEXT[lang];
  const urlOf = (screen: string): string => (screen === 'menu' ? `${base}qr/${link.table ? `t/${link.table}` : ''}?lang=${lang}` : screen === 'setup' ? `${base}?setup=1&lang=${lang}` : `${base}?as=${screen}&lang=${lang}`);
  const screens = make('select', { ariaLabel: t.open, onchange: () => {
    const url = urlOf(screens.value);
    screens.value = '';
    // Yeni sekme aynı sunucuya bağlanır; bağlanamıyorsa aynı sekmede açılır.
    if (link.shared) window.open(url, '_blank', 'noopener');
    else location.assign(url);
  } }, new Option(t.open, '', true, true), ...Object.entries(t.screens).filter(([k]) => !(k === 'menu' && setup)).map(([k, name]) => new Option(name, k)));
  (screens.options[0] as HTMLOptionElement).disabled = true;
  const langs = make('select', { name: 'lang', ariaLabel: t.language, onchange: () => {
    sessionStorage.removeItem('qa-demo-setup');
    location.assign(`${menu ? `${base}qr/` : base}?lang=${langs.value}`);
  } }, ...[['tr', 'Türkçe'], ['en', 'English'], ['de', 'Deutsch']].map(([k, name]) => new Option(name, k, k === lang, k === lang)));
  const less = make('button', { type: 'button', ariaLabel: t.less, title: t.less, onclick: () => {
    el.classList.add('small');
    less.remove();
  } }, '×');
  el.replaceChildren(make('p', {}, make('strong', {}, t.title), make('span', {}, t.body)), screens, langs, make('a', { href: `${REPO}/blob/main/${t.readme}`, target: '_blank', rel: 'noreferrer' }, t.install), less);
  el.hidden = false;
}

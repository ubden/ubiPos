import type { GuestMenu, GuestTable, PreviewMessage } from '@ubipos/contracts';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ApiError, callStaff, getMenu, getTable, preview, token } from './api.ts';
import { languageOf, loadLanguage, preferredLanguage, rememberLanguage, translator } from './i18n.ts';
import { Flow } from './layouts/flow.tsx';
import { Header } from './layouts/header.tsx';
import { CategoryBar, CategorySheet } from './layouts/nav.tsx';
import { type CartLine, type Filters, fold, loadCart, type Model, ModelContext, moneyFormat, productOf, saveCart, type SheetId } from './model.ts';
import { Cart } from './parts/cart.tsx';
import { Detail } from './parts/detail.tsx';
import { Filter } from './parts/filter.tsx';
import { Icon } from './parts/icons.tsx';
import { Footer, ServiceBar, Wifi } from './parts/info.tsx';
import { Orders } from './parts/orders.tsx';
import { tagKey } from './tags.ts';
import { FONT_PAIRS, ITALIC, paletteOf, THEMES } from './themes.ts';

const EMPTY: Filters = { query: '', avoid: [], tags: [] };
const POLL_BUSY = 5000;
const POLL_IDLE = 45_000;

/** Tema belgeye yazılır; renkler tek tek değişkendir, böylece önizleme yeniden yüklenmeden güncellenir. */
function applyTheme(m: GuestMenu): Promise<unknown> {
  const c = m.config;
  const theme = THEMES[c.theme];
  const root = document.documentElement;
  const p = paletteOf(theme, c.color);
  for (const [k, v] of Object.entries(p)) root.style.setProperty(`--${k.replace(/[A-Z]/g, (x) => `-${x.toLowerCase()}`)}`, v);
  const f = FONT_PAIRS[c.font ?? theme.font];
  root.style.setProperty('--display', `'${f.display}', ${f.fallback}`);
  root.style.setProperty('--body', `'${f.body}', ${f.fallback === 'cursive' ? 'sans-serif' : f.fallback}`);
  root.style.setProperty('--price', `'${f.price ?? f.body}', sans-serif`);
  root.style.setProperty('--slant', ITALIC.has(f.display) ? 'italic' : 'normal');
  root.dataset.theme = c.theme;
  root.dataset.font = c.font ?? theme.font;
  root.dataset.nav = theme.nav;
  root.style.colorScheme = theme.dark ? 'dark' : 'light';
  root.lang = m.lang;
  root.dir = languageOf(m.lang).dir;
  document.title = c.name;
  // Yazı tipi gecikirse menü beklemez; sonradan yerine oturur.
  return Promise.race([Promise.all([...new Set([`600 20px '${f.display}'`, `400 16px '${f.body}'`, `500 16px '${f.price ?? f.body}'`])].map((x) => document.fonts.load(ITALIC.has(f.display) && x.includes(f.display) ? `italic ${x}` : x, 'Aığş₺').catch(() => []))), new Promise((r) => setTimeout(r, 900))]);
}
const PREVIEW_TABLE: GuestTable = { name: '5', now: 0, ordering: true, calls: true, billRequests: true, wifi: null, orders: [], requests: [] };

export function App() {
  const [menu, setMenu] = useState<GuestMenu | null>(null);
  const [table, setTable] = useState<GuestTable | null>(null);
  const [problem, setProblem] = useState<'offline' | 'code' | null>(null);
  const [cart, keepCart] = useState<CartLine[]>(() => (token ? loadCart(token) : []));
  const [sheet, setSheet] = useState<SheetId | null>(null);
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  // Önizleme yönetim ekranının diliyle açılır.
  const wanted = useRef(preview ? null : preferredLanguage());
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const show = useCallback(async (m: GuestMenu, first: boolean) => {
    await loadLanguage(m.lang);
    const fonts = applyTheme(m);
    if (first) await fonts;
    setMenu(m);
  }, []);
  const loadMenu = useCallback(async (first = false) => {
    try {
      await show(await getMenu(wanted.current), first);
      setProblem((p) => (p === 'offline' ? null : p));
    } catch {
      if (first) {
        await loadLanguage(languageOf(wanted.current ?? navigator.language).code);
        setProblem('offline');
      }
    }
  }, [show]);
  const takeTable = useCallback((v: GuestTable) => {
    // Telefonun saati yanlış olabilir: çağrı zamanı telefonun saatine çevrilir.
    const skew = Date.now() - v.now;
    setTable({ ...v, requests: v.requests.map((r) => ({ ...r, at: r.at + skew })) });
  }, []);
  const loadTable = useCallback(async () => {
    if (!token || preview) return;
    try {
      takeTable(await getTable());
    } catch (e) {
      if (e instanceof ApiError && e.code === 'TABLE_CODE_INVALID') {
        setTable(null);
        setProblem('code');
      }
    }
  }, [takeTable]);

  useEffect(() => {
    if (preview) {
      const on = (e: MessageEvent<PreviewMessage>) => {
        if (e.origin !== preview || e.source !== window.parent || e.data?.type !== 'qr-preview') return;
        const m = e.data.menu;
        void show(m, false);
        setTable({ ...PREVIEW_TABLE, ordering: m.config.ordering, calls: m.config.calls, billRequests: m.config.billRequests });
      };
      window.addEventListener('message', on);
      window.parent.postMessage({ type: 'qr-preview-ready', lang: wanted.current ?? '' } satisfies PreviewMessage, preview);
      return () => window.removeEventListener('message', on);
    }
    void loadMenu(true);
    void loadTable();
  }, [loadMenu, loadTable, show]);

  // Yanıt beklenirken sık, yoksa seyrek sorulur; ekran kapalıyken hiç sorulmaz.
  const waiting = !!table && (table.orders.some((o) => o.status === 'pending') || table.requests.some((r) => !r.answered));
  useEffect(() => {
    if (preview) return;
    const id = setInterval(() => document.visibilityState === 'visible' && void loadTable(), waiting ? POLL_BUSY : POLL_IDLE);
    const wake = () => {
      if (document.visibilityState !== 'visible') return;
      void loadMenu();
      void loadTable();
    };
    document.addEventListener('visibilitychange', wake);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [waiting, loadMenu, loadTable]);

  // Telefonun geri tuşu açık pencereyi kapatır, menüden çıkarmaz.
  const open = useCallback((s: SheetId) => {
    setSheet((old) => {
      if (!old && !preview) history.pushState({ sheet: 1 }, '');
      return s;
    });
  }, []);
  const close = useCallback(() => {
    if (!preview && history.state?.sheet) history.back();
    else setSheet(null);
  }, []);
  useEffect(() => {
    const on = () => setSheet(null);
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, []);

  const say = useCallback((text: string) => {
    clearTimeout(toastTimer.current);
    setToast(text);
    toastTimer.current = setTimeout(() => setToast(''), 3200);
  }, []);
  const setCart = useCallback((next: CartLine[]) => {
    keepCart(next);
    if (token) saveCart(token, next);
  }, []);

  const filtered = !!filters.query.trim() || filters.avoid.length > 0 || filters.tags.length > 0;
  const list = useMemo(() => {
    if (!menu) return [];
    if (!filtered) return menu.categories;
    const words = fold(filters.query).split(/\s+/).filter(Boolean);
    return menu.categories.map((c) => ({ ...c, products: c.products.filter((p) => {
      const text = fold(`${p.name} ${p.description} ${c.name}`);
      return words.every((w) => text.includes(w)) && !p.allergens.some((a) => filters.avoid.includes(a)) && filters.tags.every((x) => p.tags.some((y) => tagKey(y) === x));
    }) })).filter((c) => c.products.length);
  }, [menu, filters, filtered]);
  useLayoutEffect(() => {
    if (filtered) window.scrollTo({ top: Math.min(window.scrollY, (document.querySelector<HTMLElement>('.main')?.offsetTop ?? 0)) });
  }, [filtered]);

  if (!menu) {
    if (problem !== 'offline') return <div className="skeleton" aria-busy="true"><i /><i /><i /><i /><i /></div>;
    const t = translator(languageOf(wanted.current ?? navigator.language).code);
    return <div className="offline" role="alert"><p>{t('offline')}</p><button type="button" className="primary" onClick={() => void loadMenu(true)}>{t('retry')}</button></div>;
  }
  const t = translator(menu.lang);
  const theme = THEMES[menu.config.theme];
  const canOrder = !!table?.ordering;
  const model: Model = {
    menu, theme, lang: menu.lang, t, money: moneyFormat(menu.config.currency, menu.lang), table, canOrder, cart, setCart, open, close, say,
    inCart: (id) => cart.reduce((a, l) => a + (l.productId === id ? l.qty : 0), 0),
  };
  const setLanguage = (code: string) => {
    wanted.current = code;
    rememberLanguage(code);
    if (preview) window.parent.postMessage({ type: 'qr-preview-ready', lang: code } satisfies PreviewMessage, preview);
    else void loadMenu();
  };
  const onCall = async (kind: 'waiter' | 'bill') => {
    if (preview) return say(t('previewOnly'));
    setBusy(true);
    try {
      takeTable(await callStaff(kind));
      say(t(`callSent.${kind}`));
    } catch (e) {
      const code = e instanceof ApiError ? e.code : 'OFFLINE';
      say(code === 'GUEST_CALL_WAIT' ? t('callWait') : t(code === 'OFFLINE' ? 'error.OFFLINE' : 'error.OTHER'));
      void loadTable();
    } finally {
      setBusy(false);
    }
  };
  const count = list.reduce((a, c) => a + c.products.length, 0);
  const on = filters.avoid.length + filters.tags.length;
  const product = sheet?.kind === 'product' ? productOf(menu, sheet.id) : undefined;
  const tools = (
    <div className="nav-tools">
      <button type="button" className="round" aria-label={t('search')} aria-expanded={searching} onClick={() => { setSearching(!searching); setFilters({ ...filters, query: '' }); }}><Icon name={searching ? 'close' : 'search'} /></button>
      <button type="button" className="round" aria-label={on ? t('filterOn', { count: on }) : t('filter')} data-n={on || undefined} onClick={() => open({ kind: 'filter' })}><Icon name="filter" /></button>
    </div>
  );
  return (
    <ModelContext value={model}>
      <Header onLanguage={setLanguage} />
      {problem === 'code' ? <p className="notice" role="status">{t('badCode')}</p> : null}
      <div className="main" data-search={searching ? '' : undefined}>
        <div className="sticky">
          <CategoryBar key={menu.config.theme} list={list} tools={tools} />
          {searching ? <input className="search" type="search" enterKeyHint="search" autoFocus value={filters.query} placeholder={t('searchPlaceholder')} aria-label={t('search')} onChange={(e) => setFilters({ ...filters, query: e.target.value })} /> : null}
        </div>
        <main className="menu">
          {filtered ? <p className="found" role="status">{count ? t('found', { count }) : t('nothing')} <button type="button" onClick={() => { setFilters(EMPTY); setSearching(false); }}>{t('showAll')}</button></p> : null}
          <Flow list={list} filtered={filtered} />
          {menu.categories.length ? null : <p className="found">{t('emptyMenu')}</p>}
        </main>
      </div>
      <Footer />
      <ServiceBar onCall={(k) => void onCall(k)} busy={busy} />
      <p className="toast" role="status" data-on={toast ? '' : undefined}>{toast}</p>
      {product ? <Detail key={product.id} p={product} line={sheet?.kind === 'product' ? sheet.line : undefined} /> : null}
      {sheet?.kind === 'cart' ? <Cart onSent={loadTable} onStale={loadMenu} /> : null}
      {sheet?.kind === 'orders' ? <Orders /> : null}
      {sheet?.kind === 'filter' ? <Filter value={filters} onChange={setFilters} count={count} /> : null}
      {sheet?.kind === 'info' ? <Wifi /> : null}
      {sheet?.kind === 'categories' ? <CategorySheet list={list} /> : null}
    </ModelContext>
  );
}

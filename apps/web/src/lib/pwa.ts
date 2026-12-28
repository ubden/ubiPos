import type { TrustView } from '@ubipos/contracts';
import { useEffect } from 'react';
import { create } from 'zustand';
import { api } from './api.ts';

const INSTALLED = 'qa-installed';
interface InstallPrompt extends Event { prompt: () => Promise<void> }
/** Tarayıcı "uygulama olarak kur" sorusuna hazır olduğunda dolar. */
export const useInstall = create<{ prompt: InstallPrompt | null; done: boolean }>(() => ({ prompt: null, done: !!localStorage.getItem(INSTALLED) }));
export const standalone = (): boolean => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
export const platform = (): 'ios' | 'android' | 'desktop' => (/iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) ? 'ios' : /Android/.test(navigator.userAgent) ? 'android' : 'desktop');

const TRUSTED = 'qa-secure';
export const secureUrl = (port: number, path = '/') => `https://${location.hostname}:${port}${path}`;
/** Bu cihaz sertifikamıza güveniyor mu? Güvenmiyorsa istek daha bağlanırken düşer. */
export async function trusts(port: number): Promise<boolean> {
  try {
    await fetch(secureUrl(port, '/api/health'), { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(4000) });
    localStorage.setItem(TRUSTED, '1');
    return true;
  } catch {
    return false;
  }
}

/** Açılmamış ekranların dosyaları boşta iner: zayıf Wi-Fi'da ilk dokunuş da beklemez, sunucu kapalıyken arayüz açılır. */
async function warm(): Promise<void> {
  const all = (await (await fetch('/files.json')).json()) as string[];
  const langs = performance.getEntriesByType('resource').map((r) => /\/(dil-\w+)-/.exec(r.name)?.[1]).filter((x) => !!x);
  const reg = await navigator.serviceWorker.ready;
  reg.active?.postMessage({ type: 'warm', all, want: all.filter((f) => !f.includes('/dil-') || langs.some((l) => f.includes(`/${l}-`))) });
}
/** Bağlantı yoksa gelince yeniden dener. */
const warmSoon = () => void warm().catch(() => window.addEventListener('online', warmSoon, { once: true }));
/** Uygulama öne gelince simgedeki sayı ve eski bildirimler kalkar. */
function seen(): void {
  if (document.visibilityState !== 'visible') return;
  void navigator.clearAppBadge?.().catch(() => {});
  void navigator.serviceWorker?.getRegistration('/').then((r) => r?.getNotifications()).then((all) => {
    for (const n of all ?? []) n.close();
  }).catch(() => {});
}

export type InstallWay = 'installed' | 'prompt' | 'secure' | 'ios' | 'menu' | 'none';
/** Bu cihazda uygulama nasıl kurulur? `securePort`: işletmenin güvenli bağlantısı açıksa kapısı. */
export function useInstallWay(securePort: number | null | undefined): InstallWay {
  const { prompt, done } = useInstall();
  // Tarayıcı demosunda kurulacak bir şey yoktur.
  if (!document.querySelector('link[rel=manifest]')) return 'none';
  if (standalone() || done) return 'installed';
  if (prompt) return 'prompt';
  const on = platform();
  if (on === 'desktop') return 'none';
  if (!window.isSecureContext && securePort) return 'secure';
  return on === 'ios' ? 'ios' : 'menu';
}

export function initPwa(): void {
  // Güncellemeden sonra eski ekran parçası bulunamazsa sayfa bir kez yenilenir.
  window.addEventListener('vite:preloadError', (e) => {
    if (Date.now() - Number(sessionStorage.getItem('qa-reload') ?? 0) < 10_000) return;
    e.preventDefault();
    sessionStorage.setItem('qa-reload', String(Date.now()));
    location.reload();
  });
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    // Tarayıcı soruyorsa uygulama bu cihazda kurulu değildir (ya da kaldırılmıştır).
    localStorage.removeItem(INSTALLED);
    useInstall.setState({ prompt: e as InstallPrompt, done: false });
  });
  const installed = () => {
    localStorage.setItem(INSTALLED, '1');
    useInstall.setState({ prompt: null, done: true });
  };
  window.addEventListener('appinstalled', installed);
  if (standalone()) {
    installed();
    if (location.pathname === '/install') history.replaceState(null, '', `/${location.search}`);
  }
  if (import.meta.env.PROD && 'serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').then(() => setTimeout(warmSoon, 4000)).catch(() => {});
  document.addEventListener('visibilitychange', seen);
  seen();
  // Sertifikası kurulu telefon eski adresten açılırsa güvenli adrese geçer.
  if (location.protocol === 'http:' && !standalone() && localStorage.getItem(TRUSTED))
    void api.get<TrustView>('/trust').then(async (v) => {
      if (v.securePort && (await trusts(v.securePort))) location.replace(secureUrl(v.securePort, location.pathname + location.search));
    }).catch(() => {});
}

export type PushState = 'unsupported' | 'insecure' | 'install' | 'denied' | 'off' | 'on';
const registration = () => navigator.serviceWorker.getRegistration('/');
export async function pushState(): Promise<PushState> {
  if (!window.isSecureContext) return 'insecure';
  if (platform() === 'ios' && !standalone()) return 'install';
  const reg = 'serviceWorker' in navigator && 'PushManager' in window ? await registration() : undefined;
  if (!reg) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return (await reg.pushManager.getSubscription()) ? 'on' : 'off';
}
const toKey = (text: string) => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
const same = (a: ArrayBuffer | null, b: Uint8Array) => !!a && a.byteLength === b.length && new Uint8Array(a).every((x, i) => x === b[i]);
/** Aboneliği kurar ya da tazeler; aynı cihazda kişi değişince bildirim yeni kişiye döner. */
export async function pushOn(): Promise<void> {
  const reg = await registration();
  if (!reg || (await Notification.requestPermission()) !== 'granted') return;
  const key = toKey((await api.get<{ key: string }>('/push/key')).key);
  let sub = await reg.pushManager.getSubscription();
  if (sub && !same(sub.options.applicationServerKey, key)) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const { endpoint, keys } = sub.toJSON();
  await api.put('/push/subscription', { endpoint, p256dh: keys?.p256dh, auth: keys?.auth });
}
export async function pushOff(): Promise<void> {
  const sub = await (await registration())?.pushManager.getSubscription();
  if (!sub) return;
  await api.post('/push/unsubscribe', { endpoint: sub.endpoint });
  await sub.unsubscribe();
}

/** Kasa, mutfak ve ortak terminalin ekranı kendiliğinden kapanmaz (güvenli adreste). */
export function useAwake(on: boolean): void {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | undefined;
    let done = false;
    const ask = () => {
      if (document.visibilityState !== 'visible') return;
      void navigator.wakeLock.request('screen').then((l) => {
        if (done) void l.release();
        else lock = l;
      }).catch(() => {});
    };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => {
      done = true;
      document.removeEventListener('visibilitychange', ask);
      void lock?.release();
    };
  }, [on]);
}

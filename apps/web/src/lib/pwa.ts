import type { TrustView } from '@ubipos/contracts';
import { useEffect } from 'react';
import { create } from 'zustand';
import { api } from './api.ts';

interface InstallPrompt extends Event { prompt: () => Promise<void> }
/** Tarayıcı "uygulama olarak kur" sorusuna hazır olduğunda dolar. */
export const useInstall = create<{ prompt: InstallPrompt | null }>(() => ({ prompt: null }));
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
    useInstall.setState({ prompt: e as InstallPrompt });
  });
  window.addEventListener('appinstalled', () => useInstall.setState({ prompt: null }));
  if (import.meta.env.PROD && 'serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').catch(() => {});
  // Sertifikası kurulu telefon eski adresten açılırsa güvenli adrese geçer.
  if (location.protocol === 'http:' && localStorage.getItem(TRUSTED))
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

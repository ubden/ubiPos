/**
 * Yalnız güvenli adreste çalışır. İki işi vardır: kilitli ekran bildirimi ve sunucu kapalıyken arayüzün yine açılması.
 * Veri (/api) hiçbir zaman önbelleğe alınmaz; ekranda görülen her şey sunucudan gelir.
 */
const CACHE = 'ubipos-1';
const APPLE = /iPhone|iPad|Macintosh.*Safari/.test(navigator.userAgent) && !/Chrome|Edg/.test(navigator.userAgent);

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

async function page(request) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(request, { signal: AbortSignal.timeout(4000) });
    if (res.ok) await cache.put('/', res.clone());
    return res;
  } catch (err) {
    const old = await cache.match('/');
    if (old) return old;
    throw err;
  }
}
/** Sürümlü dosyalar değişmez: bir kez indirilir. */
async function asset(request) {
  const cache = await caches.open(CACHE);
  const old = await cache.match(request);
  if (old) return old;
  const res = await fetch(request);
  if (res.ok) await cache.put(request, res.clone());
  return res;
}
/** Sayfa boşta kalınca bu sürümün dosyalarını indirir, eski sürümünkileri siler. */
async function warm({ all, want }) {
  const cache = await caches.open(CACHE);
  const have = new Set((await cache.keys()).map((r) => new URL(r.url).pathname));
  if (!have.has('/')) await cache.add('/');
  for (const f of want) if (!have.has(f)) await cache.add(f);
  for (const f of have) if (f.startsWith('/assets/') && !all.includes(f)) await cache.delete(f);
}
self.addEventListener('message', (e) => e.data?.type === 'warm' && e.waitUntil(warm(e.data).catch(() => {})));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api') || url.pathname.startsWith('/ws')) return;
  if (e.request.mode === 'navigate') e.respondWith(page(e.request));
  else if (url.pathname.startsWith('/assets/')) e.respondWith(asset(e.request));
});

self.addEventListener('push', (e) => e.waitUntil((async () => {
  const m = e.data ? e.data.json() : { title: 'ubiPos', body: '' };
  const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  // Ekran açıkken uygulamanın kendi uyarısı yeter. Safari her bildirimi göstermeyi şart koşar.
  if (!APPLE && m.tag !== 'test' && open.some((c) => c.visibilityState === 'visible')) return;
  await self.registration.showNotification(m.title, { body: m.body, icon: '/icon-192.png', badge: '/badge.png', vibrate: [150, 80, 150], data: { url: m.url || '/' }, ...(m.tag ? { tag: m.tag, renotify: true } : {}) });
  await self.navigator.setAppBadge?.((await self.registration.getNotifications()).length).catch(() => {});
})()));
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const { url } = e.notification.data;
    const [open] = await self.clients.matchAll({ type: 'window' });
    if (!open) return self.clients.openWindow(url);
    await open.focus();
    open.postMessage({ type: 'open', url });
  })());
});

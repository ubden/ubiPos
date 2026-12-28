/**
 * Geliştirme verisi: boş sunucuyu, kurulum ekranındaki "Demo verisiyle dene" seçeneğiyle kurar.
 * Yalnızca yerel deneme içindir. Deneme PIN'leri: sahip 1234, garson 1111, kasiyer 2222, mutfak 3333, kurye 4444.
 * Kullanım: node scripts/demo.ts [TR|DE] [sunucu adresi] [tr|en|de] [restaurant|cafe|fast_food]   (dil yazılmazsa ülkenin dili)
 */
import { randomUUID } from 'node:crypto';

const country = process.argv[2] === 'DE' ? 'DE' : 'TR';
const base = process.argv[3] ?? 'http://localhost:4100';
const language = process.argv[4] ?? (country === 'DE' ? 'de' : 'tr');
async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await fetch(`${base}/api${url}`, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), 'x-command-id': randomUUID() }, ...(body ? { body: JSON.stringify(body) } : {}) });
  if (!r.ok) throw new Error(`${method} ${url}: ${r.status} ${await r.text()}`);
  return (await r.json()) as T;
}
if ((await call<{ setupDone: boolean }>('GET', '/bootstrap')).setupDone) {
  console.log('Sunucu zaten kurulu. Baştan başlamak için sunucuyu durdurup data klasörünü silin.');
  process.exit(1);
}
await call('POST', '/setup/demo', { language, country, ownerName: 'Deniz', ownerPin: '1234', menu: process.argv[5] ?? 'restaurant' });
console.log('Demo hazır.');

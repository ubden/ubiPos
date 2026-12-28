/**
 * Geliştirme verisi: boş sunucuyu kurar, personel ekler ve birkaç masa açar.
 * Yalnızca yerel deneme içindir. Deneme PIN'leri: sahip 1234, garson 1111, kasiyer 2222, mutfak 3333, kurye 4444.
 * Kullanım: node scripts/demo.ts [TR|DE] [sunucu adresi]
 */
import { randomUUID } from 'node:crypto';

const country = process.argv[2] === 'DE' ? 'DE' : 'TR';
const base = process.argv[3] ?? 'http://localhost:4100';
let cookie = '';
async function call<T = any>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await fetch(`${base}/api${url}`, { method, headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), cookie, 'x-command-id': randomUUID() }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const set = r.headers.getSetCookie();
  if (set.length) cookie = [...new Map([...cookie.split('; ').filter(Boolean), ...set.map((c) => c.split(';')[0] as string)].map((c) => [c.split('=')[0], c])).values()].join('; ');
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${url}: ${r.status} ${text}`);
  return (text ? JSON.parse(text) : null) as T;
}
const boot = await call('GET', '/bootstrap');
if (boot.setupDone) {
  console.log('Sunucu zaten kurulu. Baştan başlamak için sunucuyu durdurup data klasörünü silin.');
  process.exit(1);
}
const lang = country === 'DE' ? 'de' : 'tr';
await call('POST', '/auth/self-pair', { name: 'Demo' });
const { ownerId } = await call('POST', '/setup', {
  language: lang, country, venueName: country === 'DE' ? 'Lindenhof' : 'Çınaraltı', venueType: 'restaurant', ownerName: 'Deniz', ownerPin: '1234',
  areas: country === 'DE' ? [{ name: 'Gastraum', tables: 12 }, { name: 'Garten', tables: 8 }] : [{ name: 'Salon', tables: 12 }, { name: 'Bahçe', tables: 8 }], sampleMenu: 'restaurant', printer: { name: 'Fiş', kind: 'virtual', address: '', widthDots: 576 },
});
await call('POST', '/auth/login', { userId: ownerId, pin: '1234' });
const roles = await call('GET', '/roles');
const people = [['Elif', 'waiter', '1111', '#0f8b8d'], ['Kerem', 'cashier', '2222', '#a23b72'], ['Mutfak', 'kitchen', '3333', '#b23a2e'], ['Ali', 'courier', '4444', '#6b5bd2']] as const;
for (const [name, key, pin, color] of people) await call('PUT', `/users/${randomUUID()}`, { name, color, roleId: roles.find((r: any) => r.key === key).id, pin });
const cat = await call('GET', '/catalog');
const floor = await call('GET', '/floor');
const plain = cat.products.filter((p: any) => !p.openPrice && p.modifierGroupIds.every((g: string) => (cat.modifierGroups.find((x: any) => x.id === g)?.min ?? 0) === 0));
const pick = (n: number) => Array.from({ length: n }, () => plain[Math.floor(Math.random() * plain.length)]);
for (const [i, n] of [[0, 3], [2, 5], [5, 2], [7, 4], [13, 3]] as const) {
  const id = randomUUID();
  await call('POST', '/orders', { id, type: 'dine_in', tableId: floor.tables[i].id, guests: 1 + (i % 4) });
  await call('POST', `/orders/${id}/lines`, { lines: pick(n).map((p: any) => ({ id: randomUUID(), productId: p.id, qty: 1000 * (1 + Math.floor(Math.random() * 2)) })) });
  if (i !== 7) await call('POST', `/orders/${id}/send`, { hold: false });
  if (i === 5) await call('POST', `/orders/${id}/pre-bill`, {});
}
// Paket servis: bir kurye ve her durumdan bir sipariş.
const courier = randomUUID();
await call('PUT', `/couriers/${courier}`, { name: 'Ali', phone: country === 'DE' ? '0151 2345678' : '0532 000 11 22', userId: (await call('GET', '/users')).find((u: any) => u.name === 'Ali').id });
const homes = country === 'DE'
  ? [['Lena Vogt', '030 1234567', 'Ahornweg 12', 'Pankow'], ['Jonas Beck', '0171 5556677', 'Seestr. 4', 'Wedding'], ['Mira Kaya', '0160 9988776', 'Gartenstr. 31', 'Mitte'], ['', '', '', '']]
  : [['Zeynep Arslan', '0532 111 22 33', 'Gül Sokak 5, Daire 8', 'Moda'], ['Mert Demir', '0533 444 55 66', 'Çam Caddesi 19/3', 'Fenerbahçe'], ['Ece Yıldız', '0544 777 88 99', 'Lale Sokak 2', 'Göztepe'], ['', '', '', '']];
for (const [i, [customerName, phone, address, district]] of homes.entries()) {
  const id = randomUUID();
  await call('PUT', `/deliveries/${id}`, { type: address ? 'delivery' : 'takeaway', customerName, phone, address, district, newCustomerId: randomUUID(), newAddressId: randomUUID(), expectedMethodId: 'pay-cash' });
  await call('POST', `/orders/${id}/lines`, { lines: pick(2).map((p: any) => ({ id: randomUUID(), productId: p.id })) });
  await call('POST', `/orders/${id}/send`, { hold: false });
  if (i === 1) await call('POST', `/deliveries/${id}/move`, { status: 'ready' });
  if (i === 2) await call('POST', '/deliveries/assign', { orderIds: [id], courierId: courier, leave: true });
}
console.log('Demo hazır.');

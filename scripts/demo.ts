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

// Stok: malzemeler, iki depo, bir alış ve birkaç reçete. Açılan masalar gönderilince stok düşer.
const de = lang === 'de';
const KG = 1_000_000;
/** [ad, birim, grup, alınan miktar, tutar TRY, tutar EUR, kritik seviye, paket adı, paketteki miktar] */
const GOODS: [[string, string], string, [string, string], number, number, number, number, [string, string]?, number?][] = [
  [['Dana kıyma', 'Rinderhack'], 'g', ['Et', 'Fleisch'], 8 * KG, 5200, 88, 3 * KG], [['Tavuk göğsü', 'Hähnchenbrust'], 'g', ['Et', 'Fleisch'], 6 * KG, 1620, 54, 2 * KG], [['Antrikot', 'Entrecôte'], 'g', ['Et', 'Fleisch'], 4 * KG, 4400, 128, KG],
  [['Kırmızı mercimek', 'Rote Linsen'], 'g', ['Kuru gıda', 'Trockenware'], 5 * KG, 300, 14, KG], [['Pirinç', 'Reis'], 'g', ['Kuru gıda', 'Trockenware'], 25 * KG, 1750, 42, 5 * KG, ['Çuval', 'Sack'], 25 * KG], [['Kahve çekirdeği', 'Kaffeebohnen'], 'g', ['Bar', 'Bar'], 3 * KG, 2100, 51, KG],
  [['Domates', 'Tomaten'], 'g', ['Sebze', 'Gemüse'], 10 * KG, 450, 24, 3 * KG, ['Kasa', 'Kiste'], 10 * KG], [['Patates', 'Kartoffeln'], 'g', ['Sebze', 'Gemüse'], 20 * KG, 500, 18, 5 * KG, ['Çuval', 'Sack'], 20 * KG], [['Limon', 'Zitronen'], 'pcs', ['Sebze', 'Gemüse'], 40_000, 240, 12, 50_000],
  [['Süt', 'Milch'], 'ml', ['Bar', 'Bar'], 12 * KG, 480, 13.2, 4 * KG, ['Koli', 'Karton'], 12 * KG], [['Kola 33 cl', 'Cola 0,33 l'], 'pcs', ['İçecek', 'Getränke'], 48_000, 1440, 28.8, 24_000, ['Koli', 'Karton'], 24_000], [['Maden suyu şişe', 'Sprudelflasche'], 'pcs', ['İçecek', 'Getränke'], 48_000, 480, 16.8, 24_000, ['Kasa', 'Kiste'], 24_000],
];
const at = de ? 1 : 0;
const goods = GOODS.map(([name, unit, group, qty, tl, eur, minLevel, pack, packSize]) => ({ id: randomUUID(), name: name[at], unit, group: group[at], qty, cost: Math.round((de ? eur : tl) * 100), minLevel, packName: pack?.[at] ?? '', packSize: packSize ?? null }));
for (const { id, qty: _q, cost: _c, ...g } of goods) await call('PUT', `/stock/ingredients/${id}`, g);
await call('PUT', `/stock/warehouses/${randomUUID()}`, { name: 'Bar' });
const depot = (await call('GET', '/stock')).warehouses.find((w: any) => w.isDefault).id;
const supplierId = randomUUID();
await call('PUT', `/stock/suppliers/${supplierId}`, { name: de ? 'Großmarkt Nord' : 'Hal Gıda', phone: '' });
await call('POST', '/stock/purchases', { id: randomUUID(), supplierId, warehouseId: depot, invoiceNo: 'D-1001', lines: goods.map((g) => ({ ingredientId: g.id, qty: g.qty, cost: g.cost })) });
/** Ürün adı → [malzeme sırası, bir porsiyona giren miktar, kayıp]. */
const RECIPES: [[string, string], [number, number, number?][]][] = [
  [['Izgara köfte', 'Gegrillte Köfte'], [[0, 200_000, 500], [6, 80_000, 1000], [4, 90_000]]], [['Adana kebap', 'Adana Kebap'], [[0, 220_000, 500], [6, 100_000, 1000]]], [['Tavuk şiş', 'Hähnchenspieß'], [[1, 220_000, 800], [4, 90_000]]], [['Dana antrikot', 'Entrecôte'], [[2, 300_000, 700], [7, 200_000, 1500]]],
  [['Mercimek çorbası', 'Linsensuppe'], [[3, 60_000], [8, 500]]], [['Patates kızartması', 'Pommes frites'], [[7, 250_000, 1500]]], [['Türk kahvesi', 'Türkischer Mokka'], [[5, 8000]]], [['Espresso', 'Espresso'], [[5, 9000]]], [['Latte', 'Latte macchiato'], [[5, 9000]]], [['Cappuccino', 'Cappuccino'], [[5, 9000]]],
  [['Kola', 'Cola'], [[10, 1000]]], [['Maden suyu', 'Sprudelwasser'], [[11, 1000]]], [['Ev yapımı limonata', 'Hausgemachte Limonade'], [[8, 2000]]], [['Sütlaç', 'Milchreis'], [[9, 200_000], [4, 30_000]]],
];
const itemsOf = (list: [number, number, number?][]) => ({ items: list.map(([i, qty, wasteBp = 0]) => ({ id: randomUUID(), ingredientId: goods[i]?.id, qty, wasteBp })) });
for (const [name, list] of RECIPES) {
  const p = cat.products.find((x: any) => x.name === name[at]);
  if (p) await call('PUT', `/stock/recipes/product/${p.id}`, itemsOf(list));
}
const milk = cat.modifierGroups.flatMap((g: any) => g.modifiers).find((m: any) => m.name === (de ? 'Vollmilch' : 'Tam yağlı süt'));
if (milk) await call('PUT', `/stock/recipes/modifier/${milk.id}`, itemsOf([[9, 180_000]]));

const plain = cat.products.filter((p: any) => !p.openPrice && p.modifierGroupIds.every((g: string) => (cat.modifierGroups.find((x: any) => x.id === g)?.min ?? 0) === 0));
const pick = (n: number) => Array.from({ length: n }, () => plain[Math.floor(Math.random() * plain.length)]);
for (const [i, n] of [[0, 3], [2, 5], [5, 2], [7, 4], [13, 3]] as const) {
  const id = randomUUID();
  await call('POST', '/orders', { id, type: 'dine_in', tableId: floor.tables[i].id, guests: 1 + (i % 4) });
  await call('POST', `/orders/${id}/lines`, { lines: pick(n).map((p: any) => ({ id: randomUUID(), productId: p.id, qty: 1000 * (1 + Math.floor(Math.random() * 2)) })) });
  if (i !== 7) await call('POST', `/orders/${id}/send`, { hold: false });
  if (i === 5) await call('POST', `/orders/${id}/pre-bill`, {});
}
// Şimdiden başlayarak akşama yayılan rezervasyonlar; numaralar uydurmadır.
const quarter = Math.ceil(Date.now() / 900_000) * 900_000;
for (const [i, [name, guests, after, note]] of ([['Ayşe Demir', 4, 45, ''], ['Murat Kaya', 2, 60, 'Cam kenarı'], ['Lena Hoffmann', 6, 90, ''], ['Can Yıldız', 3, 150, 'Doğum günü'], ['Zeynep Arslan', 8, 180, '']] as const).entries()) {
  await call('PUT', `/reservations/${randomUUID()}`, { name, guests, startAt: quarter + after * 60_000, note: de ? '' : note, phone: de ? `030 1234 50${i}0` : `0532 000 00 ${i}0` });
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

/**
 * Hız ölçümü: bir yıllık satış ve 30 bağlı cihazla komut süresi, masa kapanınca diğer ekranlara yansıma süresi.
 * Kullanım: node apps/server/test/bench.ts [cihaz=30] [günlük adisyon=250]   (geçici klasörde çalışır, var olan veriye dokunmaz)
 */
import { type ChildProcess, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import Database from 'better-sqlite3';
import { WebSocket } from 'ws';

const DEVICES = Number(process.argv[2] ?? 30);
const PER_DAY = Number(process.argv[3] ?? 250);
const PORT = 4199; // 4190 olmaz: fetch bu kapıyı yasaklı sayar
const base = `http://127.0.0.1:${PORT}`;
/** UBIPOS_BENCH_DIR verilirse bir yıllık veri orada saklanır ve sonraki ölçümde yeniden kullanılır. */
const keep = process.env.UBIPOS_BENCH_DIR;
const ready = !!keep && existsSync(join(keep, 'ubipos.db'));
const dir = keep ?? mkdtempSync(join(tmpdir(), 'qr-bench-'));
const db = join(dir, 'ubipos.db');
let child: ChildProcess;

async function start(): Promise<void> {
  child = spawn(process.execPath, [...(process.env.UBIPOS_BENCH_NODE?.split(' ') ?? []), join(import.meta.dirname, '../src/main.ts')], { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, UBIPOS_DATA_DIR: dir, UBIPOS_PORT: String(PORT), UBIPOS_GUEST_PORT: '0', UBIPOS_HOST: '127.0.0.1', UBIPOS_LOG: 'error' } });
  child.once('exit', (code) => code && console.log(`Sunucu kapandı: ${code}`));
  for (let i = 0; i < 300; i++) {
    if (await fetch(`${base}/api/health`).then((r) => r.ok, () => false)) return;
    await sleep(150);
  }
  throw new Error('sunucu açılmadı');
}
const stop = () => new Promise<void>((r) => {
  child.once('exit', () => r());
  child.kill();
});

class Client {
  jar = new Map<string, string>();
  get cookie() {
    return [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ');
  }
  async call<T = any>(method: string, url: string, body?: unknown, into?: number[]): Promise<T> {
    const at = performance.now();
    const r = await fetch(`${base}/api${url}`, { method, headers: { cookie: this.cookie, 'x-command-id': randomUUID(), ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const text = await r.text();
    into?.push(performance.now() - at);
    for (const c of r.headers.getSetCookie()) {
      const [k, v] = (c.split(';')[0] as string).split('=');
      this.jar.set(k as string, v as string);
    }
    if (!r.ok) throw new Error(`${method} ${url}: ${r.status} ${text}`);
    return JSON.parse(text) as T;
  }
}
const show = (name: string, v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  const q = (p: number) => (s[Math.min(s.length - 1, Math.floor(s.length * p))] ?? 0).toFixed(1).padStart(7);
  console.log(`${name.padEnd(34)} ${String(s.length).padStart(6)} ölçüm   orta ${q(0.5)}   %95 ${q(0.95)}   %99 ${q(0.99)}   en uzun ${q(1)} ms`);
};

/** Örnek adisyonlar geçmiş günlere çoğaltılır; kimlikler ve tarihler kaydırılır. Kimlikler gerçek kullanımdaki gibi (UUIDv7) zamanla artar, satırlar eskiden yeniye yazılır. */
function yearOfSales(sampleOrders: number): number {
  const d = new Database(db);
  d.pragma('synchronous = OFF');
  d.pragma('foreign_keys = OFF');
  const links = new Set(['order_id', 'bill_id', 'line_id', 'order_line_id', 'origin_order_id', 'split_from_id']);
  const copies = Math.ceil(PER_DAY / sampleOrders);
  d.exec(`create temp table n as with recursive c(i) as (select 1 union all select i + 1 from c where i < ${365 * copies}) select i, 365 - (i - 1) / ${copies} as day from c`);
  d.transaction(() => {
    for (const table of ['orders', 'order_lines', 'bills', 'bill_lines', 'payments', 'kitchen_tickets', 'line_events', 'print_jobs', 'audit_log', 'stock_movements']) {
      const cols = (d.pragma(`table_info(${table})`) as { name: string }[]).map((c) => c.name).filter((c) => c !== 'seq');
      const pick = cols.map((c) => (c === 'id' || links.has(c) ? `printf('%06d-', n.i) || t.${c}` : c === 'business_date' ? "date(t.business_date, '-' || n.day || ' days')" : c === 'dedupe_key' || c === 'event_key' ? `t.${c} || '-' || n.i` : c === 'at' || c.endsWith('_at') ? `t.${c} - n.day * 86400000` : `t.${c}`));
      d.exec(`insert into ${table} (${cols.join(',')}) select ${pick.join(',')} from n cross join (select * from ${table}) t`);
    }
  })();
  d.exec('analyze');
  const total = d.prepare('select count(*) c from bills').get() as { c: number };
  d.close();
  return total.c;
}

try {
  await start();
  const owner = new Client();
  await owner.call('POST', '/auth/self-pair', { name: 'Ölçüm' });
  const ownerId = ready ? (await owner.call('GET', '/bootstrap')).users[0].id : (await owner.call('POST', '/setup', { language: 'tr', country: 'TR', venueName: 'Ölçüm', venueType: 'restaurant', ownerName: 'A', ownerPin: '1234', areas: [{ name: 'Salon', tables: 60 }], sampleMenu: 'restaurant', printer: { name: 'Sanal', kind: 'virtual', address: '', widthDots: 576 } })).ownerId;
  await owner.call('POST', '/auth/login', { userId: ownerId, pin: '1234' });
  const cat = await owner.call('GET', '/catalog');
  const products = cat.products.filter((p: any) => !p.openPrice && p.modifierGroupIds.length === 0);
  const cash = (await owner.call('GET', '/payment-methods')).find((m: any) => m.kind === 'cash').id;
  const tables = (await owner.call('GET', '/floor')).tables;
  const cycle = async (c: Client, tableId: string, i: number, pause: () => Promise<unknown>, t: Record<string, number[]>, onPaid?: (at: number) => void) => {
    // Yarıda kesilen önceki ölçümden açık kalan adisyon varsa ona devam edilir.
    const { id } = await c.call('POST', '/orders', { id: randomUUID(), type: 'dine_in', tableId, guests: 2 }, t.command);
    for (let k = 0; k < 2; k++) {
      await pause();
      await c.call('POST', `/orders/${id}/lines`, { lines: [0, 1].map((x) => ({ id: randomUUID(), productId: products[(i * 7 + k * 2 + x) % products.length].id, qty: 1000 })) }, t.command);
    }
    await pause();
    await c.call('POST', `/orders/${id}/send`, { hold: false }, t.command);
    await pause();
    const { remaining } = await c.call('GET', `/orders/${id}/quote`, undefined, t.read);
    onPaid?.(performance.now());
    await c.call('POST', `/orders/${id}/settle`, { billId: randomUUID(), payments: [{ id: randomUUID(), methodId: cash, amount: remaining, tendered: remaining, tip: 0, tipFor: 'staff' }], expectedTotal: remaining, allowPartial: false, printReceipt: true }, t.settle);
  };
  if (!ready) {
    // Her ürün üç malzeme düşer; stok hareketi de ölçüme girer.
    const goods = Array.from({ length: 24 }, (_, i) => ({ id: randomUUID(), name: `Malzeme ${i + 1}`, unit: 'g', costPerThousand: 20_000 + i * 500 }));
    for (const g of goods) await owner.call('PUT', `/stock/ingredients/${g.id}`, g);
    for (const [i, p] of products.entries()) await owner.call('PUT', `/stock/recipes/product/${p.id}`, { items: [0, 5, 11].map((k) => ({ id: randomUUID(), ingredientId: goods[(i + k) % goods.length]?.id, qty: 80_000 })) });
    for (let i = 0; i < 5; i++) await cycle(owner, tables[0].id, i, async () => {}, {});
    await sleep(800);
    await stop();
    const at = performance.now();
    const bills = yearOfSales(5);
    console.log(`Geçmiş: ${bills} hesap, ${(statSync(db).size / 1e6).toFixed(0)} MB (${((performance.now() - at) / 1000).toFixed(1)} sn)`);
    await start();
  }
  const alone: Record<string, number[]> = { command: [], settle: [], read: [] };
  const plan: number[] = [];
  for (let i = 0; i < 12; i++) {
    await cycle(owner, tables[59].id, i, async () => {}, alone);
    await owner.call('GET', '/floor', undefined, plan);
  }
  console.log('\nTek cihaz');
  show('Sipariş komutu', alone.command as number[]);
  show('Ödeme alma', alone.settle as number[]);
  show('Masa planı okuma', plan);

  const devices = Array.from({ length: DEVICES }, () => new Client());
  for (const c of devices) {
    await c.call('POST', '/auth/self-pair', { name: 'Telefon' });
    await c.call('POST', '/auth/login', { userId: ownerId, pin: '1234' });
  }
  /** Ödeme düğmesine basıldığı andan, masanın diğer cihazlarda boş görünmesine kadar geçen süre. */
  const paid = new Map<string, { at: number; seen: Set<number> }>();
  let seen: number[] = [];
  let reloads = 0;
  const sockets = devices.map((c, i) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`, { headers: { cookie: c.cookie } });
    ws.on('message', (raw) => {
      const m = JSON.parse(raw.toString());
      if (m.type !== 'floor') return;
      if (!m.tables) reloads++;
      const now = performance.now();
      for (const t of m.tables ?? []) {
        const p = paid.get(t.id);
        if (!p || t.order || p.seen.has(i)) continue;
        p.seen.add(i);
        seen.push(now - p.at);
      }
    });
    return ws;
  });
  await Promise.all(sockets.map((s) => new Promise((r) => s.once('open', r))));

  if (DEVICES) for (const [title, think, seconds] of [[`Yoğun saat (${DEVICES} cihaz, cihaz başına ~3 sn'de bir işlem)`, 3000, 24], [`Zorlama (cihaz başına ~0,5 sn'de bir işlem)`, 500, 10]] as const) {
    const t: Record<string, number[]> = { command: [], settle: [], read: [] };
    seen = [];
    reloads = 0;
    paid.clear();
    const until = performance.now() + seconds * 1000;
    await Promise.all(devices.map(async (c, i) => {
      await sleep(Math.random() * think);
      while (performance.now() < until) {
        const table = tables[i].id;
        await cycle(c, table, i, () => sleep(think * (0.5 + Math.random())), t, (at) => paid.set(table, { at, seen: new Set() }));
        await sleep(think * (0.5 + Math.random()));
        paid.delete(table);
      }
    }));
    await sleep(500);
    console.log(`\n${title}`);
    show('Sipariş komutu', t.command as number[]);
    show('Ödeme alma', t.settle as number[]);
    show('Hesap özeti okuma', t.read as number[]);
    show('Kapanan masa diğer ekranda boş', seen);
    if (reloads) console.log(`Planı baştan isteyen: ${reloads}`);
  }
  for (const s of sockets) s.close();
} finally {
  await stop().catch(() => {});
  if (!keep) rmSync(dir, { recursive: true, force: true });
}

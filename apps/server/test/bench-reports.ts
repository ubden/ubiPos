/**
 * Raporların yıllık veriyle hızı ve rapor hazırlanırken satış komutlarının gecikmesi.
 * Önce `UBIPOS_BENCH_DIR=<klasör> node apps/server/test/bench.ts 1` ile bir yıllık satış üretilir; bu dosya aynı klasöre indirim, iptal, paket, reçete ve stok hareketi ekleyip ölçer.
 * Kullanım: UBIPOS_BENCH_DIR=<klasör> node apps/server/test/bench-reports.ts
 */
import { type ChildProcess, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { REPORT_NAMES } from '@ubipos/contracts';
import { addDays } from '@ubipos/core';
import Database from 'better-sqlite3';

const dir = process.env.UBIPOS_BENCH_DIR;
if (!dir) throw new Error('UBIPOS_BENCH_DIR gerekir');
const file = join(dir, 'ubipos.db');
const PORT = 4198;
const base = `http://127.0.0.1:${PORT}/api`;
const seconds = (at: number) => ((performance.now() - at) / 1000).toFixed(2);

/** Örnek satış tek tiptir; raporların ağır yollarını da ölçmek için çeşitlendirilir. Bir kez yapılır. */
function enrich(): void {
  const d = new Database(file);
  // Kurulu programda sorgu istatistiği yoktur; ölçüm onunla aynı koşulda yapılır.
  d.exec('drop table if exists sqlite_stat1; drop table if exists sqlite_stat4');
  if (d.prepare("select 1 from ingredients where id = 'bench-0'").get()) return void d.close();
  const at = performance.now();
  d.pragma('synchronous = OFF');
  d.pragma('foreign_keys = OFF');
  const guards = d.prepare("select name, sql from sqlite_master where type = 'trigger'").all() as { name: string; sql: string }[];
  for (const g of guards) d.exec(`drop trigger ${g.name}`);
  const owner = d.prepare('select id from users limit 1').pluck().get() as string;
  d.transaction(() => {
    for (let i = 0; i < 8; i++) d.prepare("insert into users (id, name, color, role_id, pin_hash, grants, denies, created_at) select ?, ?, color, role_id, pin_hash || ?, '[]', '[]', created_at from users where id = ?").run(`w${i}`, `Garson ${i}`, i, owner);
    for (let i = 0; i < 3; i++) d.prepare('insert into couriers (id, name) values (?, ?)').run(`k${i}`, `Kurye ${i}`);
    d.exec('create temp table seat as select row_number() over (order by id) - 1 as i, id from tables');
    d.exec(`update orders set waiter_id = 'w' || (rowid % 8), guests = rowid % 5, table_id = (select seat.id from seat where seat.i = orders.rowid % 40), type = case when rowid % 10 < 6 then 'dine_in' when rowid % 10 < 8 then 'quick' else 'delivery' end where status = 'closed'`);
    d.exec(`update orders set table_id = null where type <> 'dine_in'`);
    d.exec(`insert into deliveries (order_id, status, district, courier_id, platform, fee, left_at, delivered_at, created_at) select id, 'delivered', 'Semt ' || (rowid % 12), 'k' || (rowid % 3), case rowid % 3 when 0 then 'yemek' else '' end, 2500, opened_at + 1200000, opened_at + 2400000, opened_at from orders where type = 'delivery' and status = 'closed'`);
    d.exec(`update bills set waiter_id = 'w' || (rowid % 8), guest_count = rowid % 5`);
    // Hesapların onda birinde indirim, yirmide birinde ikram.
    d.exec(`update bill_lines set discount = list / 10, total = list - list / 10 where bill_id in (select id from bills where rowid % 10 = 3)`);
    d.exec(`update bill_lines set comp = list, total = 0, discount = 0 where rowid % 3 = 0 and bill_id in (select id from bills where rowid % 20 = 7)`);
    d.exec(`update bills set (discount, comps, total) = (select sum(discount), sum(comp), sum(total) from bill_lines l where l.bill_id = bills.id) where rowid % 10 = 3 or rowid % 20 = 7`);
    d.exec(`insert into audit_log (at, business_date, user_id, action, entity, entity_id, details) select created_at, business_date, waiter_id, 'order.discount', 'order', order_id, '{"reason":"tanıdık"}' from bills where rowid % 10 = 3`);
    d.exec(`insert into line_events (id, order_id, line_id, kind, qty, amount, reason, user_id, at, business_date) select 'v' || l.rowid, l.order_id, l.id, 'void', 1000, l.unit_price, 'Neden ' || (l.rowid % 6), o.waiter_id, l.created_at, o.business_date from order_lines l join orders o on o.id = l.order_id where l.rowid % 30 = 0`);
    d.exec("update order_lines set list_price = unit_price * 2 where rowid % 12 = 0");
    for (let i = 0; i < 60; i++) d.prepare("insert into ingredients (id, name, unit, cost_per_thousand) values (?, ?, 'g', ?)").run(`bench-${i}`, `Malzeme ${i}`, 3000 + i * 700);
    const modifiers = d.prepare('select id, group_id g, name from modifiers limit 6').all() as { id: string; g: string; name: string }[];
    const add = d.prepare('insert into recipe_items (id, owner_kind, owner_id, ingredient_id, qty, waste_bp) values (?, ?, ?, ?, 45000, 500)');
    (d.prepare('select id from products').pluck().all() as string[]).forEach((p, i) => {
      if (i % 7) for (let k = 0; k < 3; k++) add.run(`r${i}-${k}`, 'product', p, `bench-${(i * 3 + k) % 60}`);
    });
    for (const [i, m] of modifiers.entries()) {
      add.run(`m${i}`, 'modifier', m.id, `bench-${i}`);
      d.prepare(`update order_lines set modifiers = ? where rowid % 25 = ${i}`).run(JSON.stringify([{ id: m.id, groupId: m.g, name: m.name, price: 0, qty: 1 }]));
    }
    const warehouse = d.prepare('select id from warehouses limit 1').pluck().get() ?? 'bench';
    // Her satılan satır için üç stok hareketi: yılda bir milyondan çok kayıt.
    d.exec(`insert into stock_movements (id, ingredient_id, warehouse_id, kind, qty, cost, event_key, at, business_date)
      select 's' || l.rowid || '-' || n.k, 'bench-' || ((l.rowid * 3 + n.k) % 60), '${warehouse}', 'sale', -45000, -300, 'bench:' || l.rowid || ':' || n.k, l.created_at, o.business_date
      from order_lines l join orders o on o.id = l.order_id cross join (select 0 k union all select 1 union all select 2) n`);
    d.exec(`insert into stock_levels (ingredient_id, warehouse_id, qty) select id, '${warehouse}', 5000000 from ingredients where id like 'bench-%'`);
  })();
  for (const g of guards) d.exec(g.sql);
  d.pragma('wal_checkpoint(TRUNCATE)');
  d.close();
  console.log(`Veri çeşitlendirildi (${seconds(at)} sn), ${(statSync(file).size / 1e6).toFixed(0)} MB`);
}

const jar = new Map<string, string>();
async function call(method: string, url: string, body?: unknown): Promise<{ data: Buffer; json: any; ms: number }> {
  const at = performance.now();
  const r = await fetch(base + url, { method, headers: { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), 'x-command-id': randomUUID(), ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const data = Buffer.from(await r.arrayBuffer());
  const ms = performance.now() - at;
  for (const c of r.headers.getSetCookie()) {
    const [k, v] = (c.split(';')[0] as string).split('=');
    jar.set(k as string, v as string);
  }
  const json = r.headers.get('content-type')?.includes('json') ? JSON.parse(data.toString()) : null;
  if (!r.ok) throw new Error(`${method} ${url}: ${r.status} ${data.toString().slice(0, 300)}`);
  return { data, json, ms };
}
const show = (name: string, v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  const q = (p: number) => (s[Math.min(s.length - 1, Math.floor(s.length * p))] ?? 0).toFixed(1).padStart(7);
  console.log(`${name.padEnd(30)} ${String(s.length).padStart(5)} ölçüm   orta ${q(0.5)}   %95 ${q(0.95)}   %99 ${q(0.99)}   en uzun ${q(1)} ms`);
};

enrich();
const child: ChildProcess = spawn(process.execPath, [join(import.meta.dirname, '../src/main.ts')], { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, UBIPOS_DATA_DIR: dir, UBIPOS_PORT: String(PORT), UBIPOS_GUEST_PORT: '0', UBIPOS_HOST: '127.0.0.1', UBIPOS_LOG: 'error' } });
try {
  for (let i = 0; i < 300 && !(await fetch(`${base}/health`).then((r) => r.ok, () => false)); i++) await sleep(150);
  await call('POST', '/auth/self-pair', { name: 'Ölçüm' });
  const boot = (await call('GET', '/bootstrap')).json;
  await call('POST', '/auth/login', { userId: boot.users.find((u: any) => u.name === 'A').id, pin: '1234' });
  const day = (await call('GET', '/reports/meta')).json.today as string;
  const year = `period=custom&from=${addDays(day, -364)}&to=${day}`;
  const month = `period=custom&from=${addDays(day, -30)}&to=${addDays(day, -1)}`;
  // Açılıştaki günlük yedek diski doldurur; ölçüm onun bitmesini bekler.
  const saved = () => existsSync(join(dir, 'backups')) && readdirSync(join(dir, 'backups')).some((x) => x.includes('-daily') && x.endsWith('.db')) && !readdirSync(join(dir, 'backups')).some((x) => x.includes('.tmp'));
  for (let i = 0; i < 600 && !saved(); i++) await sleep(1000);
  console.log('\nRapor            ilk (yıl)   tekrar (yıl)   ay');
  for (const name of REPORT_NAMES) {
    const [a, b, c] = [await call('GET', `/reports/${name}?${year}`), await call('GET', `/reports/${name}?${year}`), await call('GET', `/reports/${name}?${month}`)];
    console.log(`${name.padEnd(14)} ${a.ms.toFixed(0).padStart(8)} ms ${b.ms.toFixed(1).padStart(9)} ms ${c.ms.toFixed(0).padStart(6)} ms   ${(a.data.length / 1024).toFixed(0)} KB`);
  }
  console.log('');
  for (const u of [`/reports/products/file?format=xlsx&${year}`, `/reports/products/file?format=pdf&${year}`, `/reports/corrections/file?format=xlsx&${year}`, `/reports/export?rows=bills&${year}`, `/reports/export?rows=lines&${year}`, `/reports/export?rows=bills&format=xlsx&${year}`]) {
    const x = await call('GET', u);
    console.log(`${u.split('&period')[0]?.padEnd(46)} ${(x.ms / 1000).toFixed(2)} sn   ${(x.data.length / 1e6).toFixed(1)} MB`);
  }

  const products = (await call('GET', '/catalog')).json.products.filter((p: any) => !p.openPrice && !p.modifierGroupIds.length);
  const cash = (await call('GET', '/payment-methods')).json.find((m: any) => m.kind === 'cash').id;
  const sell = async (i: number, t: { command: number[]; settle: number[] }) => {
    const id = randomUUID();
    const timed = async (into: number[], url: string, body: unknown) => into.push((await call('POST', url, body)).ms);
    await timed(t.command, '/orders', { id, type: 'quick' });
    for (let k = 0; k < 2; k++) await timed(t.command, `/orders/${id}/lines`, { lines: [0, 1].map((x) => ({ id: randomUUID(), productId: products[(i * 7 + k * 2 + x) % products.length].id, qty: 1000 })) });
    await timed(t.command, `/orders/${id}/send`, { hold: false });
    const { remaining } = (await call('GET', `/orders/${id}/quote`)).json;
    await timed(t.settle, `/orders/${id}/settle`, { billId: randomUUID(), payments: [{ id: randomUUID(), methodId: cash, amount: remaining, tendered: remaining, tip: 0, tipFor: 'staff' }], expectedTotal: remaining, allowPartial: false, printReceipt: true });
  };
  const run = async (title: string, noise?: () => Promise<unknown>) => {
    const t = { command: [] as number[], settle: [] as number[] };
    let on = true;
    let n = 0;
    const loop = noise ? (async () => {
      while (on) {
        await noise();
        n++;
      }
    })() : null;
    // Birkaç ayrı rapora denk gelsin diye en az beş yıllık iş bitene kadar satılır.
    for (let i = 0; i < 40 || (noise && n < 5 && i < 400); i++) {
      await sell(i, t);
      await sleep(40);
    }
    on = false;
    await loop;
    console.log(`\n${title}${n ? ` (${n} yıllık iş bitti)` : ''}`);
    show('Sipariş komutu', t.command);
    show('Ödeme alma', t.settle);
  };
  await run('Rapor yokken');
  let i = 0;
  // Dönem her seferinde bir gün kayar; önbellek devreye girmez.
  await run('Durmadan yıllık rapor hazırlanırken', () => call('GET', `/reports/${REPORT_NAMES[i++ % REPORT_NAMES.length]}?period=custom&from=${addDays(day, -364 - i)}&to=${addDays(day, -1)}`));
  await run('Durmadan yıllık döküm üretilirken', () => call('GET', `/reports/export?rows=lines&${year}`));
} finally {
  const closed = new Promise((r) => child.once('exit', r));
  child.kill();
  await closed;
}

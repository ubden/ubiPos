import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer as tcp, type Server as Tcp } from 'node:net';
import { newId } from '@ubipos/core';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { billDocument, formatter, kitchenDocument } from '../src/integrations/printing/documents.ts';
import { encodeText, rasterBands } from '../src/integrations/printing/escpos.ts';
import { toBitmap } from '../src/integrations/printing/render.ts';
import { printers, printJobs } from '../src/integrations/printing/schema.ts';
import { PrintError } from '../src/integrations/printing/transport.ts';
import { Ctx } from '../src/kernel/app.ts';
import { type Harness, harness } from './helpers.ts';

let h: Harness;
beforeAll(async () => {
  h = await harness();
});
afterAll(() => h.close());

const listen = (onData: (b: Buffer) => void, reply?: number) => new Promise<{ s: Tcp; port: number }>((resolve) => {
  const s = tcp((c) => {
    c.on('data', (d) => {
      if (d.length === 3 && d[0] === 0x10) return void (reply !== undefined && c.write(Buffer.of(reply)));
      onData(d);
    });
    c.on('error', () => {});
  });
  s.listen(0, '127.0.0.1', () => resolve({ s, port: (s.address() as { port: number }).port }));
});
const add = (p: Partial<typeof printers.$inferInsert> & { name: string }) => {
  const id = newId();
  h.server.app.db.insert(printers).values({ id, kind: 'network', ...p }).run();
  return id;
};
const doc = () => kitchenDocument(formatter(h.server.app), {
  kind: 'order', title: 'Bahçe 12', subtitle: '', station: 'Mutfak', number: 47, ticket: 1, type: 'dine_in', course: 1, held: false, guests: 4, waiter: 'Mehmet', note: 'Doğum günü, tatlı en son', at: Date.now(),
  items: [
    { lineId: 'a', name: 'Izgara köfte', portion: '½ porsiyon', qty: 2000, modifiers: ['Ekstra peynir'], note: 'Soğansız, çok pişmiş' },
    { lineId: 'b', name: 'Közlenmiş patlıcanlı şakşuka ve yoğurtlu ıspanak kavurması', portion: null, qty: 1500, modifiers: [], note: '' },
  ],
});
const enqueue = (printerId: string, key = newId()) => {
  const ctx = new Ctx(h.server.app);
  ctx.run(() => h.server.app.printing.enqueue(ctx, { printerId, kind: 'kitchen', dedupeKey: key, document: doc() }));
};
const jobs = (printerId: string) => h.server.app.db.select().from(printJobs).where(eq(printJobs.originalPrinterId, printerId)).all();
const until = async (fn: () => boolean, ms = 8000) => {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) throw new Error('süre doldu');
    await new Promise((r) => setTimeout(r, 25));
  }
};

it('mutfak fişi ve hesap görüntü olarak çizilir', async () => {
  const { app } = h.server;
  const out = process.env.UBIPOS_PREVIEW_DIR;
  const kitchen = await app.printing.canvas(doc(), 576);
  const taxes = [{ rateBp: 2000, gross: 29_000, net: 24_167, tax: 4833 }, { rateBp: 1000, gross: 85_000, net: 77_273, tax: 7727 }];
  const bill = billDocument(app, formatter(app), {
    kind: 'receipt', billNo: 128, orderNo: 47, table: 'Bahçe 12', type: 'dine_in', waiter: 'Mehmet', cashier: 'Ayşe', guests: 4, at: Date.now(), paidBefore: 0, account: null, training: false,
    lines: [{ name: 'Adana kebap', portion: '1½ porsiyon', qty: 1000, list: 59_000, total: 59_000, comped: false, modifiers: [] }, { name: 'Kırmızı şarap', portion: null, qty: 1000, list: 29_000, total: 29_000, comped: false, modifiers: [] }, { name: 'Künefe', portion: null, qty: 1000, list: 26_000, total: 26_000, comped: false, modifiers: ['Kaymaklı'] }, { name: 'Çay', portion: 'Bardak', qty: 4000, list: 14_000, total: 0, comped: true, modifiers: [] }],
    totals: { subtotal: 128_000, lineDiscounts: 0, billDiscount: 0, comps: 14_000, total: 114_000, taxes }, payments: [{ name: 'Nakit', amount: 50_000, tendered: 50_000, change: 0, tip: 5000 }, { name: 'Kredi kartı', amount: 64_000, tendered: null, change: 0, tip: 0 }],
    fiscal: [{ t: 'qr', v: 'https://ornek.test/123', caption: 'QR' }],
  });
  const receipt = await app.printing.canvas(bill, 576);
  const narrow = await app.printing.canvas(bill, 384);
  if (out) {
    mkdirSync(out, { recursive: true });
    for (const [n, c] of Object.entries({ kitchen, receipt, narrow })) writeFileSync(`${out}/${n}.png`, c.toBuffer('image/png'));
  }
  const bmp = toBitmap(kitchen);
  expect(bmp.bytesPerRow).toBe(72);
  expect(bmp.data.some((b) => b !== 0)).toBe(true);
  const bands = rasterBands(bmp, 96);
  expect([...bands.subarray(0, 8)]).toEqual([0x1d, 0x76, 0x30, 0, 72, 0, 96, 0]);
  expect(JSON.stringify(doc())).toContain('MALİ DEĞERİ YOKTUR');
});
it('metin kipinde Türkçe karakterler doğru baytlara döner', () => {
  expect([...encodeText('ğşıİ', 'cp857')]).toEqual([0xa7, 0x9f, 0x8d, 0x98]);
  expect([...encodeText('ğşıİ', 'windows-1254')]).toEqual([0xf0, 0xfe, 0xfd, 0xdd]);
  expect(encodeText('₺5', 'cp857').toString('latin1')).toBe('TL 5');
});
it('ağ yazıcısına tek seferde basılır, aynı fiş ikinci kez kuyruğa girmez', async () => {
  const got: Buffer[] = [];
  const { s, port } = await listen((d) => got.push(d));
  const id = add({ name: 'A', address: `127.0.0.1:${port}` });
  enqueue(id, 'tek');
  enqueue(id, 'tek');
  await until(() => jobs(id)[0]?.state === 'sent');
  expect(jobs(id)).toHaveLength(1);
  await until(() => Buffer.concat(got).length > 5000);
  expect([...Buffer.concat(got).subarray(0, 2)]).toEqual([0x1b, 0x40]);
  s.close();
});
it('kapalı yazıcının fişi bekler, yazıcı açılınca basılır', async () => {
  const probe = await listen(() => {});
  const { port } = probe;
  await new Promise((r) => probe.s.close(r));
  const id = add({ name: 'B', address: `127.0.0.1:${port}` });
  enqueue(id);
  await until(() => (jobs(id)[0]?.attempts ?? 0) >= 1 && jobs(id)[0]?.state === 'queued');
  expect(jobs(id)[0]?.error).toBe('REFUSED');
  expect(h.server.app.printing.health().find((x) => x.printerId === id)?.waiting).toBe(1);
  let n = 0;
  const s = tcp((c) => c.on('data', () => n++)).listen(port, '127.0.0.1');
  await until(() => jobs(id)[0]?.state === 'sent');
  expect(jobs(id)[0]?.isCopy).toBe(false);
  s.close();
});
it('kâğıt biten yazıcıda veri gönderilmeden durur', async () => {
  let printed = 0;
  const { s, port } = await listen(() => printed++, 0x32);
  const id = add({ name: 'C', address: `127.0.0.1:${port}`, reportsStatus: true });
  enqueue(id);
  await until(() => jobs(id)[0]?.error === 'PAPER_OUT');
  expect(printed).toBe(0);
  s.close();
});
it('ulaşılamayan istasyon yedeğe, yarıda kalan fiş TEKRAR başlığıyla basılır', async () => {
  const { printing } = h.server.app;
  const real = printing.send;
  const seen: string[] = [];
  const broken = add({ name: 'Bozuk', kind: 'virtual' });
  const backup = add({ name: 'Yedek', kind: 'virtual' });
  const flaky = add({ name: 'Yarım', kind: 'virtual' });
  h.server.app.db.update(printers).set({ fallbackId: backup }).where(eq(printers.id, broken)).run();
  let first = true;
  printing.send = async (p) => {
    seen.push(p.name);
    if (p.id === broken) throw new PrintError('UNREACHABLE', false);
    if (p.id === flaky && first) {
      first = false;
      throw new PrintError('CONNECTION_LOST', true);
    }
  };
  enqueue(broken);
  enqueue(flaky);
  await until(() => jobs(broken)[0]?.state === 'sent' && jobs(flaky).some((j) => j.state === 'sent'));
  printing.send = real;
  const moved = jobs(broken)[0]!;
  expect(moved.printerId).toBe(backup);
  expect(seen.filter((n) => n === 'Bozuk')).toHaveLength(3);
  expect(printing.finalDocument(moved).blocks[0]).toMatchObject({ t: 'banner', v: 'Bozuk için' });
  expect(jobs(flaky).map((j) => [j.state, j.isCopy]).sort()).toEqual([['sent', true], ['unknown', false]]);
  expect(printing.finalDocument(jobs(flaky).find((j) => j.isCopy)!).blocks[0]).toMatchObject({ v: 'TEKRAR' });
});

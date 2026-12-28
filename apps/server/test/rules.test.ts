import type { OrderView, RulesView } from '@ubipos/contracts';
import { clockAt, inHours, newId, type Promo, promoFor } from '@ubipos/core';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { mails } from '../src/integrations/mail/schema.ts';
import { printJobs } from '../src/integrations/printing/schema.ts';
import { kitchenTickets } from '../src/modules/kitchen/schema.ts';
import { ruleRuns } from '../src/modules/rules/schema.ts';
import { type Harness, harness } from './helpers.ts';

let h: Harness;
let product: { id: string; categoryId: string; portions: { price: number }[] };
let tables: { id: string }[];
beforeAll(async () => {
  h = await harness();
  product = (await h.owner.get('/catalog')).products[0];
  tables = (await h.owner.get('/floor')).tables;
});
afterAll(() => h.close());
const add = async (rule: object) => {
  const id = newId();
  await h.owner.put(`/rules/${id}`, rule);
  return id;
};
const order = async (table: number) => {
  const id = newId();
  await h.owner.post('/orders', { id, type: 'dine_in', tableId: tables[table]?.id, guests: 2 });
  return h.owner.post<OrderView>(`/orders/${id}/lines`, { lines: [{ id: newId(), productId: product.id }] });
};
const runs = (ruleId: string) => h.server.app.db.select().from(ruleRuns).where(eq(ruleRuns.ruleId, ruleId)).all();

it('saat aralığı gece yarısını aşınca başladığı günün sayılır', () => {
  const p: Promo = { from: '22:00', to: '02:00', days: [5], categoryIds: ['a'], bp: 1500 };
  const at = (iso: string) => clockAt(Date.parse(iso), 'Europe/Istanbul');
  expect(inHours(p, at('2026-12-25T20:00:00Z'))).toBe(true); // cuma 23:00
  expect(inHours(p, at('2026-12-25T22:30:00Z'))).toBe(true); // cumartesi 01:30
  expect(inHours(p, at('2026-12-25T23:00:00Z'))).toBe(false); // cumartesi 02:00
  expect(inHours(p, at('2026-12-26T20:00:00Z'))).toBe(false); // cumartesi 23:00
  expect(promoFor([p, { ...p, bp: 2000 }], 'a', at('2026-12-25T20:00:00Z'))).toBe(2000);
  expect(promoFor([p], 'b', at('2026-12-25T20:00:00Z'))).toBe(0);
});
it('mutlu saatte satır indirimli eklenir, liste fiyatı da saklanır; kural kapanınca fiyat döner', async () => {
  const price = product.portions[0]?.price as number;
  const rule = { trigger: 'happy_hour', action: 'discount', when: { from: '00:00', to: '23:59', categoryIds: [product.categoryId] }, how: { bp: 2500 } };
  const id = await add(rule);
  const o = await order(0);
  expect(o.lines[0]).toMatchObject({ unitPrice: price - Math.round(price / 4), listPrice: price });
  expect((await h.owner.get('/catalog')).promos).toHaveLength(1);
  await h.owner.put(`/rules/${id}`, { ...rule, active: false });
  expect((await order(1)).lines[0]).toMatchObject({ unitPrice: price, listPrice: null });
});
it('geciken sipariş için bir kez uyarır', async () => {
  const id = await add({ trigger: 'ticket_late', action: 'notify', when: { minutes: 20 } });
  const o = await order(2);
  await h.owner.post(`/orders/${o.id}/send`);
  const seen: unknown[] = [];
  const off = h.server.app.bus.on((events) => seen.push(...events.filter((e) => e.type === 'rule_alert')));
  h.server.app.rules.tick(Date.now() + 10 * 60_000);
  expect(seen).toHaveLength(0);
  h.server.app.rules.tick(Date.now() + 21 * 60_000);
  h.server.app.rules.tick(Date.now() + 25 * 60_000);
  off();
  expect(seen).toHaveLength(1);
  expect(runs(id)).toHaveLength(1);
  expect(runs(id)[0]?.message).toContain('20 dakikadır mutfakta');
  h.server.app.db.update(kitchenTickets).set({ status: 'served' }).run();
});
it('iptal tutarı eşiğin altındaysa susar, üstündeyse fiş basar', async () => {
  const low = await add({ trigger: 'line_voided', action: 'print', when: { amount: 1 } });
  const high = await add({ trigger: 'line_voided', action: 'print', when: { amount: 99_000_000 } });
  const o = await order(3);
  await h.owner.post(`/orders/${o.id}/send`);
  await h.owner.post(`/orders/${o.id}/lines/${o.lines[0]?.id}/void`, { qty: 1000, reason: 'Yanlış masa' });
  expect(runs(low)).toHaveLength(1);
  expect(runs(low)[0]?.message).toMatch(/^Masa .+İptal edildi: .+\(Yanlış masa\)$/);
  expect(runs(high)).toHaveLength(0);
  expect(h.server.app.db.select().from(printJobs).where(eq(printJobs.kind, 'note')).all()).toHaveLength(runs(low)[0]?.error ? 0 : 1);
});
it('günlük iş saatinde bir kez çalışır; sonradan yazılan kural ertesi günü bekler', async () => {
  await h.owner.post(`/products/${product.id}/sold-out`, { soldOut: true });
  const id = await add({ trigger: 'time', action: 'reset_sold_out', when: { at: '08:00' } });
  const { date } = clockAt(Date.now(), 'Europe/Istanbul');
  const eight = Date.parse(`${date}T08:00:00+03:00`) + 86_400_000;
  h.server.app.rules.tick(eight - 60_000);
  expect(runs(id)).toHaveLength(0);
  h.server.app.rules.tick(eight + 5 * 60_000);
  h.server.app.rules.tick(eight + 6 * 60_000);
  expect(runs(id)).toHaveLength(1);
  expect((await h.owner.get('/catalog')).products.find((p: { id: string }) => p.id === product.id).soldOut).toBe(false);
});
it('gün sonu özeti e-postaya girer; e-posta ayarı yoksa neden söylenir', async () => {
  const id = await add({ trigger: 'day_closed', action: 'report', how: { emails: ['patron@ornek.test'] } });
  await h.owner.post('/cash/day/close', { id: newId(), carryOpen: true, print: false });
  expect(runs(id)[0]?.error).toBe('MAIL_NOT_READY');
  await h.owner.put('/mail', { host: '127.0.0.1', port: 1, security: 'none', user: '', fromName: '', fromAddress: 'kasa@ornek.test', to: ['a@ornek.test'] });
  await h.owner.post('/cash/day/close', { id: newId(), carryOpen: true, print: false });
  const mail = h.server.app.db.select().from(mails).where(and(eq(mails.state, 'queued'))).all().at(-1);
  expect(mail?.to).toEqual(['patron@ornek.test']);
  expect(mail?.html).toContain('<table');
  const view = await h.owner.get<RulesView>('/rules');
  expect(view.mailReady).toBe(true);
  expect(view.rules.find((r) => r.id === id)?.last?.error).toBeNull();
});
it('eksik kural kaydedilmez', async () => {
  await expect(add({ trigger: 'time', action: 'notify', when: { at: '10:00' } })).rejects.toThrow();
  await expect(add({ trigger: 'printer_problem', action: 'print' })).rejects.toThrow();
});

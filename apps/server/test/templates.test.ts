import { applyPreset, normalizeTemplate, presetTemplate, type Section, type TemplatesView } from '@ubipos/contracts';
import { newId } from '@ubipos/core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { printJobs } from '../src/integrations/printing/schema.ts';
import { type Harness, harness } from './helpers.ts';

let h: Harness;
beforeAll(async () => {
  h = await harness();
});
afterAll(() => h.close());
const free = (id: string, text: string): Section => ({ id, type: 'text', on: true, size: 'md', align: 'center', bold: false, line: false, text, caption: '' });

it('zorunlu bölüm silinse veya kapatılsa da fişte kalır; yabancı ve çift bölüm atılır', () => {
  const cut = presetTemplate('receipt').filter((s) => s.type !== 'tax').map((s) => (s.type === 'items' ? { ...s, on: false } : s));
  const items = cut.find((s) => s.type === 'items') as Section;
  const out = normalizeTemplate('receipt', [...cut, items, { ...items, id: 'course', type: 'course' }]);
  expect(out.filter((s) => s.type === 'items')).toEqual([{ ...items, on: true }]);
  expect(out.some((s) => s.type === 'course')).toBe(false);
  expect(out.findIndex((s) => s.type === 'tax')).toBe(out.findIndex((s) => s.type === 'payments') + 1);
});
it('hazır görünüm değişince kullanıcının yazıları yerinde kalır', () => {
  const mine = [...presetTemplate('kitchen')];
  mine.splice(1, 0, free('a', 'Dikkat'));
  const out = applyPreset('kitchen', 'large', mine);
  expect(out.slice(0, 2).map((s) => s.id)).toEqual(['title', 'a']);
  expect(out.find((s) => s.type === 'items')?.size).toBe('xl');
});
it('kaydedilen şablon basılan fişe yansır; mutfak fişinde fiyat ve eksik ibare olmaz', async () => {
  const c = h.owner;
  const { templates } = await c.get<TemplatesView>('/print-templates');
  expect(templates.receipt.find((s) => s.id === 'footer')?.text).not.toBe('');
  await c.put('/print-templates/kitchen', { sections: [free('ust', 'ACELE ETMEYİN'), ...templates.kitchen.filter((s) => s.type !== 'staff')] });
  await c.put('/print-templates/pre_bill', { sections: [...templates.pre_bill, { ...free('q', 'https://ornek.test/x'), type: 'qr', caption: 'Yorum' }] });
  const menu = await c.get('/catalog');
  const { tables } = await c.get('/floor');
  const id = newId();
  await c.post('/orders', { id, type: 'dine_in', tableId: tables[0].id, guests: 2 });
  await c.post(`/orders/${id}/lines`, { lines: [{ id: newId(), productId: menu.products[0].id }] });
  await c.post(`/orders/${id}/send`);
  await c.post(`/orders/${id}/pre-bill`, {});
  const docs = h.server.app.db.select().from(printJobs).all();
  const pre = docs.find((d) => d.kind === 'pre_bill')?.document.blocks ?? [];
  expect(pre.some((b) => b.t === 'qr' && b.v === 'https://ornek.test/x' && b.caption === 'Yorum')).toBe(true);
  const kitchen = docs.find((d) => d.kind === 'kitchen')?.document.blocks ?? [];
  expect(kitchen[0]).toMatchObject({ t: 'text', v: 'ACELE ETMEYİN' });
  expect(kitchen.at(-1)).toMatchObject({ v: 'MALİ DEĞERİ YOKTUR - FİŞ YERİNE GEÇMEZ' });
  expect(kitchen.some((b) => b.t === 'item' && b.price)).toBe(false);
  expect(JSON.stringify(kitchen)).not.toContain('Garson');
  const p = await c.post('/print-templates/kitchen/preview', { sections: templates.kitchen, widthDots: 384 });
  expect(p.image.startsWith('data:image/png;base64,')).toBe(true);
});

import { zCount } from '@ubipos/contracts';
import { expect, it } from 'vitest';
import { countBody, setCount, startCount } from '../src/features/stock/count-draft.ts';

const milk = { id: 'sut', levels: { depo: 5_000_000 } };
const rice = { id: 'pirinc', levels: {} };

it('art arda yazılan miktarlar birbirini silmez, boş bırakılan sayılmamış olur', () => {
  let d = startCount('depo', 1000);
  d = setCount(d, milk, 4_000_000, 2000);
  d = setCount(d, rice, 0, 3000);
  expect(d.lines).toEqual({ sut: { qty: 4_000_000, at: 2000, seen: 5_000_000 }, pirinc: { qty: 0, at: 3000, seen: 0 } });
  expect(Object.keys(setCount(d, milk, null).lines)).toEqual(['pirinc']);
});

it('aynı miktar yeniden yazılırsa sayım anı değişmez, düzeltilirse yenilenir', () => {
  const d = setCount(startCount('depo', 0), milk, 4_000_000, 1000);
  expect(setCount(d, milk, 4_000_000, 9000)).toBe(d);
  expect(setCount(d, { ...milk, levels: { depo: 4_500_000 } }, 4_200_000, 9000).lines.sut).toEqual({ qty: 4_200_000, at: 9000, seen: 4_500_000 });
});

it('gönderilen satırlar geçen süreyi taşır; arşivlenen malzeme ve geri alınmış saat sorun çıkarmaz', () => {
  let d = setCount(startCount('depo', 0), milk, 4_000_000, 1000);
  d = setCount(d, { id: 'eski', levels: {} }, 1000, 1000);
  expect(countBody(d, [milk, rice], 'ay sonu', 61_000).lines).toEqual([{ ingredientId: 'sut', counted: 4_000_000, agoMs: 60_000 }]);
  const body = countBody(d, [milk], '', 500);
  expect(body.lines[0]?.agoMs).toBe(0);
  expect(zCount.safeParse({ ...body, warehouseId: d.id, lines: body.lines.map((l) => ({ ...l, ingredientId: d.id })) }).success).toBe(true);
});

import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  addMonth, allocate, blendShares, businessDate, canMoveDelivery, COUNTRIES, computeBill, formatMoney, formatQty, mulDiv, newId, parseMoney, percentOf,
  splitEven, sum, taxBreakdown, taxFromGross, taxRateBp, taxShares, zonedTime,
} from '../src/index.ts';

const amount = fc.integer({ min: 0, max: 50_000_000 });
const shares = fc.constantFrom(
  [{ rateBp: 1000, shareBp: 10_000 }], [{ rateBp: 2000, shareBp: 10_000 }],
  [{ rateBp: 700, shareBp: 7000 }, { rateBp: 1900, shareBp: 3000 }], [{ rateBp: 0, shareBp: 10_000 }],
);
const line = fc.record({
  id: fc.uuid(), unitPrice: fc.integer({ min: 0, max: 500_000 }), qty: fc.integer({ min: 1, max: 40_000 }),
  comped: fc.boolean(), discount: fc.integer({ min: 0, max: 100_000 }), taxShares: shares,
});
const discount = fc.oneof(
  fc.constant(null), fc.record({ kind: fc.constant('percent' as const), bp: fc.integer({ min: 0, max: 10_000 }) }),
  fc.record({ kind: fc.constant('amount' as const), amount }),
);

describe('para', () => {
  it('bölünen parçaların toplamı hiç kaymaz', () => {
    fc.assert(fc.property(fc.integer({ min: -9e9, max: 9e9 }), fc.array(fc.integer({ min: 0, max: 1e6 }), { minLength: 1, maxLength: 40 }), (t, w) => {
      const parts = allocate(t, w);
      expect(sum(parts)).toBe(t);
      expect(parts.every((p) => (t >= 0 ? p >= 0 : p <= 0))).toBe(true);
    }));
  });
  it('100,00 üçe 33,34 + 33,33 + 33,33 bölünür', () => expect(splitEven(10_000, 3)).toEqual([3334, 3333, 3333]));
  it('yarım yukarı yuvarlar, negatifte simetriktir', () => {
    expect(mulDiv(5, 1, 2)).toBe(3);
    expect(mulDiv(-5, 1, 2)).toBe(-3);
    expect(percentOf(12_345, 1000)).toBe(1235);
  });
  it('ondalıklı sayı kabul etmez', () => expect(() => mulDiv(1.5, 1, 1)).toThrow());
});

describe('vergi', () => {
  it('net + vergi = brüt', () => fc.assert(fc.property(amount, fc.constantFrom(0, 700, 1000, 1900, 2000), (g, r) => {
    const t = taxFromGross(g, r);
    expect(t.net + t.tax).toBe(g);
  })));
  it('110,00 TL %10 KDV', () => expect(taxFromGross(11_000, 1000)).toMatchObject({ net: 10_000, tax: 1000 }));
  it('20 € menü 7/19 payı', () => expect(taxBreakdown([{ gross: 2000, shares: [{ rateBp: 700, shareBp: 7000 }, { rateBp: 1900, shareBp: 3000 }] }])
    .map((t) => [t.rateBp, t.gross])).toEqual([[1900, 600], [700, 1400]]));
  it('oranlar tarihe ve işletme türüne göre seçilir', () => {
    expect(taxRateBp(COUNTRIES.DE, 'food', '2025-12-31')).toBe(1900);
    expect(taxRateBp(COUNTRIES.DE, 'food', '2026-01-01')).toBe(700);
    expect(taxRateBp(COUNTRIES.TR, 'food', '2026-12-28', 'restaurant')).toBe(1000);
    expect(taxRateBp(COUNTRIES.TR, 'food', '2026-12-28', 'bar')).toBe(2000);
    expect(taxShares(COUNTRIES.TR, [{ taxClass: 'food', shareBp: 7000 }, { taxClass: 'soft_drink', shareBp: 3000 }], '2026-12-28')).toEqual([{ rateBp: 1000, shareBp: 10_000 }]);
  });
});

describe('hesap', () => {
  it('satırlar, indirimler ve vergiler toplamla hep tutarlıdır', () => {
    fc.assert(fc.property(fc.array(line, { maxLength: 25 }), discount, (lines, d) => {
      const b = computeBill(lines, d);
      expect(sum(b.lines.map((l) => l.total))).toBe(b.total);
      expect(b.subtotal - b.lineDiscounts - b.comps - b.billDiscount).toBe(b.total);
      expect(sum(b.taxes.map((t) => t.gross))).toBe(b.total);
      expect(b.total).toBeGreaterThanOrEqual(0);
      expect(b.lines.every((l) => l.total >= 0)).toBe(true);
    }), { numRuns: 400 });
  });
  it('indirim tutardan büyük olamaz, ikram bedava olur', () => {
    const s = [{ rateBp: 1000, shareBp: 10_000 }];
    const b = computeBill([{ id: 'a', unitPrice: 5000, qty: 1500, taxShares: s }, { id: 'b', unitPrice: 3000, qty: 1000, comped: true, taxShares: s }], { kind: 'amount', amount: 999_999 });
    expect(b).toMatchObject({ subtotal: 10_500, comps: 3000, billDiscount: 7500, total: 0 });
  });
});

describe('paket servis', () => {
  it('teslimat ücretinin vergisi malların oranlarına bölünür', () => {
    const one = (rateBp: number) => [{ rateBp, shareBp: 10_000 }];
    expect(blendShares([{ gross: 3000, shares: one(700) }, { gross: 1000, shares: one(1900) }], one(700))).toEqual([{ rateBp: 1900, shareBp: 2500 }, { rateBp: 700, shareBp: 7500 }]);
    expect(blendShares([], one(1000))).toEqual(one(1000));
    fc.assert(fc.property(fc.array(fc.record({ gross: amount, shares }), { maxLength: 8 }), (lines) => {
      expect(sum(blendShares(lines, one(700)).map((s) => s.shareBp))).toBe(10_000);
    }));
  });
  it('durum ileri gider, yanlış dokunuş geri alınır', () => {
    expect([canMoveDelivery('new', 'on_way'), canMoveDelivery('on_way', 'delivered'), canMoveDelivery('on_way', 'preparing'), canMoveDelivery('delivered', 'on_way'), canMoveDelivery('returned', 'ready')]).toEqual([true, true, true, true, true]);
    expect([canMoveDelivery('new', 'delivered'), canMoveDelivery('delivered', 'returned'), canMoveDelivery('returned', 'delivered')]).toEqual([false, false, false]);
  });
});

describe('iş günü ve biçim', () => {
  it('bir ay sonrası ayın son gününü aşmaz', () => {
    expect(['2026-01-31', '2028-01-31', '2026-12-29', '2026-03-31'].map(addMonth)).toEqual(['2026-02-28', '2028-02-29', '2027-01-29', '2026-04-30']);
  });
  it('gece 01:30 satışı önceki güne yazılır', () => {
    const at = zonedTime('2026-12-29', 90, 'Europe/Istanbul');
    expect(businessDate(at, 'Europe/Istanbul', 300)).toBe('2026-12-28');
    expect(businessDate(at + 4 * 3_600_000, 'Europe/Istanbul', 300)).toBe('2026-12-29');
  });
  it('yaz saati geçişinde yerel saat doğru bulunur', () => {
    expect(new Date(zonedTime('2026-03-29', 600, 'Europe/Berlin')).toISOString()).toBe('2026-03-29T08:00:00.000Z');
    expect(new Date(zonedTime('2026-03-28', 600, 'Europe/Berlin')).toISOString()).toBe('2026-03-28T09:00:00.000Z');
  });
  it('miktar ve para yazımı', () => {
    expect([500, 1000, 1500, 350, -2000].map((q) => formatQty(q, 'tr'))).toEqual(['½', '1', '1½', '0,35', '−2']);
    expect(formatMoney(123_450, 'TRY', 'tr')).toBe('₺1.234,50');
  });
  it.each([['1.234,50', 123_450], ['1234.5', 123_450], ['1,234.50', 123_450], ['1.234', 123_400], ['12,5', 1250], ['₺ 45', 4500], ['abc', null], ['1,234,567', 123_456_700]])('%s okunur', (t, v) => expect(parseMoney(t as string)).toBe(v));
  it('kimlikler zamana göre sıralıdır', () => {
    const ids = [1, 2, 3].map((n) => newId(1_800_000_000_000 + n));
    expect([...ids].sort()).toEqual(ids);
    expect(new Set(Array.from({ length: 5000 }, () => newId())).size).toBe(5000);
  });
});

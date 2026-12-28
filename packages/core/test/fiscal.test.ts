import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { dotQty, orderProcessData, receiptAmounts, receiptProcessData, receiptQr, sum, taxBreakdown } from '../src/index.ts';

const cents = (s: string) => {
  expect(s).toMatch(/^-?\d+\.\d\d$/);
  return Number(s.replace('.', ''));
};

describe('TSE metinleri', () => {
  it('belgedeki örnekler', () => {
    expect(orderProcessData([{ name: 'Eisbecher "Himbeere"', qty: 2000, price: 399 }, { name: 'Eiskaffee', qty: 1000, price: 299 }])).toBe('2;"Eisbecher ""Himbeere""";3.99\r1;"Eiskaffee";2.99');
    expect(orderProcessData([{ name: 'Rinder\nfilet', qty: -451, price: 5 }])).toBe('-0.451;"Rinder filet";0.05');
    expect(receiptProcessData({ vat: [7533, 799, 0, 0, 0], cash: 1000, other: 7332 })).toBe('Beleg^75.33_7.99_0.00_0.00_0.00^10.00:Bar_73.32:Unbar');
    expect(receiptProcessData({ vat: [0, 0, 0, 0, 0], cash: 0, other: 0 })).toBe('Beleg^0.00_0.00_0.00_0.00_0.00^');
    expect([1000, 1500, 250, -1000, 12_340].map(dotQty)).toEqual(['1', '1.5', '0.25', '-1', '12.34']);
  });
  it('bahşiş ve veresiye doğru dilime gider', () => {
    const taxes = [{ rateBp: 700, gross: 5000 }];
    expect(receiptAmounts(taxes, [{ kind: 'cash', amount: 5000, tip: 300, tipFor: 'staff' }]).vat).toEqual([0, 5000, 0, 0, 300]);
    expect(receiptAmounts(taxes, [{ kind: 'other', amount: 5000, tip: 300, tipFor: 'owner' }]).vat).toEqual([300, 5000, 0, 0, 0]);
    expect(receiptAmounts(taxes, [{ kind: 'account', amount: 5000, tip: 0, tipFor: 'staff' }])).toEqual({ vat: [0, 5000, 0, 0, -5000], cash: 0, other: 0 });
  });
  it('rastgele hesaplarda dilimlerin toplamı ödemelerin toplamına eşittir', () => {
    const rate = fc.constantFrom(1900, 700, 0, 1600, 500, 1070, 550);
    const line = fc.record({ gross: fc.integer({ min: -500_000, max: 500_000 }), a: rate, b: rate, bp: fc.integer({ min: 1, max: 9999 }) });
    const pay = fc.record({ share: fc.integer({ min: 0, max: 100 }), kind: fc.constantFrom('cash' as const, 'other' as const, 'account' as const), tip: fc.integer({ min: 0, max: 5000 }), tipFor: fc.constantFrom('staff' as const, 'owner' as const) });
    fc.assert(fc.property(fc.array(line, { maxLength: 12 }), fc.array(pay, { minLength: 1, maxLength: 5 }), (lines, pays) => {
      const taxes = taxBreakdown(lines.map((l) => ({ gross: l.gross, shares: [{ rateBp: l.a, shareBp: l.bp }, { rateBp: l.b, shareBp: 10_000 - l.bp }] })));
      let left = sum(taxes.map((t) => t.gross));
      const payments = pays.map((p, i) => {
        const amount = i === pays.length - 1 ? left : Math.trunc((left * p.share) / 100);
        left -= amount;
        return { kind: p.kind, amount, tip: p.tip, tipFor: p.tipFor };
      });
      const [type, vat = '', paid = ''] = receiptProcessData(receiptAmounts(taxes, payments)).split('^');
      expect(type).toBe('Beleg');
      expect(vat.split('_')).toHaveLength(5);
      const parts = paid ? paid.split('_').map((x) => x.split(':')) : [];
      expect(sum(vat.split('_').map(cents))).toBe(sum(parts.map((x) => cents(x[0] as string))));
      expect(['', 'Bar', 'Unbar', 'Bar,Unbar']).toContain(parts.map((x) => x[1]).join());
      expect(parts.every((x) => cents(x[0] as string) !== 0)).toBe(true);
    }), { numRuns: 500 });
  });
  it('karekod alanları sırasıyla yazılır', () => {
    expect(receiptQr({ posSerial: 'QRA-1', processType: 'Kassenbeleg-V1', processData: 'Beleg^1.00_0.00_0.00_0.00_0.00^1.00:Bar', number: 5, counter: '9', start: 0, end: 1500, algorithm: 'ecdsa-plain-SHA256', timeFormat: 'unixTime', signature: 'c2ln', publicKey: 'a2V5' }))
      .toBe('V0;QRA-1;Kassenbeleg-V1;Beleg^1.00_0.00_0.00_0.00_0.00^1.00:Bar;5;9;1970-01-01T00:00:00.000Z;1970-01-01T00:00:01.500Z;ecdsa-plain-SHA256;unixTime;c2ln;a2V5');
  });
});

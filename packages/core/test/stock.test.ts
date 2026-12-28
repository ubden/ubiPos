import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { costPerThousandOf, formatMeasure, isLow, marginBp, parseMeasure, PRICE_SCALE, recipeUse, SCALES, type Scale, stockCost, type StockUnit } from '../src/index.ts';

const parse = (text: string, unit: StockUnit = 'g', locale = 'tr-TR', extra: Scale[] = []) => parseMeasure(text, [...SCALES[unit], ...extra], SCALES[unit][0] as Scale, locale)?.qty ?? null;

describe('miktar yazımı', () => {
  it('birimiyle yazılan miktarı temel birime çevirir', () => {
    expect(parse('1,5 kg')).toBe(1_500_000);
    expect(parse('1.5kg')).toBe(1_500_000);
    expect(parse('1500 g')).toBe(1_500_000);
    expect(parse('1500')).toBe(1_500_000);
    expect(parse('250 GR.')).toBe(250_000);
    expect(parse('4 cl', 'ml')).toBe(40_000);
    expect(parse('0,7 LT', 'ml')).toBe(700_000);
    expect(parse('12 adet', 'pcs')).toBe(12_000);
    expect(parse('2 kasa', 'pcs', 'tr-TR', [{ key: 'pack', size: 24_000, names: ['Kasa'] }])).toBe(48_000);
  });
  it('tek ayırıcı ve üç hane dilin kuralına göre okunur', () => {
    expect(parse('1.500')).toBe(1_500_000);
    expect(parse('1,500 kg')).toBe(1_500_000);
    expect(parse('1.500', 'g', 'en-GB')).toBe(1500);
    expect(parse('1,500', 'g', 'en-GB')).toBe(1_500_000);
    expect(parse('0.250 kg')).toBe(250_000);
    expect(parse('1.234,5')).toBe(1_234_500);
    expect(parse('1.234.567')).toBe(1_234_567_000);
  });
  it('anlaşılmayan yazı kabul edilmez', () => {
    for (const bad of ['', 'kg', '1,2,3', '-5', '3 elma', '5 adet', '1.23.456', '1,1234567']) expect(parse(bad), bad).toBeNull();
  });
  it('okunur ölçüyle yazar', () => {
    expect(formatMeasure(1_500_000, 'g', 'tr-TR')).toEqual({ text: '1,5', key: 'kg' });
    expect(formatMeasure(999_000, 'g', 'tr-TR')).toEqual({ text: '999', key: 'g' });
    expect(formatMeasure(-2_250_000, 'ml', 'de-DE')).toEqual({ text: '−2,25', key: 'l' });
    expect(formatMeasure(1_200_000, 'pcs', 'tr-TR')).toEqual({ text: '1.200', key: 'pcs' });
    expect(formatMeasure(-421_053, 'g', 'tr-TR')).toEqual({ text: '−421', key: 'g' });
    expect(formatMeasure(39_500, 'pcs', 'tr-TR')).toEqual({ text: '39,5', key: 'pcs' });
    expect(formatMeasure(0, 'g', 'tr-TR')).toEqual({ text: '0', key: 'kg' });
  });
  it('yazılan miktar geri okununca aynı kalır', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 5_000_000_000 }), fc.constantFrom<StockUnit>('g', 'ml', 'pcs'), fc.constantFrom('tr-TR', 'de-DE', 'en-GB'), (qty, unit, locale) => {
      const s = SCALES[unit][0] as Scale;
      const { text } = formatMeasure(qty, unit, locale, s, false);
      expect(parseMeasure(text, SCALES[unit], s, locale)?.qty).toBe(qty);
    }));
  });
});

describe('reçete ve maliyet', () => {
  it('fire, adet ve porsiyon çarpanı birlikte hesaplanır', () => {
    expect(recipeUse(100_000, 2000)).toBe(125_000);
    expect(recipeUse(18_000, 0, 2000, 500)).toBe(18_000);
    expect(recipeUse(100_000, 1000, 1000, 1500)).toBe(166_667);
  });
  it('büyük miktarda taşma ve kayma olmaz', () => {
    expect(recipeUse(1_000_000_000, 0, 999_000, 100_000)).toBe(99_900_000_000_000);
  });
  it('son alıştan birim maliyet ve değer', () => {
    // 12 şişe 660,00 → şişesi 55,00
    const c = costPerThousandOf(66_000, 12_000);
    expect(c).toBe(5_500_000);
    expect(stockCost(1000, c)).toBe(5500);
    expect(stockCost(-500, c)).toBe(-2750);
    expect(stockCost(PRICE_SCALE.g.size, 42_050)).toBe(42_050);
  });
  it('kâr oranı vergisiz fiyattan, azalan malzeme kritik seviyeden bulunur', () => {
    expect(marginBp(10_000, 3000)).toBe(7000);
    expect(marginBp(10_000, 12_000)).toBe(-2000);
    expect(marginBp(0, 100)).toBeNull();
    expect([isLow(4, 5), isLow(5, 5), isLow(0, 0), isLow(-1, 0), isLow(0, 5)]).toEqual([true, false, false, true, true]);
  });
});

import { addDays, localParts, zonedTime } from '@ubipos/core';
import { describe, expect, it } from 'vitest';
import { HOUR, lanes, lateBy, marks, MIN, parseClock, retable, snap } from '../src/features/reservations/model.ts';

describe('saat yazımı', () => {
  it('alışılmış bütün yazımları okur', () => {
    for (const s of ['19:30', '19.30', '1930', '19,30', ' 19 30 ']) expect(parseClock(s)).toBe(19 * 60 + 30);
    expect(parseClock('930')).toBe(9 * 60 + 30);
    expect(parseClock('0:15')).toBe(15);
    expect(parseClock('19')).toBe(19 * 60);
    expect(parseClock('9')).toBe(9 * 60);
  });
  it('yarım veya olmayan saati kabul etmez', () => {
    for (const s of ['', '19:', '24', '2570', '19:75', 'abc', '19:300']) expect(parseClock(s)).toBeNull();
  });
});

describe('çizelge', () => {
  it('üst üste gelenler alt alta, art arda gelenler yan yana durur', () => {
    const { placed, count } = lanes([{ id: 'a', from: 0, to: 10 }, { id: 'c', from: 10, to: 20 }, { id: 'b', from: 5, to: 15 }]);
    expect(count).toBe(2);
    expect(Object.fromEntries(placed.map((p) => [p.id, p.lane]))).toEqual({ a: 0, b: 1, c: 0 });
    expect(lanes([]).count).toBe(1);
  });
  it('çeyrek saate yapışır', () => {
    expect(snap(7 * MIN)).toBe(0);
    expect(snap(8 * MIN)).toBe(15 * MIN);
  });
  it('başka satıra bırakınca yalnız o satırın masası değişir', () => {
    expect(retable(['a', 'b'], 'a', 'c')).toEqual(['b', 'c']);
    expect(retable(['a', 'b'], 'a', 'b')).toEqual(['b']);
    expect(retable(['a', 'b'], 'a', 'a')).toEqual(['a', 'b']);
    expect(retable([], null, 'c')).toEqual(['c']);
    expect(retable(['a'], 'a', null)).toEqual([]);
  });
  it('gecikme on dakikadan sonra ve gün bitene kadar görünür', () => {
    const r = { status: 'confirmed' as const, startAt: 0 };
    expect(lateBy(r, 9 * MIN, HOUR)).toBe(0);
    expect(lateBy(r, 12 * MIN, HOUR)).toBe(12 * MIN);
    expect(lateBy(r, 2 * HOUR, HOUR)).toBe(0);
    expect(lateBy({ ...r, status: 'seated' }, 12 * MIN, HOUR)).toBe(0);
  });
  it('yaz saati değişen günde saat çizgileri doğru saati gösterir', () => {
    const TZ = 'Europe/Berlin';
    const hours = (date: string) => marks(zonedTime(date, 300, TZ), zonedTime(addDays(date, 1), 300, TZ), HOUR).map((at) => localParts(at, TZ).hour);
    // 28 Mart 2027 pazar 02:00 yoktur; 31 Ekim 2027 pazar 02:00 iki kez yaşanır.
    expect(hours('2027-03-27')).toHaveLength(23);
    expect(hours('2027-03-27')).not.toContain(2);
    expect(hours('2027-10-30')).toHaveLength(25);
    expect(hours('2027-10-30').filter((h) => h === 2)).toHaveLength(2);
    expect(hours('2027-03-28')).toHaveLength(24);
  });
});

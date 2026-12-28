import { describe, expect, it } from 'vitest';
import {
  addItems, align, angleTo, bounds, cloneItems, columnsFor, distribute, freeSpot, GAP, gridTables, grow, nameProblems, newItem, nextNames, type Plan, type PlanTable, resize, samePlan, setSize, sizeForSeats, snapMove, touches, withSeats, withShape,
} from '../src/features/floor/editor-geometry.ts';
import { isDirty, markSaved, pushHistory, redo, startHistory, undo } from '../src/lib/history.ts';

const table = (id: string, x: number, y: number, more: Partial<PlanTable> = {}): PlanTable => ({ id, name: id, seats: 4, shape: 'rect', x, y, w: 160, h: 80, rotation: 0, ...more });
const plan = (...tables: PlanTable[]): Plan => ({ width: 1200, height: 720, tables, decor: [] });
const at = (p: Plan) => p.tables.map((t) => [t.x, t.y]);
const all = (p: Plan) => new Set(p.tables.map((t) => t.id));

describe('oturma', () => {
  const box = bounds(table('a', 100, 100));
  it('yakında masa yoksa 8 piksellik ızgaraya oturur', () => {
    expect(snapMove(box, [], 5, 13, 6)).toEqual({ dx: 4, dy: 12, guides: [] });
  });
  it('komşunun kenarına ızgaradan önce oturur ve çizgi verir', () => {
    const r = snapMove(box, [bounds(table('b', 403, 300))], 300, 0, 6);
    expect([r.dx, r.dy]).toEqual([303, 4]);
    expect(r.guides).toContainEqual({ axis: 'x', at: 403, from: 104, to: 380 });
    expect(snapMove(box, [bounds(table('b', 403, 300))], 280, 0, 6).guides).toEqual([]);
  });
  it('masa planın dışına çıkmaz', () => expect(snapMove(box, [], -900, -900, 6)).toMatchObject({ dx: -76, dy: -76 }));
});
describe('boyut ve döndürme', () => {
  it('döndürülmüş masanın kapladığı alan', () => {
    expect(bounds(table('a', 0, 0, { rotation: 90 }))).toEqual({ x0: 40, y0: -40, x1: 120, y1: 120 });
    const b = bounds(table('a', 0, 0, { w: 100, h: 100, rotation: 45 }));
    expect([b.x0, b.x1]).toEqual([-20.71, 120.71]);
  });
  it('karşı kenar yerinde kalır, en küçük boyutun altına inmez', () => {
    expect(resize(table('a', 100, 100), { hx: 1, hy: 0 }, 43, 99)).toMatchObject({ x: 100, y: 100, w: 200, h: 80 });
    expect(resize(table('a', 100, 100), { hx: -1, hy: -1 }, -40, -16)).toMatchObject({ x: 60, y: 84, w: 200, h: 96 });
    expect(resize(table('a', 100, 100), { hx: -1, hy: 0 }, 500, 0)).toMatchObject({ x: 204, w: 56 });
    // 90 derece dönük masada sağ tutamaç aşağı doğru uzatır.
    const t = resize(table('a', 100, 100, { rotation: 90 }), { hx: 1, hy: 0 }, 0, 40);
    expect([t.w, t.h, bounds(t).y0]).toEqual([200, 80, bounds(table('a', 100, 100, { rotation: 90 })).y0]);
  });
  it('kare ve yuvarlak masa eşit kenarlı kalır', () => {
    expect(resize(table('a', 0, 0, { shape: 'round', w: 120, h: 120 }), { hx: 1, hy: 1 }, 40, 8)).toMatchObject({ w: 160, h: 160, x: 0, y: 0 });
    expect(setSize(table('a', 100, 100, { shape: 'square', w: 120, h: 120 }), 160, 1)).toMatchObject({ x: 80, y: 80, w: 160, h: 160 });
  });
  it('döndürme 15 derecede bir durur', () => {
    const b = { x: 0, y: 0, w: 100, h: 100, rotation: 0 };
    expect([angleTo(b, 50, -80), angleTo(b, 200, 52), angleTo(b, 50, 200), angleTo(b, -90, 50), angleTo(b, 90, -30)]).toEqual([0, 90, 180, 270, 30]);
  });
  it('kişi artınca büyür, azalınca küçülmez', () => {
    const t = withSeats({ ...table('a', 0, 0, { shape: 'square' }), ...sizeForSeats('square', 4) }, 10);
    expect(t.w).toBeGreaterThan(120);
    expect(t.w).toBe(t.h);
    expect(withSeats(t, 2).w).toBe(t.w);
    expect(withShape(table('a', 100, 100), 'round')).toMatchObject({ w: 120, h: 120, x: 120, y: 80 });
  });
});
describe('hizala ve dağıt', () => {
  const p = plan(table('a', 0, 0), table('b', 300, 40), table('c', 1000, 100, { w: 80 }));
  it('altı yöne hizalar', () => {
    expect(at(align(p, all(p), 'top')).map(([, y]) => y)).toEqual([0, 0, 0]);
    expect(at(align(p, all(p), 'right')).map(([x]) => x)).toEqual([920, 920, 1000]);
    expect(at(align(p, new Set(['a', 'b']), 'middle'))).toEqual([[0, 20], [300, 20], [1000, 100]]);
  });
  it('aradaki boşluklar eşitlenir, uçlar yerinde kalır', () => {
    const d = distribute(p, all(p), 'x').tables;
    expect(d.map((t) => t.x)).toEqual([0, 500, 1000]);
    expect(distribute(p, new Set(['a', 'b']), 'x')).toBe(p);
  });
  it('üst üste binenler açılır', () => {
    const d = distribute(plan(table('a', 0, 0), table('b', 20, 0), table('c', 40, 0)), new Set(['a', 'b', 'c']), 'x').tables.map(bounds);
    expect(touches(d[0]!, d[1]!) || touches(d[1]!, d[2]!)).toBe(false);
  });
});
describe('adlar ve çoğaltma', () => {
  it('numara kaldığı yerden ilerler', () => {
    expect(nextNames(2, ['1', '2', '7'], ['1', '2', '7'])).toEqual(['8', '9']);
    expect(nextNames(2, ['1', 'B1', 'B2'], ['B1', 'B2'])).toEqual(['B3', 'B4']);
    expect(nextNames(2, ['09', '10'], [], '08')).toEqual(['11', '12']);
    expect(nextNames(1, ['05'], [], '05')).toEqual(['06']);
    expect(nextNames(2, ['VIP'], [], 'VIP')).toEqual(['VIP 2', 'VIP 3']);
    expect(nextNames(2, [], [])).toEqual(['1', '2']);
  });
  it('çoğaltılan masalar yeni kimlik ve sıradaki adları alır', () => {
    const p = plan(table('2', 0, 0), table('10', 200, 0));
    const c = cloneItems(p.tables, 16, 16, ['2', '10', '11']) as PlanTable[];
    expect(c.map((t) => [t.name, t.x])).toEqual([['12', 16], ['13', 216]]);
    expect(new Set([...p.tables, ...c].map((t) => t.id)).size).toBe(4);
  });
  it('yinelenen ve boş adları bulur', () => {
    expect([...nameProblems(plan(table('a', 0, 0), table('b', 0, 0, { name: 'A' }), table('c', 0, 0, { name: ' ' })))]).toEqual([['a', 'twice'], ['b', 'twice'], ['c', 'empty']]);
  });
});
describe('yeni masalar', () => {
  it('dengeli sıralar', () => expect([columnsFor(12, 6), columnsFor(12, 3), columnsFor(20, 8), columnsFor(7, 6), columnsFor(4, 6), columnsFor(1, 6)]).toEqual([4, 3, 5, 4, 2, 1]));
  it('ızgara var olan masaların altına dizilir, taşarsa bölge büyür', () => {
    const p = plan(table('a', 64, 600));
    const g = gridTables(p, { shape: 'square', seats: 4, columns: 2, names: ['1', '2', '3'] });
    expect(g.map((t) => [t.x, t.y])).toEqual([[64, 744], [248, 744], [64, 928]]);
    expect(addItems(p, g).height).toBeGreaterThan(928 + 120);
    expect(grow(p)).toBe(p);
  });
  it('tek tek eklenen masalar yan yana, üst üste binmeden dizilir', () => {
    let p = plan();
    for (let i = 0; i < 14; i++) {
      const t = newItem('square', String(i)) as PlanTable;
      p = addItems(p, [{ ...t, ...freeSpot(p, t, { x0: 0, y0: 0, x1: 1200, y1: 720 }) }]);
    }
    expect(p.tables.slice(0, 2).map((t) => [t.x, t.y])).toEqual([[64, 64], [64 + 120 + GAP, 64]]);
    expect(p.tables.some((a, i) => p.tables.some((b, k) => i < k && touches(bounds(a), bounds(b), GAP - 1)))).toBe(false);
    expect(p.height).toBe(720);
  });
});
describe('geri al', () => {
  it('ileri geri gider, kaydedilen hâle dönünce değişiklik kalmaz', () => {
    let h = startHistory('a');
    h = pushHistory(pushHistory(h, 'b'), 'c');
    expect(isDirty(h)).toBe(true);
    h = undo(undo(undo(h)));
    expect([h.present, isDirty(h), h.future]).toEqual(['a', false, ['b', 'c']]);
    h = redo(h);
    expect(pushHistory(h, 'd').future).toEqual([]);
    h = markSaved(h);
    expect([isDirty(h), isDirty(undo(h)), isDirty(redo(undo(h)))]).toEqual([false, true, false]);
  });
  it('aynı anahtarlı değişiklikler tek adımdır; kayıt adımı böler', () => {
    let h = startHistory(0);
    for (const v of [1, 2, 3]) h = pushHistory(h, v, 'ok');
    expect(undo(h).present).toBe(0);
    h = pushHistory(markSaved(h), 4, 'ok');
    expect(undo(h).present).toBe(3);
    expect(pushHistory(h, 4)).toBe(h);
  });
  it('plan karşılaştırması sıraya bakmaz', () => {
    const p = plan(table('a', 0, 0), table('b', 8, 0));
    expect(samePlan(p, plan(p.tables[1]!, p.tables[0]!))).toBe(true);
    expect(samePlan(p, plan(p.tables[0]!, { ...p.tables[1]!, x: 9 }))).toBe(false);
  });
});

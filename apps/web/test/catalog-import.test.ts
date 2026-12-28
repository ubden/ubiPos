import type { CatalogView } from '@ubipos/contracts';
import { describe, expect, it } from 'vitest';
import { cellsToRows, compare, csvMoney, decodeText, guessMapping, parseCsv, parsePrice, readRows, taxFromText, tidyRows, toCsv } from '../src/features/catalog/import-parse.ts';

const bytes = (s: string) => new TextEncoder().encode(s);
/** Metni Windows-1254 ile yazar. */
function cp1254(s: string): Uint8Array {
  const table = new Map(Array.from({ length: 256 }, (_, i) => [new TextDecoder('windows-1254').decode(new Uint8Array([i])), i]));
  return Uint8Array.from([...s], (c) => table.get(c) ?? 63);
}

describe('metin çözme', () => {
  it('UTF-8, Windows-1254 ve UTF-16 kendiliğinden ayrılır', () => {
    const s = 'Şiş köfte;Çığ;İğde ğüşıöç';
    expect(decodeText(bytes(s))).toBe(s);
    expect(decodeText(cp1254(s))).toBe(s);
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0x5e, 0x01, 0x69, 0x00]))).toBe('Şi');
  });
});
describe('csv', () => {
  it('ayırıcıyı bulur; ondalık virgül yanıltmaz', () => {
    expect(parseCsv('Kategori;Ürün;Fiyat\r\nÇorba;Mercimek;45,50\r\nÇorba;Ezogelin;50,00')).toEqual([['Kategori', 'Ürün', 'Fiyat'], ['Çorba', 'Mercimek', '45,50'], ['Çorba', 'Ezogelin', '50,00']]);
    expect(parseCsv('Category,Name,Price\nSoup,Lentil,4.50\n')[1]).toEqual(['Soup', 'Lentil', '4.50']);
    expect(parseCsv('A\tB\n1,5\t2,5')[1]).toEqual(['1,5', '2,5']);
    expect(parseCsv('sep=|\na|b')).toEqual([['a', 'b']]);
  });
  it('tırnak içindeki ayırıcı, tırnak ve satır sonu korunur', () => {
    expect(parseCsv('\uFEFFad;açıklama\n"Çift ""özel""";"acılı; soğanlı\nsoslu"')).toEqual([['ad', 'açıklama'], ['Çift "özel"', 'acılı; soğanlı\nsoslu']]);
  });
  it('yazdığını geri okur, formül çalıştırmaz', () => {
    const rows = [['Kategori', 'Ürün'], ['Tatlı; soğuk', '=1+1'], ['"x"', '-5']];
    expect(parseCsv(toCsv(rows, 'tr-TR'))).toEqual([['Kategori', 'Ürün'], ['Tatlı; soğuk', "'=1+1"], ['"x"', '-5']]);
    expect(toCsv([['a', 'b']], 'en-GB')).toBe('\uFEFFa,b\r\n');
    expect([csvMoney(125_050, 'TRY', 'tr-TR'), csvMoney(125_050, 'EUR', 'en-GB')]).toEqual(['1250,50', '1250.50']);
  });
});
describe('fiyat', () => {
  it.each([
    ['45,50', 4550], ['45.5', 4550], ['₺1.250,00', 125_000], ['1,250.00', 125_000], ['1.250', 125_000], ['90 TL', 9000], ['12,50 €', 1250], ['EUR 7', 700], ['12,-', 1200], ['1 250,00', 125_000], ['0', 0],
    ['120/140', null], ['sorunuz', null], ['', null], ['-5', null], ['12,555,1', null], ['1,25,50', null], ['45.0000', 4500],
  ])('%s → %s', (text, want) => expect(parsePrice(text, 'TRY')).toBe(want));
});
describe('sütun eşleme', () => {
  const guess = (...head: string[]) => guessMapping([head, head.map(() => 'x')], 'TRY').mapping;
  it('Türkçe, İngilizce ve Almanca başlıkları tanır', () => {
    expect(guess('KATEGORİ', 'Ürün Adı', 'Porsiyon', 'Satış Fiyatı', 'Açıklama', 'KDV')).toEqual({ category: 0, name: 1, portion: 2, price: 3, description: 4, tax: 5 });
    expect(guess('Item name', 'Category', 'Price (EUR)', 'Description')).toEqual({ name: 0, category: 1, price: 2, description: 3 });
    expect(guess('Warengruppe', 'Bezeichnung', 'Größe', 'Preis', 'Beschreibung', 'MwSt')).toEqual({ category: 0, name: 1, portion: 2, price: 3, description: 4, tax: 5 });
    expect(guess('No', 'Ürün kategorisi', 'Ürün', 'KDV dahil fiyat')).toEqual({ category: 1, name: 2, price: 3 });
  });
  it('başlık birkaç satır aşağıda olabilir', () => {
    expect(guessMapping([['Çınaraltı Lokantası'], [''], ['Ürün', 'Fiyat'], ['Çay', '35']], 'TRY')).toEqual({ header: 2, mapping: { name: 0, price: 1 } });
  });
  it('başlık yoksa içeriğe bakar', () => {
    expect(guessMapping([['Çorba', 'Mercimek', '90'], ['Çorba', 'Ezogelin', '95'], ['Izgara', 'Köfte', '280,00']], 'TRY')).toEqual({ header: -1, mapping: { category: 0, name: 1, price: 2 } });
  });
});
describe('satırlar', () => {
  it('eksik ve hatalı satırın nedenini söyler, boş satırı atlar', () => {
    const rows = [['Kategori', 'Ürün', 'Fiyat'], ['Çorba', 'Mercimek', '90'], ['', '', ''], ['', 'Ezogelin', ''], ['', '', '50'], ['', 'Tarhana', 'sor']];
    const { header, mapping } = guessMapping(rows, 'TRY');
    expect(readRows(rows, header, mapping, 'TRY').map((r) => [r.line, r.category, r.name, r.price, r.error])).toEqual([[2, 'Çorba', 'Mercimek', 9000, null], [4, 'Çorba', 'Ezogelin', 0, 'noPrice'], [5, 'Çorba', '', 5000, 'noName'], [6, 'Çorba', 'Tarhana', 0, 'badPrice']]);
  });
  it('kategori sütunu yoksa başlık satırları kategoridir', () => {
    const rows = tidyRows([['Ürün', 'Fiyat'], ['Su', '15'], ['TATLILAR', ''], [' Baklava ', '180']]);
    expect(readRows(rows, 0, { name: 0, price: 1 }, 'TRY', 'Menü').map((r) => [r.category, r.name])).toEqual([['Menü', 'Su'], ['TATLILAR', 'Baklava']]);
    expect(readRows(rows, 0, { name: 0, price: 1 }, 'TRY')[0]?.error).toBe('noCategory');
  });
  it('Excel sayıları kuruşa hatasız çevrilir', () => {
    expect(cellsToRows([['Çay', 35, 4.35, 0.1 + 0.2, null, true]])).toEqual([['Çay', '35', '4.35', '0.30', '', 'true']]);
  });
  it('vergi sınıfını sözcükten çıkarır', () => {
    expect(['Yiyecek', 'Alkolsüz içecek', 'Alkollü içkiler', 'Heißgetränke', 'Weine', 'soft_drink', 'Çorbalar', ''].map(taxFromText)).toEqual(['food', 'soft_drink', 'alcohol', 'soft_drink', 'alcohol', 'soft_drink', null, null]);
  });
  it('var olan ürünle karşılaştırır', () => {
    const c = {
      categories: [{ id: 'k', name: 'İçecekler' }],
      products: [{ id: 'p', categoryId: 'k', name: 'Çay', portions: [{ id: 'a', name: 'Bardak', price: 3500, isDefault: true }, { id: 'b', name: 'Fincan', price: 5500, isDefault: false }] }],
    } as unknown as CatalogView;
    const rows = [['İÇECEKLER', 'ÇAY', '', '40'], ['İçecekler', 'Çay', 'Fincan', '55'], ['İçecekler', 'Çay', 'Demlik', '90'], ['İçecekler', 'Ayran', '', '40']];
    expect(compare(readRows(rows, -1, { category: 0, name: 1, portion: 2, price: 3 }, 'TRY'), c).map((r) => [r.state, r.oldPrice])).toEqual([['price', 3500], ['same', 5500], ['new', null], ['new', null]]);
  });
});

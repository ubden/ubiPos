import type { StockUnit } from '@ubipos/core';

/** Demo verisinin içeriği. Kişiler, adresler ve numaralar uydurmadır; metinler [tr, en, de] sırasındadır. */
export type L = readonly [tr: string, en: string, de: string];

/** Demo işletmesindeki kişiler. PIN'ler yalnız demoda geçerlidir ve ekranda yazar. */
export const DEMO_STAFF = [
  { key: 'waiter', name: ['Elif', 'Elif', 'Elif'], pin: '1111', color: '#0f8b8d' },
  { key: 'waiter', name: ['Emre', 'Emre', 'Emre'], pin: '5555', color: '#3f7d20' },
  { key: 'cashier', name: ['Kerem', 'Kerem', 'Kerem'], pin: '2222', color: '#a23b72' },
  { key: 'kitchen', name: ['Mutfak', 'Kitchen', 'Küche'], pin: '3333', color: '#b23a2e' },
  { key: 'courier', name: ['Ali', 'Ali', 'Ali'], pin: '4444', color: '#6b5bd2' },
] as const satisfies readonly { key: string; name: L; pin: string; color: string }[];

export const GROUPS = {
  dry: ['Kuru gıda', 'Dry goods', 'Trockenwaren'], produce: ['Sebze ve meyve', 'Fruit & vegetables', 'Obst & Gemüse'], meat: ['Et ve balık', 'Meat & fish', 'Fleisch & Fisch'],
  dairy: ['Süt ürünleri', 'Dairy', 'Milchprodukte'], drinks: ['İçecek', 'Drinks', 'Getränke'],
} as const satisfies Record<string, L>;
interface DemoIngredient {
  name: L;
  unit: StockUnit;
  group: keyof typeof GROUPS;
  /** 1 kg, 1 L veya 1 adedin alışı: [TRY, EUR]. */
  cost: [number, number];
}
export const INGREDIENTS = {
  coffee: { name: ['Kahve çekirdeği', 'Coffee beans', 'Kaffeebohnen'], unit: 'g', group: 'dry', cost: [900, 18] },
  tea: { name: ['Çay', 'Tea', 'Tee'], unit: 'g', group: 'dry', cost: [250, 14] },
  sugar: { name: ['Şeker', 'Sugar', 'Zucker'], unit: 'g', group: 'dry', cost: [42, 1.3] },
  rice: { name: ['Pirinç', 'Rice', 'Reis'], unit: 'g', group: 'dry', cost: [75, 2.4] },
  lentil: { name: ['Kırmızı mercimek', 'Red lentils', 'Rote Linsen'], unit: 'g', group: 'dry', cost: [70, 2.8] },
  chickpea: { name: ['Nohut', 'Chickpeas', 'Kichererbsen'], unit: 'g', group: 'dry', cost: [90, 2.6] },
  tahini: { name: ['Tahin', 'Tahini', 'Tahin'], unit: 'g', group: 'dry', cost: [260, 8.5] },
  pistachio: { name: ['Antep fıstığı', 'Pistachios', 'Pistazien'], unit: 'g', group: 'dry', cost: [1500, 38] },
  filo: { name: ['Yufka', 'Filo pastry', 'Yufkateig'], unit: 'g', group: 'dry', cost: [110, 4.2] },
  kadayif: { name: ['Kadayıf', 'Kadaif pastry', 'Kadayif-Teig'], unit: 'g', group: 'dry', cost: [160, 7.5] },
  bread: { name: ['Lavaş ve ekmek', 'Flatbread', 'Fladenbrot'], unit: 'pcs', group: 'dry', cost: [12, 0.35] },
  bun: { name: ['Burger ekmeği', 'Burger buns', 'Burgerbrötchen'], unit: 'pcs', group: 'dry', cost: [14, 0.5] },
  oil: { name: ['Zeytinyağı', 'Olive oil', 'Olivenöl'], unit: 'ml', group: 'dry', cost: [320, 9.5] },
  tomato: { name: ['Domates', 'Tomatoes', 'Tomaten'], unit: 'g', group: 'produce', cost: [45, 2.6] },
  cucumber: { name: ['Salatalık', 'Cucumbers', 'Gurken'], unit: 'g', group: 'produce', cost: [40, 2.2] },
  pepper: { name: ['Biber', 'Peppers', 'Paprika'], unit: 'g', group: 'produce', cost: [60, 3.4] },
  onion: { name: ['Soğan', 'Onions', 'Zwiebeln'], unit: 'g', group: 'produce', cost: [22, 1.3] },
  lettuce: { name: ['Marul', 'Lettuce', 'Kopfsalat'], unit: 'g', group: 'produce', cost: [70, 3.8] },
  potato: { name: ['Patates', 'Potatoes', 'Kartoffeln'], unit: 'g', group: 'produce', cost: [24, 1.2] },
  lemon: { name: ['Limon', 'Lemons', 'Zitronen'], unit: 'g', group: 'produce', cost: [55, 2.9] },
  orange: { name: ['Portakal', 'Oranges', 'Orangen'], unit: 'g', group: 'produce', cost: [35, 2.1] },
  mince: { name: ['Kıyma', 'Minced beef', 'Rinderhack'], unit: 'g', group: 'meat', cost: [620, 11.5] },
  steak: { name: ['Dana antrikot', 'Rib-eye', 'Entrecôte'], unit: 'g', group: 'meat', cost: [950, 27] },
  chicken: { name: ['Tavuk', 'Chicken', 'Hähnchen'], unit: 'g', group: 'meat', cost: [210, 7.5] },
  bass: { name: ['Levrek', 'Sea bass', 'Wolfsbarsch'], unit: 'pcs', group: 'meat', cost: [180, 6.2] },
  milk: { name: ['Süt', 'Milk', 'Milch'], unit: 'ml', group: 'dairy', cost: [45, 1.2] },
  yogurt: { name: ['Yoğurt', 'Yoghurt', 'Joghurt'], unit: 'g', group: 'dairy', cost: [60, 2.3] },
  feta: { name: ['Beyaz peynir', 'White cheese', 'Weißkäse'], unit: 'g', group: 'dairy', cost: [320, 9] },
  cheddar: { name: ['Kaşar peyniri', 'Yellow cheese', 'Schnittkäse'], unit: 'g', group: 'dairy', cost: [420, 10.5] },
  egg: { name: ['Yumurta', 'Eggs', 'Eier'], unit: 'pcs', group: 'dairy', cost: [5.5, 0.28] },
  water: { name: ['Su 33 cl', 'Water 33 cl', 'Wasser 0,33 l'], unit: 'pcs', group: 'drinks', cost: [5, 0.3] },
  soda: { name: ['Maden suyu', 'Sparkling water', 'Mineralwasser'], unit: 'pcs', group: 'drinks', cost: [9, 0.45] },
  cola: { name: ['Kola', 'Cola', 'Cola'], unit: 'pcs', group: 'drinks', cost: [28, 0.65] },
  beer: { name: ['Fıçı bira', 'Draught beer', 'Fassbier'], unit: 'ml', group: 'drinks', cost: [140, 2.6] },
  wine: { name: ['Şarap', 'Wine', 'Wein'], unit: 'ml', group: 'drinks', cost: [380, 5.8] },
  raki: { name: ['Rakı', 'Rakı', 'Raki'], unit: 'ml', group: 'drinks', cost: [1100, 15] },
} as const satisfies Record<string, DemoIngredient>;
export type IngredientKey = keyof typeof INGREDIENTS;

/** Ürünün ilk porsiyonu için reçete; anahtar örnek ürünün görsel adıdır. Miktar gram, mililitre veya adet. */
export const RECIPES: Record<string, Partial<Record<IngredientKey, number>>> = {
  'turkish-coffee': { coffee: 8, sugar: 5 }, 'black-tea': { tea: 3, sugar: 6 }, espresso: { coffee: 9 }, latte: { coffee: 9, milk: 220 }, cappuccino: { coffee: 9, milk: 150 }, salep: { milk: 220, sugar: 15 },
  'still-water': { water: 1 }, 'sparkling-water': { soda: 1 }, ayran: { yogurt: 150 }, 'homemade-lemonade': { lemon: 160, sugar: 25 }, cola: { cola: 1 }, 'fresh-orange-juice': { orange: 550 },
  kunefe: { kadayif: 120, feta: 60, sugar: 60, pistachio: 10 }, 'basque-cheesecake': { feta: 110, egg: 1, sugar: 35 }, 'rice-pudding': { milk: 220, rice: 25, sugar: 30 }, baklava: { filo: 90, pistachio: 40, sugar: 60 },
  'turkish-breakfast-spread': { egg: 4, feta: 120, cheddar: 100, tomato: 200, cucumber: 150, bread: 4, tea: 12 }, menemen: { egg: 3, tomato: 180, pepper: 60, oil: 15 }, 'cheese-toastie': { bread: 1, cheddar: 90, tomato: 60 }, 'simit-plate': { bread: 1, feta: 60, tomato: 60, cucumber: 50 },
  'lentil-soup': { lentil: 70, onion: 30, oil: 10, lemon: 30 }, hummus: { chickpea: 90, tahini: 35, oil: 15, bread: 1 }, 'shepherds-salad': { tomato: 160, cucumber: 110, pepper: 40, onion: 40, oil: 15 }, 'mixed-meze-plate': { chickpea: 60, yogurt: 90, feta: 80, tomato: 80, pepper: 60, oil: 25, bread: 1 },
  'cheese-rolls': { filo: 90, feta: 90, oil: 30 }, 'adana-kebab': { mince: 180, bread: 1, tomato: 80, pepper: 40, onion: 50 }, 'grilled-meatballs': { mince: 170, onion: 30, rice: 60, tomato: 60 }, 'rib-eye-steak': { steak: 280, potato: 180 }, 'chicken-skewer': { chicken: 220, rice: 60, tomato: 60, pepper: 40 },
  'grilled-sea-bass': { bass: 1, lemon: 40, lettuce: 40, onion: 20 }, 'french-fries': { potato: 260, oil: 20 }, 'onion-rings': { onion: 180, oil: 25 }, rice: { rice: 80, oil: 8 },
  'draught-beer': { beer: 330 }, 'red-wine': { wine: 150 }, 'white-wine': { wine: 150 }, raki: { raki: 50 },
  'classic-burger': { mince: 150, bun: 1, cheddar: 25, lettuce: 20, tomato: 40 }, 'chicken-burger': { chicken: 150, bun: 1, lettuce: 40 }, 'beef-doner-wrap': { steak: 90, bread: 1, tomato: 50, onion: 30 }, 'falafel-wrap': { chickpea: 100, bread: 1, tahini: 20, lettuce: 40 },
};

export const SUPPLIERS: readonly L[] = [['Merkez Gıda', 'Central Foods', 'Zentral Lebensmittel'], ['Hal Manav', 'Market Garden Produce', 'Gemüse am Markt']];
export const EXPENSES: readonly L[] = [['Ekmek ve buz', 'Bread and ice', 'Brot und Eis'], ['Temizlik malzemesi', 'Cleaning supplies', 'Reinigungsmittel'], ['Taksi', 'Taxi', 'Taxi']];

/** Adres ülkeye göre, ad her dilde aynıdır. */
export const CUSTOMERS: readonly { name: string; tr: [text: string, district: string]; de: [text: string, district: string]; company?: L }[] = [
  { name: 'Zeynep Arslan', tr: ['Gül Sokak 5, Daire 8', 'Moda'], de: ['Ahornweg 12', 'Pankow'] },
  { name: 'Mert Demir', tr: ['Çam Caddesi 19/3', 'Fenerbahçe'], de: ['Seestr. 4', 'Wedding'] },
  { name: 'Ece Yıldız', tr: ['Lale Sokak 2', 'Göztepe'], de: ['Gartenstr. 31', 'Mitte'] },
  { name: 'Lena Vogt', tr: ['Menekşe Sokak 14/6', 'Moda'], de: ['Lindenallee 7', 'Pankow'] },
  { name: 'Jonas Beck', tr: ['Deniz Caddesi 41/2', 'Caddebostan'], de: ['Birkenstr. 22', 'Moabit'] },
  { name: 'Selin Kaya', tr: ['Kiraz Sokak 9', 'Erenköy'], de: ['Uferweg 3', 'Wedding'] },
  { name: 'Emma Wolf', tr: ['Papatya Sokak 27/5', 'Göztepe'], de: ['Rosenweg 18', 'Mitte'] },
  { name: 'Can Aydın', tr: ['Meltem Sokak 6', 'Fenerbahçe'], de: ['Kastanienweg 9', 'Pankow'] },
  { name: 'Derya Şahin', tr: ['Zambak Sokak 11/4', 'Moda'], de: ['Wiesenstr. 40', 'Wedding'], company: ['Köşe Kitabevi', 'Corner Bookshop', 'Buchladen an der Ecke'] },
];
export const RESERVATIONS: readonly { name: string; guests: number; after: number; note: L }[] = [
  { name: 'Ayşe Demir', guests: 4, after: 45, note: ['', '', ''] }, { name: 'Murat Kaya', guests: 2, after: 60, note: ['Cam kenarı', 'Window table', 'Am Fenster'] }, { name: 'Lena Hoffmann', guests: 6, after: 90, note: ['', '', ''] },
  { name: 'Can Yıldız', guests: 3, after: 150, note: ['Doğum günü', 'Birthday', 'Geburtstag'] }, { name: 'Zeynep Arslan', guests: 8, after: 180, note: ['Bebek sandalyesi', 'High chair', 'Kinderstuhl'] },
];

import type { Allergen, SAMPLE_MENUS } from '@ubipos/contracts';
import type { TaxClass } from '@ubipos/core';

type L = [tr: string, en: string, de: string];
interface SampleProduct {
  name: L;
  desc?: L;
  /** Fiyatlar: [TRY, EUR] ana birimde. */
  price: [number, number];
  portions?: { name: L; price: [number, number]; factor?: number }[];
  tax?: TaxClass;
  allergens?: Allergen[];
  mods?: ('milk' | 'cook' | 'extras' | 'sauce' | 'drink_size')[];
  featured?: boolean;
  course?: number;
}
interface SampleCategory {
  name: L;
  color: string;
  icon: string;
  station: 'kitchen' | 'bar';
  tax: TaxClass;
  items: SampleProduct[];
}

export const SAMPLE_GROUPS: Record<string, { name: L; min: number; max: number; items: { name: L; price: [number, number]; def?: boolean }[] }> = {
  milk: { name: ['Süt seçimi', 'Milk', 'Milch'], min: 1, max: 1, items: [
    { name: ['Tam yağlı süt', 'Whole milk', 'Vollmilch'], price: [0, 0], def: true }, { name: ['Laktozsuz süt', 'Lactose-free milk', 'Laktosefreie Milch'], price: [15, 0.4] }, { name: ['Yulaf sütü', 'Oat milk', 'Hafermilch'], price: [25, 0.6] }] },
  cook: { name: ['Pişirme', 'Cooking', 'Garstufe'], min: 1, max: 1, items: [
    { name: ['Az pişmiş', 'Rare', 'Englisch'], price: [0, 0] }, { name: ['Orta', 'Medium', 'Medium'], price: [0, 0], def: true }, { name: ['İyi pişmiş', 'Well done', 'Durchgebraten'], price: [0, 0] }] },
  extras: { name: ['Ekstralar', 'Extras', 'Extras'], min: 0, max: 5, items: [
    { name: ['Ekstra peynir', 'Extra cheese', 'Extra Käse'], price: [35, 1.2] }, { name: ['Mantar', 'Mushrooms', 'Champignons'], price: [30, 1] }, { name: ['Jalapeno', 'Jalapeño', 'Jalapeño'], price: [20, 0.8] }] },
  sauce: { name: ['Sos', 'Sauce', 'Soße'], min: 0, max: 3, items: [
    { name: ['Ketçap', 'Ketchup', 'Ketchup'], price: [0, 0] }, { name: ['Mayonez', 'Mayonnaise', 'Mayonnaise'], price: [0, 0] }, { name: ['Acı sos', 'Hot sauce', 'Scharfe Soße'], price: [10, 0.5] }] },
};

const coffee: SampleCategory = { name: ['Sıcak içecekler', 'Hot drinks', 'Heißgetränke'], color: '#7b4b2a', icon: 'coffee', station: 'bar', tax: 'soft_drink', items: [
  { name: ['Türk kahvesi', 'Turkish coffee', 'Türkischer Mokka'], desc: ['Lokum eşliğinde, bakır cezvede', 'Brewed in a copper pot, served with Turkish delight', 'Im Kupferkännchen gebrüht, mit Lokum'], price: [90, 3.2], featured: true },
  { name: ['Çay', 'Black tea', 'Schwarzer Tee'], price: [35, 2], portions: [{ name: ['Bardak', 'Glass', 'Glas'], price: [35, 2] }, { name: ['Fincan', 'Cup', 'Tasse'], price: [55, 2.8], factor: 1500 }] },
  { name: ['Espresso', 'Espresso', 'Espresso'], price: [85, 2.6], portions: [{ name: ['Tek', 'Single', 'Einfach'], price: [85, 2.6] }, { name: ['Duble', 'Double', 'Doppelt'], price: [110, 3.6], factor: 2000 }] },
  { name: ['Latte', 'Latte', 'Latte macchiato'], price: [130, 4.2], allergens: ['milk'], mods: ['milk'], featured: true }, { name: ['Cappuccino', 'Cappuccino', 'Cappuccino'], price: [130, 3.9], allergens: ['milk'], mods: ['milk'] },
  { name: ['Sahlep', 'Salep', 'Salep'], price: [140, 4.5], allergens: ['milk'] }] };
const cold: SampleCategory = { name: ['Soğuk içecekler', 'Cold drinks', 'Kaltgetränke'], color: '#0f8b8d', icon: 'cup-soda', station: 'bar', tax: 'soft_drink', items: [
  { name: ['Su', 'Still water', 'Stilles Wasser'], price: [25, 2.5], portions: [{ name: ['33 cl', '33 cl', '0,33 l'], price: [25, 2.5] }, { name: ['75 cl', '75 cl', '0,75 l'], price: [60, 5.5], factor: 2270 }] },
  { name: ['Maden suyu', 'Sparkling water', 'Sprudelwasser'], price: [45, 2.8] }, { name: ['Ayran', 'Ayran', 'Ayran'], price: [50, 2.8], allergens: ['milk'] },
  { name: ['Ev yapımı limonata', 'Homemade lemonade', 'Hausgemachte Limonade'], desc: ['Taze nane ve limon', 'Fresh mint and lemon', 'Mit frischer Minze und Zitrone'], price: [120, 4.8], featured: true }, { name: ['Kola', 'Cola', 'Cola'], price: [75, 3.2] }, { name: ['Portakal suyu', 'Fresh orange juice', 'Frischer Orangensaft'], price: [130, 4.9] }] };
const desserts: SampleCategory = { name: ['Tatlılar', 'Desserts', 'Desserts'], color: '#a23b72', icon: 'cake-slice', station: 'kitchen', tax: 'food', items: [
  { name: ['Künefe', 'Künefe', 'Künefe'], desc: ['Antep fıstığı ve kaymak ile', 'With pistachio and clotted cream', 'Mit Pistazien und Kaymak'], price: [260, 8.5], allergens: ['gluten', 'milk', 'nuts'], course: 3, featured: true },
  { name: ['San Sebastian cheesecake', 'Basque cheesecake', 'Baskischer Käsekuchen'], price: [240, 6.9], allergens: ['gluten', 'milk', 'eggs'], course: 3 }, { name: ['Sütlaç', 'Rice pudding', 'Milchreis'], price: [160, 5.5], allergens: ['milk'], course: 3 },
  { name: ['Baklava', 'Baklava', 'Baklava'], price: [280, 7.9], portions: [{ name: ['½ porsiyon', 'Half portion', 'Halbe Portion'], price: [150, 4.2], factor: 500 }, { name: ['1 porsiyon', 'Full portion', 'Ganze Portion'], price: [280, 7.9] }], allergens: ['gluten', 'nuts', 'milk'], course: 3 }] };
const breakfast: SampleCategory = { name: ['Kahvaltı', 'Breakfast', 'Frühstück'], color: '#c98a1b', icon: 'egg-fried', station: 'kitchen', tax: 'food', items: [
  { name: ['Serpme kahvaltı', 'Turkish breakfast spread', 'Türkisches Frühstück'], desc: ['İki kişilik; peynirler, zeytin, reçel, yumurta, sınırsız çay', 'For two: cheeses, olives, jams, eggs, endless tea', 'Für zwei: Käse, Oliven, Konfitüre, Eier, Tee ohne Ende'], price: [850, 26], allergens: ['gluten', 'milk', 'eggs'], featured: true },
  { name: ['Menemen', 'Menemen', 'Menemen'], price: [190, 8.5], allergens: ['eggs'], mods: ['extras'] }, { name: ['Kaşarlı tost', 'Cheese toastie', 'Käsetoast'], price: [170, 5.9], allergens: ['gluten', 'milk'] }, { name: ['Simit tabağı', 'Simit plate', 'Simit-Teller'], price: [160, 6.5], allergens: ['gluten', 'sesame', 'milk'] }] };
const starters: SampleCategory = { name: ['Başlangıçlar', 'Starters', 'Vorspeisen'], color: '#3f7d20', icon: 'salad', station: 'kitchen', tax: 'food', items: [
  { name: ['Mercimek çorbası', 'Lentil soup', 'Linsensuppe'], price: [110, 5.5], course: 1, featured: true }, { name: ['Humus', 'Hummus', 'Hummus'], price: [140, 6.5], allergens: ['sesame'], course: 1 }, { name: ['Çoban salata', 'Shepherd’s salad', 'Hirtensalat'], price: [150, 7.2], course: 1 },
  { name: ['Karışık meze tabağı', 'Mixed meze plate', 'Gemischte Meze'], price: [320, 14.5], allergens: ['milk', 'nuts'], course: 1 }, { name: ['Sigara böreği', 'Cheese rolls', 'Käseröllchen'], price: [150, 6.9], allergens: ['gluten', 'milk'], course: 1 }] };
const grills: SampleCategory = { name: ['Izgaralar', 'From the grill', 'Vom Grill'], color: '#b23a2e', icon: 'flame', station: 'kitchen', tax: 'food', items: [
  { name: ['Adana kebap', 'Adana kebab', 'Adana Kebap'], desc: ['Közlenmiş biber, sumaklı soğan, lavaş', 'Charred pepper, sumac onions, flatbread', 'Gegrillte Paprika, Sumach-Zwiebeln, Fladenbrot'], price: [420, 16.9], portions: [{ name: ['1 porsiyon', 'Full portion', 'Ganze Portion'], price: [420, 16.9] }, { name: ['1½ porsiyon', '1½ portion', '1½ Portionen'], price: [590, 23.5], factor: 1500 }], allergens: ['gluten'], course: 2, featured: true },
  { name: ['Izgara köfte', 'Grilled meatballs', 'Gegrillte Köfte'], price: [380, 15.5], portions: [{ name: ['1 porsiyon', 'Full portion', 'Ganze Portion'], price: [380, 15.5] }, { name: ['½ porsiyon', 'Half portion', 'Halbe Portion'], price: [220, 9], factor: 500 }], allergens: ['gluten', 'eggs'], course: 2 },
  { name: ['Dana antrikot', 'Rib-eye steak', 'Entrecôte'], price: [890, 28.9], mods: ['cook'], course: 2 }, { name: ['Tavuk şiş', 'Chicken skewer', 'Hähnchenspieß'], price: [340, 14.9], course: 2 }, { name: ['Izgara levrek', 'Grilled sea bass', 'Gegrillter Wolfsbarsch'], price: [560, 21.9], allergens: ['fish'], course: 2 }] };
const wine: SampleCategory = { name: ['Alkollü içecekler', 'Beer & wine', 'Bier & Wein'], color: '#6a2c5b', icon: 'wine', station: 'bar', tax: 'alcohol', items: [
  { name: ['Fıçı bira', 'Draught beer', 'Bier vom Fass'], price: [190, 4.5], portions: [{ name: ['33 cl', '33 cl', '0,33 l'], price: [190, 4.5] }, { name: ['50 cl', '50 cl', '0,5 l'], price: [250, 5.9], factor: 1515 }], allergens: ['gluten'] }, { name: ['Kırmızı şarap', 'Red wine', 'Rotwein'], price: [290, 6.9], allergens: ['sulphites'] }, { name: ['Beyaz şarap', 'White wine', 'Weißwein'], price: [290, 6.9], allergens: ['sulphites'] }, { name: ['Rakı', 'Rakı', 'Raki'], price: [280, 5.5] }] };
const burgers: SampleCategory = { name: ['Burger & dürüm', 'Burgers & wraps', 'Burger & Wraps'], color: '#c8553d', icon: 'hamburger', station: 'kitchen', tax: 'food', items: [
  { name: ['Klasik burger', 'Classic burger', 'Klassischer Burger'], desc: ['150 g dana köfte, turşu, özel sos', '150 g beef patty, pickles, house sauce', '150 g Rindfleisch, Gurken, Haussoße'], price: [290, 10.9], allergens: ['gluten', 'eggs', 'sesame'], mods: ['cook', 'extras', 'sauce'], featured: true },
  { name: ['Tavuk burger', 'Chicken burger', 'Hähnchenburger'], price: [250, 9.9], allergens: ['gluten', 'eggs'], mods: ['extras', 'sauce'] }, { name: ['Et döner dürüm', 'Beef döner wrap', 'Döner Dürüm'], price: [270, 8.9], allergens: ['gluten'], mods: ['sauce'], featured: true }, { name: ['Falafel dürüm', 'Falafel wrap', 'Falafel Dürüm'], price: [210, 7.5], allergens: ['gluten', 'sesame'], mods: ['sauce'] }] };
const sides: SampleCategory = { name: ['Yan ürünler', 'Sides', 'Beilagen'], color: '#b7791f', icon: 'utensils', station: 'kitchen', tax: 'food', items: [
  { name: ['Patates kızartması', 'French fries', 'Pommes frites'], price: [110, 4.2], portions: [{ name: ['Orta', 'Medium', 'Mittel'], price: [110, 4.2] }, { name: ['Büyük', 'Large', 'Groß'], price: [150, 5.4], factor: 1500 }], mods: ['sauce'] }, { name: ['Soğan halkası', 'Onion rings', 'Zwiebelringe'], price: [120, 4.8], allergens: ['gluten'] }, { name: ['Pilav', 'Rice', 'Reis'], price: [80, 3.5] }] };

/** Örnek ürünün görseli: `assets/samples/<ad>.webp`. Ad, İngilizce ürün adından gelir. */
export const imageKey = (p: Pick<SampleProduct, 'name'>): string => p.name[1].normalize('NFD').replace(/[\u0300-\u036f’]/g, '').replace(/ı/g, 'i').toLowerCase().replace(/[^a-z0-9]+/g, '-');

export const MENUS: Record<(typeof SAMPLE_MENUS)[number], SampleCategory[]> = {
  none: [],
  cafe: [coffee, cold, breakfast, desserts],
  restaurant: [starters, grills, sides, desserts, cold, wine, coffee],
  fast_food: [burgers, sides, cold, desserts, coffee],
};

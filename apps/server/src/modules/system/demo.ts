import { DEFAULT_ROLES, type Permission, PERMISSIONS, type SetupInput, type zDemoSetup, zLineInput, zNewDelivery, zSetup } from '@ubipos/contracts';
import { addDays, blendShares, computeBill, newId, sum, taxShares, zonedTime } from '@ubipos/core';
import { and, asc, eq, gt, isNull, sql } from 'drizzle-orm';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';
import type { z } from 'zod';
import { type Actor, countryOf, Ctx, today } from '../../kernel/app.ts';
import { seedText, translator } from '../../kernel/i18n.ts';
import { printers } from '../../integrations/printing/schema.ts';
import { users } from '../auth/schema.ts';
import { billLines, bills, paymentMethods, payments } from '../billing/schema.ts';
import { planBill, refund, settle } from '../billing/service.ts';
import { closeCash, closeDay, moveCash, openCash, summarize } from '../cash/service.ts';
import { registers } from '../cash/schema.ts';
import { categories, modifierGroups, modifiers, portions, productModifierGroups, products, stations } from '../catalog/schema.ts';
import { customerLedger, customers } from '../customers/schema.ts';
import { balanceOf, collect, saveCustomer } from '../customers/service.ts';
import { cashWith, settleCourier, unsettled } from '../delivery/account.ts';
import { deliveries } from '../delivery/schema.ts';
import { assign, createDelivery, move, saveCourier } from '../delivery/service.ts';
import { areas, decor, tables } from '../floor/schema.ts';
import { serviceCalls } from '../guest/schema.ts';
import { kitchenTickets } from '../kitchen/schema.ts';
import { moveTicket, ticketItem } from '../kitchen/service.ts';
import { lineEvents, orderLines, orders } from '../orders/schema.ts';
import { addLines, compLine, getOrder, linesOf, openOrder, type ResolvedLine, resolveLine, sendLines, touch, voidLine } from '../orders/service.ts';
import { billInput, type LineRow, openQty, unitWithModifiers } from '../orders/totals.ts';
import { saveReservation } from '../reservations/service.ts';
import { purchase, waste } from '../stock/documents.ts';
import { stockHooks } from '../stock/hooks.ts';
import { warehouses } from '../stock/schema.ts';
import { saveIngredient, saveRecipe, saveSupplier } from '../stock/service.ts';
import { auditLog, counters } from './schema.ts';
import { CUSTOMERS, DEMO_STAFF, EXPENSES, GROUPS, type IngredientKey, INGREDIENTS, type L, RECIPES, RESERVATIONS, SUPPLIERS } from './demo-data.ts';
import { imageKey, MENUS } from './sample-menus.ts';
import { runSetup } from './setup.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
const NAMES: Record<z.output<typeof zDemoSetup>['menu'], L> = { restaurant: ['Çınaraltı', 'Linden House', 'Lindenhof'], cafe: ['Köşe Kafe', 'Corner Café', 'Café am Eck'], fast_food: ['Lezzet Durağı', 'Burger Stop', 'Burger-Stopp'] };
/** Grup büyüklüğü başına satılan ürünler: [kategori simgesi, kişi başına olasılık, yalnız bu saatlerde]. */
const HABITS: Record<keyof typeof NAMES, readonly [icon: string, chance: number, from?: number, to?: number][]> = {
  restaurant: [['salad', 0.45], ['flame', 0.9], ['utensils', 0.25], ['cup-soda', 0.75], ['wine', 0.4, 18, 24], ['cake-slice', 0.3], ['coffee', 0.45]],
  cafe: [['coffee', 0.95], ['egg-fried', 0.55, 8, 14], ['cake-slice', 0.5, 12, 24], ['cup-soda', 0.45]],
  fast_food: [['hamburger', 0.95], ['utensils', 0.65], ['cup-soda', 0.85], ['cake-slice', 0.12], ['coffee', 0.12]],
};
/** Günün saatlerine göre yoğunluk. */
const RUSH: Record<keyof typeof NAMES, readonly number[]> = {
  restaurant: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 7, 9, 5, 2, 2, 4, 8, 12, 12, 8, 3, 0], cafe: [0, 0, 0, 0, 0, 0, 0, 0, 4, 8, 9, 7, 7, 6, 7, 9, 9, 7, 5, 4, 3, 2, 0, 0], fast_food: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 6, 11, 11, 6, 4, 4, 6, 10, 11, 9, 6, 3, 0],
};
/** Kurulum bitince dolu duran masalar (sıra numarası). */
const LIVE = [0, 2, 5, 7, 10, 13, 16];
/** Hafta içi ve hafta sonu günlük adisyon; pazardan başlar. */
const WEEK = [21, 13, 13, 14, 16, 22, 25];

/** Aynı tohum aynı günü üretir: ekran görüntüleri ve testler oynamaz. */
function dice(seed: number) {
  let a = seed;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  const int = (from: number, to: number) => from + Math.floor(next() * (to - from + 1));
  const weighted = (w: readonly number[]) => {
    let left = next() * sum(w);
    const i = w.findIndex((x) => (left -= x) < 0);
    return i < 0 ? w.length - 1 : i;
  };
  return { next, int, weighted, chance: (p: number) => next() < p, pick: <T>(list: readonly T[]) => list[Math.floor(next() * list.length)] as T };
}

type Row<T extends SQLiteTable> = T['$inferInsert'];
type Line = z.output<typeof zLineInput>;
interface Planned { at: number; stay: number; type: 'dine_in' | 'takeaway' | 'delivery'; guests: number; lines: Line[]; customer: number; tableId: string | null }

/**
 * Demo işletmesini kurar: menü, kişiler, stok, son haftaların satışları ve şu an süren servis.
 * Kayıtlar programın kendi komutlarıyla geçmiş saatlere yazılır; raporlar, stok ve gün sonları bu yüzden birbirini tutar.
 */
export function runDemo(ctx: Ctx, input: z.output<typeof zDemoSetup>, hashes: { owner: string; staff: string[] }, days = 45): { ownerId: string } {
  const { app, db } = ctx;
  const { menu } = input;
  const lang = Math.max(0, ['tr', 'en', 'de'].indexOf(input.language));
  const say = (l: L): string => l[lang] as string;
  const s = seedText(input.language);
  const list = (key: string): string[] => (s.dict[key] as unknown as string[]) ?? [];
  const euro = input.country === 'DE';
  const rnd = dice(20_260_101);

  const setup: SetupInput = {
    language: input.language, country: input.country, venueName: say(NAMES[menu]), venueType: menu, ownerName: input.ownerName, ownerPin: input.ownerPin, sampleMenu: menu, printer: null,
    areas: [{ name: say(['Salon', 'Main room', 'Gastraum']), tables: 12 }, { name: say(['Bahçe', 'Garden', 'Garten']), tables: 8 }],
  };
  const { ownerId } = runSetup(ctx, zSetup.parse(setup), hashes.owner);
  const pins: Record<string, string> = {};
  app.settings.set('demo', { pins });
  app.settings.set('venue', { ...app.settings.get('venue'), address: euro ? 'Ahornweg 1, 10115 Berlin' : 'Çınar Caddesi No: 1, Kadıköy / İstanbul', phone: euro ? '030 23125 000' : '0216 000 00 00' });
  app.settings.set('qrMenu', { ...app.settings.get('qrMenu'), ordering: true });

  const actor = (id: string, name: string, key: string): Actor => ({ id, name, isOwner: key === 'owner', language: null, roleId: `role-${key}`, permissions: new Set<Permission>(key === 'owner' ? PERMISSIONS : DEFAULT_ROLES[key]), areaIds: [] });
  const owner = actor(ownerId, input.ownerName, 'owner');
  const staff = DEMO_STAFF.map((p, i) => {
    const id = newId();
    db.insert(users).values({ id, name: say(p.name), color: p.color, roleId: `role-${p.key}`, pinHash: hashes.staff[i] as string, pinLength: p.pin.length, language: null, isOwner: false, grants: [], denies: [], createdAt: ctx.now }).run();
    pins[id] = p.pin;
    return actor(id, say(p.name), p.key);
  });
  app.settings.set('demo', { pins });
  const waiters = staff.filter((_, i) => DEMO_STAFF[i]?.key === 'waiter');
  const cashier = staff[DEMO_STAFF.findIndex((p) => p.key === 'cashier')] as Actor;
  const rider = staff[DEMO_STAFF.findIndex((p) => p.key === 'courier')] as Actor;
  const cook = staff[DEMO_STAFF.findIndex((p) => p.key === 'kitchen')] as Actor;
  const as = (who: Actor, at: number) => new Ctx(app, who, null, at);

  furnish(ctx, say);

  // --- Ürünler: ekrandaki sırayla, seçenekleri ve reçete anahtarıyla.
  const goods = db.select().from(products).orderBy(asc(products.categoryId), asc(products.sort)).all();
  const keyOf = new Map(MENUS[menu].flatMap((c) => c.items.map((p) => [p.name[lang], imageKey(p)] as const)));
  const icons = new Map(db.select().from(categories).all().map((c) => [c.id, c.icon]));
  const optional = db.select({ productId: productModifierGroups.productId, id: modifiers.id }).from(productModifierGroups).innerJoin(modifierGroups, eq(modifierGroups.id, productModifierGroups.groupId)).innerJoin(modifiers, eq(modifiers.groupId, modifierGroups.id)).where(eq(modifierGroups.min, 0)).all();
  const sizes = db.select().from(portions).orderBy(asc(portions.sort)).all();
  const shelf = Map.groupBy(goods.map((p) => ({ ...p, key: keyOf.get(p.name) as string, extras: optional.filter((x) => x.productId === p.id).map((x) => x.id), sizes: sizes.filter((x) => x.productId === p.id) })), (p) => icons.get(p.categoryId) ?? '');
  const byId = new Map([...shelf.values()].flat().map((p) => [p.id, p]));
  const lineOf = (icon: string, guests = 1): Line => {
    const choice = shelf.get(icon) as NonNullable<ReturnType<typeof shelf.get>>;
    // İlk ürünler daha çok satılır.
    const p = choice[rnd.weighted(choice.map((x, i) => (x.featured ? 4 : 2) / (1 + i * 0.35)))] as (typeof choice)[number];
    const size = p.sizes.length > 1 && rnd.chance(0.3) ? rnd.pick(p.sizes.filter((x) => !x.isDefault)) : undefined;
    return zLineInput.parse({ id: newId(), productId: p.id, ...(size ? { portionId: size.id } : {}), qty: 1000 * (guests > 3 && rnd.chance(0.4) ? 2 : 1), modifiers: p.extras.length && rnd.chance(0.3) ? [{ id: rnd.pick(p.extras) }] : [], note: rnd.chance(0.06) ? rnd.pick(list('notes')) : '' });
  };
  const order = (guests: number, hour: number): Line[] => {
    const out: Line[] = [];
    for (const [icon, chance, from = 0, to = 24] of HABITS[menu]) for (let g = 0; g < guests && hour >= from && hour < to; g++) if (rnd.chance(chance)) out.push(lineOf(icon, guests));
    return out.length ? out : [lineOf(HABITS[menu][0]?.[0] as string)];
  };

  // --- Önce günler planlanır; alışlar satılacak miktara göre yazılır.
  const profile = countryOf(app);
  const zone = profile.timeZone;
  const todayDate = today(app, ctx.now);
  const room = db.select().from(tables).all();
  /** Açılış saatleri verilen siparişlere masa, süre ve ürün seçer; aynı masa üst üste binmez. */
  const arrange = (starts: { hour: number; at: number }[], seats = room): Planned[] => {
    const free = new Map(seats.map((t) => [t.id, 0]));
    return starts.sort((a, b) => a.at - b.at).map(({ hour, at }) => {
      const kind = rnd.next();
      const guests = [1, 2, 2, 2, 3, 4, 4, 5, 6][rnd.int(0, 8)] as number;
      const stay = (menu === 'restaurant' ? rnd.int(40, 95) : rnd.int(33, 65)) * MIN;
      const open = [...free].filter(([, until]) => until < at);
      const table = kind < 0.72 && open.length ? rnd.pick(open) : undefined;
      if (table) free.set(table[0], at + stay + 5 * MIN);
      const type = table ? 'dine_in' : kind < 0.86 ? 'takeaway' : 'delivery';
      return { at, stay: table ? stay : rnd.int(14, 40) * MIN, type, guests: table ? guests : 0, lines: order(table ? guests : rnd.int(1, 3), hour), customer: rnd.int(0, CUSTOMERS.length - 1), tableId: table?.[0] ?? null };
    });
  };
  const plan: Planned[][] = [];
  for (let d = days; d >= 1; d--) {
    const date = addDays(todayDate, -d);
    const n = Math.round((WEEK[new Date(`${date}T12:00:00Z`).getUTCDay()] as number) * (0.85 + rnd.next() * 0.3) * (menu === 'restaurant' ? 1 : 1.25) * (1.12 - d * 0.004));
    plan.push(arrange(Array.from({ length: n }, () => {
      const hour = rnd.weighted(RUSH[menu]);
      return { hour, at: zonedTime(date, hour * 60 + rnd.int(0, 59), zone) };
    })));
  }

  // --- Depo: yalnız bu menüde kullanılan malzemeler.
  const recipes = [...byId.values()].flatMap((p) => (RECIPES[p.key] ? [[p.id, Object.entries(RECIPES[p.key] ?? {}) as [IngredientKey, number][]] as const] : []));
  const used = new Set(recipes.flatMap(([, items]) => items.map(([k]) => k)));
  const stock = new Map([...used].map((k) => [k, newId()]));
  const factorOf = new Map(sizes.map((x) => [x.id, x.factor / 1000]));
  const need = (list: readonly Planned[]): Map<IngredientKey, number> => {
    const out = new Map<IngredientKey, number>();
    const recipe = new Map(recipes);
    for (const o of list) for (const l of o.lines) for (const [k, qty] of recipe.get(l.productId) ?? []) out.set(k, (out.get(k) ?? 0) + (qty * l.qty * (l.portionId ? (factorOf.get(l.portionId) ?? 1) : 1)) / 1000);
    return out;
  };
  const opened = zonedTime(addDays(todayDate, -days), 540, zone);
  const boss = as(owner, opened);
  const cost = (k: IngredientKey) => INGREDIENTS[k].cost[euro ? 1 : 0] * 100;
  /** Kilo ve litre ile satılan mal binlik, adetle satılan onluk paketle gelir. */
  const pack = (k: IngredientKey) => (INGREDIENTS[k].unit === 'pcs' ? 12 : 1000);
  const weekly = need(plan.slice(-7).flat());
  for (const [k, id] of stock) {
    const i = INGREDIENTS[k];
    const piece = i.unit === 'pcs';
    // Bir iki malzemenin eşiği yüksektir: depo ekranı uyarının nasıl göründüğünü de gösterir.
    const min = Math.max(1, Math.ceil(((weekly.get(k) ?? 0) * (k === 'lemon' || k === 'milk' ? 0.9 : 0.12)) / pack(k))) * pack(k);
    saveIngredient(boss, id, { name: say(i.name), unit: i.unit, group: say(GROUPS[i.group]), costPerThousand: Math.round(cost(k) * (piece ? 1000 : 1)), minLevel: min * 1000, packName: '', packSize: null });
  }
  for (const [id, items] of recipes) saveRecipe(boss, 'product', id, { items: items.map(([k, qty]) => ({ id: newId(), ingredientId: stock.get(k) as string, qty: qty * 1000, wasteBp: INGREDIENTS[k].group === 'produce' ? 800 : 0 })) });
  const suppliers = SUPPLIERS.map((name) => {
    const id = newId();
    saveSupplier(boss, id, { name: say(name), phone: '', note: '' });
    return id;
  });
  const depot = db.select({ id: warehouses.id }).from(warehouses).get()?.id as string;
  const buy = (at: number, list: Map<IngredientKey, number>, week: number) => suppliers.forEach((supplierId, fresh) => {
    const lines = [...list].filter(([k]) => (INGREDIENTS[k].group === 'produce') === (fresh === 1)).map(([k, qty]) => {
      const amount = Math.ceil((qty * 1.16) / pack(k)) * pack(k);
      return { ingredientId: stock.get(k) as string, qty: amount * 1000, cost: Math.round(((amount * cost(k)) / (INGREDIENTS[k].unit === 'pcs' ? 1 : 1000)) * (0.97 + rnd.next() * 0.08)) };
    });
    if (lines.length) purchase(as(owner, at + fresh * 20 * MIN), { id: newId(), supplierId, warehouseId: depot, invoiceNo: `${fresh ? 'M' : 'G'}-${1040 + week * 7 + fresh * 3}`, lines });
  });

  // --- Müşteriler ve kurye.
  const people = CUSTOMERS.map((c, i) => {
    const id = newId();
    const [text, district] = euro ? c.de : c.tr;
    saveCustomer(boss, id, {
      name: c.name, company: c.company ? say(c.company) : '', taxNumber: '', taxOffice: '', email: '', note: '', phones: [phone(euro, i)], addresses: [{ id: newId(), label: '', text, district, directions: '', isDefault: true }],
      creditLimit: c.company ? (euro ? 50_000 : 1_500_000) : null, discountBp: 0, blocked: false, marketingConsent: false,
    });
    return { id, name: c.name, phone: phone(euro, i), address: text, district, account: !!c.company };
  });
  const courier = newId();
  saveCourier(boss, courier, { name: rider.name, phone: euro ? '030 23125 090' : '0532 000 00 90', userId: rider.id, active: true });

  // --- Satışlar.
  const register = db.select().from(registers).get()?.id as string;
  const methods = euro ? (['pay-card', 'pay-cash'] as const) : (['pay-card', 'pay-cash', 'pay-meal_card', 'pay-transfer'] as const);
  const cook1 = (id: string, at: number, wait: number, to: 'ready' | 'served' = 'served') => {
    for (const t of db.select({ id: kitchenTickets.id }).from(kitchenTickets).where(and(eq(kitchenTickets.orderId, id), eq(kitchenTickets.kind, 'order'))).all()) {
      moveTicket(as(cook, at + wait), t.id, 'ready');
      if (to === 'served') moveTicket(as(cook, at + wait + 2 * MIN), t.id, 'served');
    }
  };
  const start = (o: Planned): string => {
    const id = newId();
    const who = o.type === 'dine_in' ? rnd.pick(waiters) : cashier;
    const c = as(who, o.at);
    if (o.type === 'delivery') {
      const p = people[o.customer] as (typeof people)[number];
      createDelivery(c, id, zNewDelivery.parse({ type: 'delivery', customerId: p.id, customerName: p.name, phone: p.phone, address: p.address, district: p.district, expectedMethodId: rnd.chance(0.5) ? 'pay-cash' : 'pay-card', fee: euro ? 250 : 4000 }));
    } else openOrder(c, { id, type: o.type, guests: o.guests, note: '', ...(o.tableId ? { tableId: o.tableId } : {}) });
    addLines(c, getOrder(ctx, id), o.lines, { merge: true });
    const sent = as(who, o.at + 2 * MIN);
    sendLines(sent, getOrder(ctx, id), { hold: false });
    return id;
  };
  const tender = (o: Planned, amount: number) => {
    const onAccount = o.type === 'delivery' && people[o.customer]?.account && rnd.chance(0.6);
    const method = onAccount ? 'pay-account' : (methods[rnd.weighted(euro ? [58, 42] : [56, 26, 14, 4])] as string);
    const tip = !onAccount && o.type === 'dine_in' && rnd.chance(euro ? 0.5 : 0.25) ? Math.round((amount * 0.08) / 100) * 100 : 0;
    const note = euro ? 1000 : 10_000;
    return { method, tip, ...(method === 'pay-cash' ? { tendered: Math.ceil((amount + tip) / note) * note } : {}) };
  };
  const pay = (o: Planned, id: string, at: number): void => {
    const c = as(cashier, at);
    if (o.type === 'dine_in' && rnd.chance(0.05)) touch(as(owner, at), getOrder(ctx, id), { discount: { kind: 'percent', bp: 1000 }, discountReason: list('compReasons')[2] ?? '' });
    const { remaining } = planBill(ctx, getOrder(ctx, id));
    const billId = newId();
    const { method, tip, tendered } = tender(o, remaining);
    settle(c, id, {
      billId, expectedTotal: remaining, allowPartial: false, printReceipt: false,
      payments: [{ id: newId(), methodId: method, amount: remaining, tip, tipFor: 'staff', ...(tendered === undefined ? {} : { tendered }), ...(o.type === 'delivery' ? { courierId: courier } : {}) }],
    });
  };
  const serve = (o: Planned): { at: number; run: () => void }[] => {
    let id = '';
    const wait = rnd.int(7, 21) * MIN;
    const end = o.at + o.stay;
    return [
      { at: o.at, run: () => { id = start(o); } },
      { at: o.at + 2 * MIN + wait, run: () => {
        cook1(id, o.at + 2 * MIN, wait);
        if (o.type === 'delivery') assign(as(cashier, o.at + wait + 5 * MIN), { orderIds: [id], courierId: courier, leave: true, print: false });
        const lines = linesOf(ctx, id).filter((l) => l.productId);
        if (lines.length < 3) return;
        const later = o.at + wait + 6 * MIN;
        if (rnd.chance(0.05)) voidLine(as(owner, later), getOrder(ctx, id), rnd.pick(lines).id, rnd.pick(list('voidReasons')), 1000);
        else if (rnd.chance(0.03)) compLine(as(owner, later), getOrder(ctx, id), rnd.pick(lines).id, true, rnd.pick(list('compReasons')), 1000);
      } },
      { at: Math.max(end, o.at + wait + 9 * MIN), run: () => {
        const at = Math.max(end, o.at + wait + 9 * MIN);
        pay(o, id, at);
        if (o.type !== 'dine_in') move(as(cashier, at + MIN), id, 'delivered');
      } },
    ];
  };
  /**
   * Eski günlerin satışını toplu yazar: komutların ürettiği satırların aynısı, sipariş başına yüz yerine birkaç sorguyla.
   * Hesap yine `computeBill` ile, stok düşümü yine satış kancasıyla yapılır.
   */
  const resolved = new Map<string, ResolvedLine>();
  const venueType = app.settings.get('venue').venueType;
  const methodOf = new Map(db.select().from(paymentMethods).all().map((m) => [m.id as string, m]));
  const feeName = translator(input.language, 'print')('delivery.fee');
  const tableName = new Map(room.map((t) => [t.id, t.name]));
  const archive = (day: Planned[], date: string, sessionId: string) => {
    const rows = { orders: [] as Row<typeof orders>[], lines: [] as Row<typeof orderLines>[], tickets: [] as Row<typeof kitchenTickets>[], events: [] as Row<typeof lineEvents>[], deliveries: [] as Row<typeof deliveries>[], bills: [] as Row<typeof bills>[], billLines: [] as Row<typeof billLines>[], payments: [] as Row<typeof payments>[], ledger: [] as Row<typeof customerLedger>[], audit: [] as Row<typeof auditLog>[] };
    const log = (who: Actor, at: number, action: string, entity: string, entityId: string, details: Record<string, unknown>) => rows.audit.push({ at, businessDate: date, userId: who.id, userName: who.name, action, entity, entityId, details });
    const paid: { at: number; bill: Row<typeof bills> }[] = [];
    let ticketNo = 0;
    let eaten: LineRow[] = [];
    day.forEach((o, i) => {
      const id = newId();
      const who = o.type === 'dine_in' ? rnd.pick(waiters) : cashier;
      const sentAt = o.at + 2 * MIN;
      const wait = rnd.int(7, 21) * MIN;
      const closedAt = Math.max(o.at + o.stay, o.at + wait + 9 * MIN);
      const base = { orderId: id, status: 'sent', sentAt, createdBy: who.id } as const;
      const lines = o.lines.map((l, k): Row<typeof orderLines> & LineRow => {
        const key = [l.productId, l.portionId, o.type, ...l.modifiers.map((m) => m.id)].join('|');
        const r = resolved.get(key) ?? resolveLine(ctx, l, o.type);
        resolved.set(key, r);
        return {
          ...base, id: l.id, productId: r.product.id, portionId: r.portion.id, categoryId: r.product.categoryId, stationId: r.stationId, name: r.product.name, portionName: (byId.get(l.productId)?.sizes.length ?? 1) > 1 ? r.portion.name : null, portionFactor: r.portion.factor,
          unitPrice: r.unitPrice, listPrice: null, qty: l.qty, voidedQty: 0, billedQty: 0, comped: false, discount: 0, modifiers: r.modifiers, note: l.note, course: r.product.defaultCourse ?? 1, kitchen: 'served', createdAt: o.at + k, originOrderId: null, splitFromId: null,
          taxShares: taxShares(profile, r.product.taxSplit ?? [{ taxClass: r.product.taxClass, shareBp: 10_000 }], date, venueType),
        };
      });
      const regular = o.type === 'delivery' ? people[o.customer] : undefined;
      if (lines.length > 2 && rnd.chance(0.08)) {
        const l = rnd.pick(lines);
        const kind = rnd.chance(0.6) ? 'void' : 'comp';
        const reason = rnd.pick(list(kind === 'void' ? 'voidReasons' : 'compReasons'));
        const amount = Math.round((unitWithModifiers(l) * l.qty) / 1000);
        if (kind === 'void') l.voidedQty = l.qty;
        else l.comped = true;
        rows.events.push({ id: newId(), orderId: id, lineId: l.id, kind, qty: l.qty, amount, reason, userId: owner.id, at: sentAt + 3 * MIN, businessDate: date });
        log(owner, sentAt + 3 * MIN, `line.${kind}`, 'order', id, { line: l.name, qty: l.qty, amount, reason });
      }
      // Depodan birkaç siparişte bir düşülür; her siparişte ayrı yazmak kurulumu uzatırdı.
      eaten.push(...lines.filter((l) => !l.voidedQty));
      if (i % 5 === 4 || i === day.length - 1) {
        stockHooks.consume(as(who, sentAt), eaten);
        eaten = [];
      }
      for (const [key, group] of Map.groupBy(lines, (l) => `${l.stationId}|${l.course}`)) {
        rows.tickets.push({
          id: newId(), number: ++ticketNo, businessDate: date, orderId: id, stationId: key.split('|')[0] as string, kind: 'order', course: Number(key.split('|')[1]), status: 'served', title: o.tableId ? (tableName.get(o.tableId) ?? '') : `#${i + 1}`, items: group.map((l) => ticketItem(l, l.qty)),
          createdBy: who.id, createdAt: sentAt, firedAt: sentAt, readyAt: sentAt + wait, servedAt: sentAt + wait + 2 * MIN,
        });
      }
      const fee = regular ? (euro ? 250 : 4000) : 0;
      if (regular) {
        const feeLineId = newId();
        lines.push({
          ...(lines[0] as LineRow), ...base, id: feeLineId, productId: null, portionId: null, categoryId: null, stationId: null, name: feeName, portionName: null, portionFactor: 1000, unitPrice: fee, qty: 1000, voidedQty: 0, comped: false, modifiers: [], note: '', course: 1, kitchen: null, createdAt: o.at + lines.length,
          taxShares: blendShares(lines.filter((l) => openQty(l) > 0).map((l) => ({ gross: Math.round((unitWithModifiers(l) * openQty(l)) / 1000), shares: l.taxShares })), taxShares(profile, [{ taxClass: 'food', shareBp: 10_000 }], date, venueType)),
        });
        rows.deliveries.push({ orderId: id, status: 'delivered', customerName: regular.name, phone: regular.phone, address: regular.address, district: regular.district, courierId: courier, fee, feeLineId, assignedAt: sentAt + wait, leftAt: sentAt + wait, deliveredAt: closedAt + MIN, createdAt: o.at });
      }
      const discount = o.type === 'dine_in' && rnd.chance(0.05) ? { kind: 'percent' as const, bp: 1000 } : null;
      const discountReason = discount ? (list('compReasons')[2] ?? '') : null;
      if (discount) log(owner, closedAt - MIN, 'order.discount', 'order', id, { number: i + 1, discount, reason: discountReason });
      const due = lines.filter((l) => openQty(l) > 0);
      const totals = computeBill(due.map((l) => billInput(l)), discount);
      const { method, tip, tendered } = tender(o, totals.total);
      const bill: Row<typeof bills> = {
        id: newId(), orderId: id, number: 0, businessDate: date, status: 'paid', subtotal: totals.subtotal, discount: totals.lineDiscounts + totals.billDiscount, comps: totals.comps, total: totals.total, paid: totals.total, tips: tip, taxes: totals.taxes, guestCount: o.guests,
        customerId: regular?.id ?? null, userId: cashier.id, waiterId: who.id, registerId: register, sessionId, createdAt: closedAt, closedAt,
      };
      paid.push({ at: closedAt, bill });
      due.forEach((l, k) => {
        const t = totals.lines[k] as (typeof totals.lines)[number];
        l.billedQty = l.qty;
        rows.billLines.push({ id: newId(), billId: bill.id as string, orderLineId: l.id, productId: l.productId, categoryId: l.categoryId, name: l.name, portionName: l.portionName, qty: l.qty, unitPrice: unitWithModifiers(l), list: t.list, discount: t.lineDiscount + t.billDiscount, comp: t.comp, total: t.total, taxShares: l.taxShares });
      });
      const m = methodOf.get(method) as typeof paymentMethods.$inferSelect;
      rows.payments.push({
        id: newId(), billId: bill.id as string, methodId: m.id, kind: m.kind, methodName: m.name, amount: totals.total, tendered: tendered ?? null, change: tendered === undefined ? 0 : tendered - totals.total - tip, tip, userId: cashier.id,
        sessionId: regular && m.kind === 'cash' ? null : sessionId, businessDate: date, at: closedAt, courierId: regular ? courier : null,
      });
      rows.orders.push({
        id, number: i + 1, businessDate: date, type: o.type, status: 'closed', tableId: o.tableId, tableName: o.tableId ? (tableName.get(o.tableId) ?? null) : null, customerId: regular?.id ?? null, waiterId: who.id, guests: o.guests, discount, discountReason, openedAt: o.at, closedAt,
      });
      rows.lines.push(...lines);
      log(who, o.at, 'order.open', 'order', id, { number: i + 1, table: o.tableId ? tableName.get(o.tableId) : null, type: o.type });
      if (regular) db.update(customers).set({ lastOrderAt: closedAt }).where(eq(customers.id, regular.id)).run();
    });
    // Hesap numarası kapanış sırasıyla verilir.
    paid.sort((a, b) => a.at - b.at);
    const last = db.insert(counters).values({ key: 'bill', value: paid.length }).onConflictDoUpdate({ target: counters.key, set: { value: sql`${counters.value} + ${paid.length}` } }).returning({ value: counters.value }).get().value;
    paid.forEach(({ at, bill }, i) => {
      bill.number = last - paid.length + 1 + i;
      const p = rows.payments.find((x) => x.billId === bill.id) as Row<typeof payments>;
      if (p.kind === 'account') rows.ledger.push({ id: newId(), customerId: bill.customerId as string, kind: 'charge', amount: bill.total, billId: bill.id as string, methodId: p.methodId, sessionId, note: `#${bill.number}`, userId: cashier.id, at, businessDate: date });
      log(cashier, at, 'bill.paid', 'bill', bill.id as string, { number: bill.number, total: bill.total, table: rows.orders.find((x) => x.id === bill.orderId)?.tableName ?? null });
      rows.bills.push(bill);
    });
    rows.audit.sort((a, b) => a.at - b.at);
    const write = <T extends SQLiteTable>(table: T, values: Row<T>[]) => { for (let i = 0; i < values.length; i += 60) db.insert(table).values(values.slice(i, i + 60) as never).run(); };
    write(orders, rows.orders);
    write(orderLines, rows.lines);
    write(lineEvents, rows.events);
    write(kitchenTickets, rows.tickets);
    write(deliveries, rows.deliveries);
    write(bills, rows.bills);
    write(billLines, rows.billLines);
    write(payments, rows.payments);
    write(customerLedger, rows.ledger);
    write(auditLog, rows.audit);
  };
  const run = (steps: { at: number; run: () => void }[]) => steps.sort((a, b) => a.at - b.at).forEach((x) => x.run());

  plan.forEach((day, i) => {
    const date = addDays(todayDate, i - days);
    const morning = zonedTime(date, 7 * 60 + 40, zone);
    if (i % 7 === 0) buy(morning, need(plan.slice(i, i + 7).flat()), i / 7);
    const session = newId();
    openCash(as(cashier, morning + 10 * MIN), { id: session, registerId: register, openingFloat: euro ? 15_000 : 200_000 });
    if (i < days - 1) archive(day, date, session);
    else run(day.flatMap(serve));
    const last = Math.max(zonedTime(date, 23 * 60, zone), ...day.map((o) => o.at + o.stay + 45 * MIN));
    if (i % 3 === 1) moveCash(as(cashier, morning + 3 * HOUR), session, { id: newId(), kind: 'expense', amount: (euro ? rnd.int(8, 30) : rnd.int(150, 700)) * 100, category: '', note: say(rnd.pick(EXPENSES)) });
    if (i % 7 === 5) {
      const k = rnd.pick([...stock.keys()].filter((x) => INGREDIENTS[x].group === 'produce'));
      if (k) waste(as(owner, last), { id: newId(), warehouseId: depot, reason: say(['Bozuldu', 'Spoiled', 'Verdorben']), lines: [{ ingredientId: stock.get(k) as string, qty: rnd.int(2, 9) * 100_000 }] });
    }
    // Cari hesabı olan işletme haftada bir havaleyle öder.
    if (i % 7 === 3) {
      for (const p of people.filter((x) => x.account)) {
        const balance = balanceOf(ctx, p.id);
        if (balance > 0) collect(as(cashier, morning + 5 * HOUR), p.id, { id: newId(), methodId: 'pay-transfer', amount: balance, note: '' });
      }
    }
    if (i % 9 === 4) {
      const back = db.select({ id: bills.id }).from(bills).where(and(eq(bills.businessDate, date), eq(bills.kind, 'sale'), gt(bills.total, 0), isNull(bills.customerId))).orderBy(asc(bills.number)).get();
      if (back) refund(as(owner, last - 5 * MIN), back.id, { id: newId(), methodId: 'pay-cash', reason: list('voidReasons')[3] ?? '-' });
    }
    handIn(as(cashier, last), courier);
    const evening = as(cashier, last + 10 * MIN);
    const { expected } = summarize(evening, { sessionId: session }).cash;
    closeCash(evening, session, { counted: expected + (rnd.chance(0.25) ? rnd.int(-6, 4) * (euro ? 50 : 500) : 0), countDetail: {}, note: '' });
    closeDay(as(owner, last + 15 * MIN), { id: newId(), print: false, carryOpen: false });
  });

  // --- Bugün: günün kapanmış hesapları, sonra şu an süren servis.
  const dawn = zonedTime(todayDate, app.settings.get('venue').dayStartMinutes, zone);
  const now = ctx.now;
  const from = Math.max(dawn + 5 * MIN, now - 7 * HOUR);
  const session = newId();
  openCash(as(cashier, from), { id: session, registerId: register, openingFloat: euro ? 15_000 : 200_000 });
  buy(from + MIN, new Map([...weekly].map(([k, qty]) => [k, qty * 0.55])), Math.ceil(days / 7));
  const span = now - 20 * MIN - from;
  const done = arrange(Array.from({ length: Math.max(0, Math.round((span / HOUR) * 2.8)) }, () => ({ hour: 14, at: from + 5 * MIN + Math.floor(rnd.next() * span) })), room.filter((_, i) => !LIVE.includes(i)));
  run(done.filter((o) => o.at + Math.max(o.stay, 32 * MIN) < now - 4 * MIN).flatMap(serve));

  const printer = newId();
  db.insert(printers).values({ id: printer, name: say(['Fiş yazıcısı', 'Receipt printer', 'Bondrucker']), kind: 'virtual', address: '', widthDots: 576, drawer: true }).run();
  db.update(stations).set({ printerId: printer }).run();
  db.update(registers).set({ receiptPrinterId: printer }).run();

  const ago = (m: number) => Math.max(from + 2 * MIN, now - m * MIN);
  const live = (index: number, guests: number, minutes: number, hour = 19): string => {
    const id = start({ at: ago(minutes + 2), stay: 0, type: 'dine_in', guests, lines: order(guests, hour), customer: 0, tableId: room[index]?.id ?? null });
    return id;
  };
  const eaten = live(0, 2, 58);
  cook1(eaten, ago(56), 12 * MIN);
  touch(as(waiters[0] as Actor, ago(3)), getOrder(ctx, eaten), { billRequestedAt: ago(3) });
  const served = live(2, 4, 41);
  cook1(served, ago(39), 16 * MIN);
  const ready = live(5, 3, 17);
  cook1(ready, ago(17), 15 * MIN, 'ready');
  const cooking = live(7, 5, 9);
  for (const t of db.select({ id: kitchenTickets.id }).from(kitchenTickets).where(eq(kitchenTickets.orderId, cooking)).all()) moveTicket(as(cook, ago(5)), t.id, 'preparing');
  live(10, 2, 2);
  const outside = live(13, 4, 34);
  cook1(outside, ago(32), 14 * MIN);
  live(16, 2, 6);
  db.insert(serviceCalls).values({ id: newId(), tableId: room[2]?.id as string, kind: 'waiter', createdAt: ago(1) }).run();

  for (const [i, status] of (['new', 'ready', 'on_way'] as const).entries()) {
    const p = { at: ago(8 + i * 14), stay: 0, type: 'delivery' as const, guests: 0, lines: order(2, 19), customer: i, tableId: null };
    const id = start(p);
    if (status === 'new') continue;
    cook1(id, p.at, 6 * MIN);
    if (status === 'ready') move(as(cashier, ago(9)), id, 'ready');
    else assign(as(cashier, ago(12)), { orderIds: [id], courierId: courier, leave: true, print: false });
  }
  const quarter = Math.ceil(now / (15 * MIN)) * 15 * MIN;
  const desk = as(cashier, now);
  RESERVATIONS.forEach((r, i) => {
    const book = (id: string, startAt: number, name: string, tel: string) => saveReservation(desk, id, { name, phone: tel, guests: r.guests, startAt, tableIds: null, note: say(r.note), source: 'phone', force: true });
    book(newId(), quarter + r.after * MIN, r.name, phone(euro, 20 + i));
    if (i < 3) book(newId(), zonedTime(addDays(todayDate, 1), (menu === 'cafe' ? 11 : 19) * 60 + i * 30, zone), (CUSTOMERS[i + 5] as (typeof CUSTOMERS)[number]).name, phone(euro, i + 5));
  });
  ctx.audit('system.demo', 'system', null, { menu, days });
  for (const topic of ['settings', 'catalog', 'floor', 'users', 'orders', 'kitchen', 'cash', 'billing', 'stock', 'customers', 'delivery', 'reservations'] as const) ctx.emit(topic);
  return { ownerId };
}

/** Uydurma numaralar: Türkiye'de atanmamış, Almanya'da film ve yayınlar için ayrılmış aralık. */
const phone = (euro: boolean, i: number): string => (euro ? `030 23125 ${String(100 + i)}` : `0532 000 ${String(10 + i)} ${String(10 + i)}`);

function handIn(ctx: Ctx, courierId: string): void {
  const items = unsettled(ctx, courierId);
  if (!items.length) return;
  const expected = cashWith(items);
  settleCourier(ctx, courierId, { id: newId(), expected, received: expected, note: '' });
}

/** Düz sıralı plan yerine gerçek bir salona benzeyen yerleşim: [x, y, en, boy, şekil, kişi]. */
type Spot = readonly [x: number, y: number, w: number, h: number, shape: (typeof tables.$inferSelect)['shape'], seats: number];
const HALL: readonly Spot[] = [
  [60, 70, 110, 110, 'round', 2], [230, 70, 110, 110, 'round', 2], [400, 60, 130, 130, 'square', 4], [600, 60, 130, 130, 'square', 4], [800, 60, 220, 130, 'rect', 6],
  [60, 280, 130, 130, 'square', 4], [260, 280, 130, 130, 'square', 4], [470, 270, 230, 140, 'rect', 8], [800, 280, 130, 130, 'round', 4], [60, 510, 130, 130, 'square', 4], [260, 510, 110, 110, 'round', 2], [450, 510, 110, 110, 'round', 2],
];
const GARDEN: readonly Spot[] = [
  [80, 80, 130, 130, 'round', 4], [300, 80, 130, 130, 'round', 4], [520, 80, 130, 130, 'round', 4], [760, 80, 240, 130, 'rect', 6], [80, 330, 130, 130, 'square', 4], [300, 330, 130, 130, 'square', 4], [520, 330, 110, 110, 'round', 2], [760, 330, 110, 110, 'round', 2],
];
function furnish(ctx: Ctx, say: (l: L) => string): void {
  const { db } = ctx;
  const [hall, garden] = db.select().from(areas).orderBy(asc(areas.sort)).all();
  if (!hall || !garden) return;
  for (const [area, spots] of [[hall, HALL], [garden, GARDEN]] as const) {
    db.select().from(tables).where(eq(tables.areaId, area.id)).all().sort((a, b) => Number(a.name) - Number(b.name)).forEach((t, i) => {
      const [x, y, w, h, shape, seats] = spots[i] as Spot;
      db.update(tables).set({ x, y, w, h, shape, seats }).where(eq(tables.id, t.id)).run();
    });
  }
  db.insert(decor).values([
    { id: newId(), areaId: hall.id, kind: 'counter', label: say(['Bar', 'Bar', 'Bar']), x: 660, y: 540, w: 360, h: 80 }, { id: newId(), areaId: hall.id, kind: 'door', label: say(['Giriş', 'Entrance', 'Eingang']), x: 1080, y: 560, w: 100, h: 30 },
    { id: newId(), areaId: hall.id, kind: 'plant', label: null, x: 1100, y: 80, w: 70, h: 70 }, { id: newId(), areaId: hall.id, kind: 'plant', label: null, x: 1000, y: 300, w: 70, h: 70 },
    { id: newId(), areaId: garden.id, kind: 'plant', label: null, x: 1080, y: 90, w: 80, h: 80 }, { id: newId(), areaId: garden.id, kind: 'plant', label: null, x: 1080, y: 330, w: 80, h: 80 }, { id: newId(), areaId: garden.id, kind: 'plant', label: null, x: 80, y: 560, w: 80, h: 80 }, { id: newId(), areaId: garden.id, kind: 'plant', label: null, x: 520, y: 560, w: 80, h: 80 },
  ]).run();
}

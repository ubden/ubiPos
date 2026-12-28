import {
  type CatalogView, type LayoutPage, zCategory, zImport, zLayout, zModifierGroup, zNoteTemplates, zProduct, zSoldOut, zStation,
} from '@qr/contracts';
import { addDays, newId } from '@qr/core';
import { and, asc, desc, eq, gte, inArray, isNull, notInArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { App, Ctx } from '../../kernel/app.ts';
import { conflict, must } from '../../kernel/errors.ts';
import type { Router } from '../../kernel/http.ts';
import { today } from '../../kernel/app.ts';
import { billLines, bills } from '../billing/schema.ts';
import { categories, layouts, modifierGroups, modifiers, noteTemplates, portions, productModifierGroups, products, stations } from './schema.ts';

export function catalogView(app: App): CatalogView {
  const { db } = app;
  const ports = db.select().from(portions).where(isNull(portions.archivedAt)).orderBy(asc(portions.sort)).all();
  const links = db.select().from(productModifierGroups).orderBy(asc(productModifierGroups.sort)).all();
  const mods = db.select().from(modifiers).where(isNull(modifiers.archivedAt)).orderBy(asc(modifiers.sort)).all();
  const byProduct = Map.groupBy(ports, (p) => p.productId);
  const linkBy = Map.groupBy(links, (l) => l.productId);
  const modBy = Map.groupBy(mods, (m) => m.groupId);
  const lay = db.select().from(layouts).all();
  const top = db.select({ id: billLines.productId, n: sql<number>`sum(${billLines.qty})` }).from(billLines).innerJoin(bills, eq(bills.id, billLines.billId))
    .where(and(gte(bills.businessDate, addDays(today(app), -30)), eq(bills.kind, 'sale'))).groupBy(billLines.productId).orderBy(desc(sql`2`)).limit(24).all();
  return {
    categories: db.select().from(categories).where(isNull(categories.archivedAt)).orderBy(asc(categories.sort), asc(categories.name)).all().map(({ archivedAt: _, ...c }) => c),
    products: db.select().from(products).where(isNull(products.archivedAt)).orderBy(asc(products.sort), asc(products.name)).all().map(({ archivedAt: _, ...p }) => ({
      ...p, portions: (byProduct.get(p.id) ?? []).map(({ archivedAt: _a, productId: _p, sort: _s, ...x }) => x), modifierGroupIds: (linkBy.get(p.id) ?? []).map((l) => l.groupId),
    })),
    modifierGroups: db.select().from(modifierGroups).where(isNull(modifierGroups.archivedAt)).orderBy(asc(modifierGroups.sort)).all().map(({ archivedAt: _, ...g }) => ({
      ...g, modifiers: (modBy.get(g.id) ?? []).map(({ archivedAt: _a, groupId: _g, sort: _s, ...m }) => m),
    })),
    stations: db.select().from(stations).where(isNull(stations.archivedAt)).orderBy(asc(stations.sort)).all().map(({ archivedAt: _, ...s }) => s),
    notes: db.select().from(noteTemplates).orderBy(asc(noteTemplates.sort)).all().map(({ sort: _, ...n }) => n),
    layouts: { pos: lay.find((l) => l.surface === 'pos')?.pages ?? [], waiter: lay.find((l) => l.surface === 'waiter')?.pages ?? [] },
    topProductIds: top.flatMap((x) => (x.id ? [x.id] : [])), promos: app.rules.promos(),
  };
}

export function saveProduct(ctx: Ctx, id: string, body: z.output<typeof zProduct>): void {
  const { db } = ctx;
  must(db.select({ id: categories.id }).from(categories).where(eq(categories.id, body.categoryId)).get(), 'category');
  const { portions: ps, modifierGroupIds, ...row } = body;
  const old = db.select().from(products).where(eq(products.id, id)).get();
  if (old) db.update(products).set({ ...row, archivedAt: null }).where(eq(products.id, id)).run();
  else db.insert(products).values({ id, ...row }).run();
  const ids = ps.map((p) => p.id);
  const before = db.select().from(portions).where(eq(portions.productId, id)).all();
  // Silinen porsiyon arşivlenir: eski adisyonlar ve reçeteler onu göstermeye devam eder.
  db.update(portions).set({ archivedAt: ctx.now }).where(and(eq(portions.productId, id), notInArray(portions.id, ids))).run();
  const hasDefault = ps.some((p) => p.isDefault);
  ps.forEach((p, sort) => {
    const set = { ...p, isDefault: hasDefault ? p.isDefault : sort === 0, sort, productId: id, archivedAt: null };
    db.insert(portions).values(set).onConflictDoUpdate({ target: portions.id, set }).run();
  });
  db.delete(productModifierGroups).where(eq(productModifierGroups.productId, id)).run();
  if (modifierGroupIds.length) db.insert(productModifierGroups).values(modifierGroupIds.map((groupId, sort) => ({ productId: id, groupId, sort }))).run();
  const changed = ps.flatMap((p) => {
    const o = before.find((b) => b.id === p.id);
    return o && o.price !== p.price ? [{ portion: p.name, from: o.price, to: p.price }] : [];
  });
  ctx.audit(old ? 'product.update' : 'product.create', 'product', id, { name: body.name, ...(changed.length ? { prices: changed } : {}) });
  ctx.emit('catalog', id);
}

export function catalogRoutes(r: Router): void {
  const manage = { perm: 'catalog.manage' } as const;
  r.get('/catalog', {}, () => catalogView(r.app));

  r.put('/categories/:id', manage, zCategory, (ctx, { body, params }) => {
    const id = params.id as string;
    ctx.db.insert(categories).values({ id, ...body }).onConflictDoUpdate({ target: categories.id, set: { ...body, archivedAt: null } }).run();
    ctx.audit('category.save', 'category', id, { name: body.name });
    ctx.emit('catalog');
    return { id };
  });
  r.delete('/categories/:id', manage, (ctx, { params }) => {
    const id = params.id as string;
    const n = ctx.db.select({ n: sql<number>`count(*)` }).from(products).where(and(eq(products.categoryId, id), isNull(products.archivedAt))).get()?.n ?? 0;
    if (n) throw conflict('CATEGORY_NOT_EMPTY', { count: n });
    must(ctx.db.update(categories).set({ archivedAt: ctx.now }).where(eq(categories.id, id)).returning({ id: categories.id }).get(), 'category');
    ctx.audit('category.delete', 'category', id);
    ctx.emit('catalog');
  });
  const zOrderList = z.object({ ids: z.array(z.string()).max(2000) });
  r.put('/categories-order', manage, zOrderList, (ctx, { body }) => {
    body.ids.forEach((id, sort) => ctx.db.update(categories).set({ sort }).where(eq(categories.id, id)).run());
    ctx.emit('catalog');
  });
  r.put('/products-order', manage, zOrderList, (ctx, { body }) => {
    body.ids.forEach((id, sort) => ctx.db.update(products).set({ sort }).where(eq(products.id, id)).run());
    ctx.emit('catalog');
  });

  r.put('/products/:id', manage, zProduct, (ctx, { body, params }) => {
    saveProduct(ctx, params.id as string, body);
    return { id: params.id };
  });
  r.delete('/products/:id', manage, (ctx, { params }) => {
    const id = params.id as string;
    const p = must(ctx.db.update(products).set({ archivedAt: ctx.now }).where(eq(products.id, id)).returning().get(), 'product');
    ctx.audit('product.delete', 'product', id, { name: p.name });
    ctx.emit('catalog');
  });
  r.post('/products/:id/restore', manage, z.unknown(), (ctx, { params }) => {
    must(ctx.db.update(products).set({ archivedAt: null }).where(eq(products.id, params.id as string)).returning({ id: products.id }).get(), 'product');
    ctx.emit('catalog');
  });
  r.post('/products/:id/sold-out', { perm: 'kitchen.sold_out' }, zSoldOut, (ctx, { body, params }) => {
    const p = must(ctx.db.update(products).set({ soldOut: body.soldOut }).where(eq(products.id, params.id as string)).returning().get(), 'product');
    ctx.audit(body.soldOut ? 'product.sold_out' : 'product.available', 'product', p.id, { name: p.name });
    ctx.emit('catalog', p.id);
  });
  /** Toplu fiyat değişikliği: yüzdeyle ve isteğe bağlı yuvarlama basamağıyla. */
  r.post('/products/bulk-price', manage, z.object({ categoryIds: z.array(z.string()).min(1), bp: z.number().int().min(-9000).max(50_000), roundTo: z.number().int().min(1).max(10_000).default(1) }), (ctx, { body }) => {
    const ids = ctx.db.select({ id: products.id }).from(products).where(and(inArray(products.categoryId, body.categoryIds), isNull(products.archivedAt))).all().map((p) => p.id);
    if (!ids.length) return { changed: 0 };
    const rows = ctx.db.select().from(portions).where(and(inArray(portions.productId, ids), isNull(portions.archivedAt))).all();
    const calc = (v: number) => Math.max(0, Math.round(Math.round((v * (10_000 + body.bp)) / 10_000) / body.roundTo) * body.roundTo);
    for (const p of rows) {
      ctx.db.update(portions).set({ price: calc(p.price), takeawayPrice: p.takeawayPrice === null ? null : calc(p.takeawayPrice), deliveryPrice: p.deliveryPrice === null ? null : calc(p.deliveryPrice) }).where(eq(portions.id, p.id)).run();
    }
    ctx.audit('product.bulk_price', 'product', null, { ...body, changed: rows.length });
    ctx.emit('catalog');
    return { changed: rows.length };
  });

  r.put('/modifier-groups/:id', manage, zModifierGroup, (ctx, { body, params }) => {
    const id = params.id as string;
    const { modifiers: ms, ...row } = body;
    ctx.db.insert(modifierGroups).values({ id, ...row }).onConflictDoUpdate({ target: modifierGroups.id, set: { ...row, archivedAt: null } }).run();
    ctx.db.update(modifiers).set({ archivedAt: ctx.now }).where(and(eq(modifiers.groupId, id), notInArray(modifiers.id, ms.map((m) => m.id)))).run();
    ms.forEach((m, sort) => {
      const set = { ...m, sort, groupId: id, archivedAt: null };
      ctx.db.insert(modifiers).values(set).onConflictDoUpdate({ target: modifiers.id, set }).run();
    });
    ctx.audit('modifier_group.save', 'modifier_group', id, { name: body.name });
    ctx.emit('catalog');
    return { id };
  });
  r.delete('/modifier-groups/:id', manage, (ctx, { params }) => {
    const id = params.id as string;
    must(ctx.db.update(modifierGroups).set({ archivedAt: ctx.now }).where(eq(modifierGroups.id, id)).returning({ id: modifierGroups.id }).get(), 'modifier_group');
    ctx.db.delete(productModifierGroups).where(eq(productModifierGroups.groupId, id)).run();
    ctx.audit('modifier_group.delete', 'modifier_group', id);
    ctx.emit('catalog');
  });

  r.put('/stations/:id', manage, zStation, (ctx, { body, params }) => {
    const id = params.id as string;
    ctx.db.insert(stations).values({ id, ...body }).onConflictDoUpdate({ target: stations.id, set: { ...body, archivedAt: null } }).run();
    ctx.audit('station.save', 'station', id, { name: body.name });
    ctx.emit('catalog');
    return { id };
  });
  r.delete('/stations/:id', manage, (ctx, { params }) => {
    const id = params.id as string;
    const left = ctx.db.select({ id: stations.id }).from(stations).where(isNull(stations.archivedAt)).all().filter((s) => s.id !== id);
    if (!left.length) throw conflict('LAST_STATION');
    ctx.db.update(categories).set({ stationId: left[0]?.id ?? null }).where(eq(categories.stationId, id)).run();
    ctx.db.update(products).set({ stationId: null }).where(eq(products.stationId, id)).run();
    must(ctx.db.update(stations).set({ archivedAt: ctx.now }).where(eq(stations.id, id)).returning({ id: stations.id }).get(), 'station');
    ctx.audit('station.delete', 'station', id);
    ctx.emit('catalog');
  });

  r.put('/note-templates', manage, zNoteTemplates, (ctx, { body }) => {
    ctx.db.delete(noteTemplates).run();
    body.items.forEach((n, sort) => ctx.db.insert(noteTemplates).values({ ...n, sort }).run());
    ctx.emit('catalog');
  });
  r.put('/layouts/:surface', manage, zLayout, (ctx, { body, params }) => {
    const surface = params.surface === 'waiter' ? 'waiter' : 'pos';
    const row = { pages: body.pages as LayoutPage[], updatedAt: ctx.now };
    ctx.db.insert(layouts).values({ surface, ...row }).onConflictDoUpdate({ target: layouts.surface, set: row }).run();
    ctx.audit('layout.save', 'layout', surface);
    ctx.emit('catalog');
  });

  /** Excel/CSV'den aktarım: aynı kategorideki aynı ad güncellenir, yoksa eklenir. */
  r.post('/catalog/import', { ...manage, bodyLimit: 8_000_000 }, zImport, (ctx, { body }) => {
    const { db } = ctx;
    const palette = ['#1746a2', '#0f8b8d', '#c8553d', '#7a5c99', '#3f7d20', '#b7791f', '#a23b72', '#2f6690'];
    const cats = new Map(db.select().from(categories).where(isNull(categories.archivedAt)).all().map((c) => [c.name.toLocaleLowerCase(), c.id]));
    const station = db.select().from(stations).where(isNull(stations.archivedAt)).orderBy(asc(stations.sort)).get();
    const byName = new Map(db.select().from(products).where(isNull(products.archivedAt)).all().map((p) => [`${p.categoryId}|${p.name.toLocaleLowerCase()}`, p.id]));
    let created = 0;
    let updated = 0;
    for (const row of body.rows) {
      let cat = cats.get(row.category.toLocaleLowerCase());
      if (!cat) {
        cat = newId();
        db.insert(categories).values({ id: cat, name: row.category, color: palette[cats.size % palette.length] as string, stationId: station?.id ?? null, translations: {}, sort: cats.size }).run();
        cats.set(row.category.toLocaleLowerCase(), cat);
      }
      const key = `${cat}|${row.name.toLocaleLowerCase()}`;
      let id = byName.get(key);
      const portionName = row.portion || '1';
      if (id) {
        const p = db.select().from(portions).where(and(eq(portions.productId, id), isNull(portions.archivedAt))).all();
        const hit = p.find((x) => x.name.toLocaleLowerCase() === portionName.toLocaleLowerCase()) ?? (row.portion ? undefined : p.find((x) => x.isDefault));
        if (hit) db.update(portions).set({ price: row.price }).where(eq(portions.id, hit.id)).run();
        else db.insert(portions).values({ id: newId(), productId: id, name: portionName, price: row.price, sort: p.length }).run();
        updated++;
      } else {
        id = newId();
        db.insert(products).values({ id, categoryId: cat, name: row.name, description: row.description, translations: {}, taxClass: row.taxClass, allergens: [], tags: [], sort: byName.size }).run();
        db.insert(portions).values({ id: newId(), productId: id, name: portionName, price: row.price, isDefault: true }).run();
        byName.set(key, id);
        created++;
      }
    }
    ctx.audit('catalog.import', 'catalog', null, { created, updated });
    ctx.emit('catalog');
    return { created, updated };
  });
}

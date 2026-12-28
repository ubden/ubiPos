import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_ROLES, type Translations, zOrderSettings, presetTemplate, type zSetup } from '@ubipos/contracts';
import { COUNTRIES, newId } from '@ubipos/core';
import type { z } from 'zod';
import type { Ctx } from '../../kernel/app.ts';
import { seedText } from '../../kernel/i18n.ts';
import { conflict } from '../../kernel/errors.ts';
import { printers } from '../../integrations/printing/schema.ts';
import { roles, users } from '../auth/schema.ts';
import { paymentMethods } from '../billing/schema.ts';
import { registers } from '../cash/schema.ts';
import { categories, modifierGroups, modifiers, noteTemplates, portions, productModifierGroups, products, stations } from '../catalog/schema.ts';
import { areas, tables } from '../floor/schema.ts';
import { gridLayout } from '../floor/service.ts';
import { warehouses } from '../stock/schema.ts';
import { token } from '../../kernel/crypto.ts';
import { storeRaw } from './files.ts';
import { imageKey, MENUS, SAMPLE_GROUPS } from './sample-menus.ts';

const AREA_COLORS = ['#1746a2', '#3f7d20', '#c98a1b', '#a23b72', '#0f8b8d', '#7a5c99'];
const LANGS = ['tr', 'en', 'de'] as const;

/** Görseli olmayan örnek ürün görselsiz eklenir; kurulum bunun için durmaz. */
function sampleImage(ctx: Ctx, key: string): string | null {
  const file = join(ctx.app.config.resourceDir, 'assets/samples', `${key}.webp`);
  return existsSync(file) ? storeRaw(ctx, `${key}.webp`, 'image/webp', readFileSync(file)) : null;
}

function insertMenu(ctx: Ctx, input: z.output<typeof zSetup>, stationIds: Record<'kitchen' | 'bar', string>, portionName: string): void {
  const { db } = ctx;
  const base = Math.max(0, LANGS.indexOf(input.language as 'tr'));
  const cur = input.country === 'TR' ? 0 : 1;
  const name = (l: [string, string, string]) => l[base] as string;
  const tr = (l: [string, string, string], d?: [string, string, string]): Translations =>
    Object.fromEntries(LANGS.flatMap((code, i) => (i === base ? [] : [[code, { name: l[i], ...(d ? { description: d[i] } : {}) }]])));
  const price = (p: [number, number]) => Math.round((p[cur] as number) * 100);
  const groupIds: Record<string, string> = {};
  const menu = MENUS[input.sampleMenu];
  const used = new Set(menu.flatMap((c) => c.items.flatMap((i) => i.mods ?? [])));
  Object.entries(SAMPLE_GROUPS).forEach(([key, g], sort) => {
    if (!used.has(key as 'milk')) return;
    const id = newId();
    groupIds[key] = id;
    db.insert(modifierGroups).values({ id, name: name(g.name), translations: tr(g.name), min: g.min, max: g.max, sort }).run();
    g.items.forEach((m, i) => db.insert(modifiers).values({ id: newId(), groupId: id, name: name(m.name), translations: tr(m.name), price: price(m.price), isDefault: m.def ?? false, sort: i }).run());
  });
  menu.forEach((c, sort) => {
    const categoryId = newId();
    db.insert(categories).values({ id: categoryId, name: name(c.name), color: c.color, icon: c.icon, stationId: stationIds[c.station], translations: tr(c.name), sort }).run();
    c.items.forEach((p, i) => {
      const productId = newId();
      db.insert(products).values({
        id: productId, categoryId, name: name(p.name), description: p.desc ? name(p.desc) : '', translations: tr(p.name, p.desc), taxClass: p.tax ?? c.tax, allergens: p.allergens ?? [], tags: [], imageId: sampleImage(ctx, imageKey(p)),
        featured: p.featured ?? false, defaultCourse: p.course ?? null, sort: i,
      }).run();
      const ps = p.portions ?? [{ name: [portionName, portionName, portionName] as [string, string, string], price: p.price }];
      ps.forEach((x, k) => db.insert(portions).values({ id: newId(), productId, name: name(x.name), price: price(x.price), factor: x.factor ?? 1000, isDefault: p.portions ? x.price[cur] === p.price[cur] : true, sort: k }).run());
      (p.mods ?? []).forEach((m, k) => db.insert(productModifierGroups).values({ productId, groupId: groupIds[m] as string, sort: k }).run());
    });
  });
}

/** İlk kurulum tek işlemde olur: yarıda kalırsa hiçbir iz bırakmaz. */
export function runSetup(ctx: Ctx, input: z.output<typeof zSetup>, pinHash: string): { ownerId: string } {
  const { app, db } = ctx;
  if (app.settings.get('setupDone')) throw conflict('SETUP_DONE');
  const s = seedText(input.language);
  const list = (key: string): string[] => ((s.dict[key] as unknown as string[]) ?? []).slice();
  const profile = COUNTRIES[input.country];

  app.settings.set('country', input.country);
  app.settings.set('venue', {
    name: input.venueName, legalName: '', address: '', phone: '', taxOffice: '', taxNumber: '', website: '', logoId: null, venueType: input.venueType, language: input.language, dayStartMinutes: 300,
  });
  app.settings.set('orders', zOrderSettings.parse({ voidReasons: list('voidReasons'), compReasons: list('compReasons') }));
  app.settings.set('templates', { receipt: presetTemplate('receipt', 'simple', s.t('footer')), pre_bill: presetTemplate('pre_bill', 'simple', s.t('footer')), kitchen: presetTemplate('kitchen') });

  Object.entries(DEFAULT_ROLES).forEach(([key, permissions], sort) => db.insert(roles).values({ id: `role-${key}`, key, name: s.t(`roles.${key}`), permissions: [...permissions], sort }).run());
  const ownerId = newId();
  db.insert(users).values({ id: ownerId, name: input.ownerName, color: '#1746a2', roleId: 'role-owner', pinHash, pinLength: input.ownerPin.length, language: null, isOwner: true, grants: [], denies: [], createdAt: ctx.now }).run();

  let printerId: string | null = null;
  if (input.printer) {
    printerId = newId();
    db.insert(printers).values({ id: printerId, ...input.printer, drawer: true }).run();
  }
  db.insert(registers).values({ id: newId(), name: s.t('register'), receiptPrinterId: printerId }).run();
  const stationIds = { kitchen: newId(), bar: newId() };
  db.insert(stations).values([
    { id: stationIds.kitchen, name: s.t('stations.kitchen'), color: '#b23a2e', printerId, sort: 0 },
    { id: stationIds.bar, name: s.t('stations.bar'), color: '#0f8b8d', printerId, warnAfterMin: 5, lateAfterMin: 10, sort: 1 },
  ]).run();
  const kinds = ['cash', 'card', ...(input.country === 'TR' ? (['meal_card'] as const) : []), 'transfer', 'account'] as const;
  kinds.forEach((kind, sort) => db.insert(paymentMethods).values({ id: `pay-${kind}`, key: kind, name: s.t(`payments.${kind}`), kind, opensDrawer: kind === 'cash', sort }).run());
  db.insert(warehouses).values({ id: newId(), name: s.t('warehouse'), isDefault: true }).run();
  list('notes').forEach((text, sort) => db.insert(noteTemplates).values({ id: newId(), text, sort }).run());

  let n = 0;
  input.areas.forEach((a, sort) => {
    const id = newId();
    const g = gridLayout(a.tables);
    db.insert(areas).values({ id, name: a.name, color: AREA_COLORS[sort % AREA_COLORS.length] as string, height: g.height, sort }).run();
    for (let i = 0; i < a.tables; i++) db.insert(tables).values({ id: newId(), areaId: id, name: String(++n), seats: 4, shape: 'square', ...g.at(i), qrToken: token(9) }).run();
  });
  insertMenu(ctx, input, stationIds, s.t('portion'));

  app.settings.set('setupDone', true);
  ctx.audit('system.setup', 'system', null, { country: profile.code, sampleMenu: input.sampleMenu });
  for (const topic of ['settings', 'catalog', 'floor', 'users'] as const) ctx.emit(topic);
  return { ownerId };
}

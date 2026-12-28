import { VENUE_TYPES } from '@ubipos/core';
import { z } from 'zod';
import { zId, zName, zPin, zText } from './common.ts';
import { DEFAULT_STAY, zStaySettings } from './reservations.ts';

export const SAMPLE_MENUS = ['none', 'cafe', 'restaurant', 'fast_food'] as const;
export const zSetup = z.object({
  language: z.string().min(2).max(8),
  country: z.enum(['TR', 'DE']),
  venueName: zName,
  venueType: z.enum(VENUE_TYPES),
  ownerName: zName,
  ownerPin: zPin,
  areas: z.array(z.object({ name: zName, tables: z.number().int().min(0).max(120) })).max(12),
  sampleMenu: z.enum(SAMPLE_MENUS),
  printer: z.object({ name: zName, kind: z.enum(['network', 'windows', 'virtual']), address: z.string().max(200), widthDots: z.union([z.literal(384), z.literal(576)]) }).nullable(),
});
export type SetupInput = z.input<typeof zSetup>;

/** Demo verisiyle kurulum: işletme, menü, kişiler ve satışlar hazır gelir. */
export const zDemoSetup = zSetup.pick({ language: true, country: true, ownerName: true, ownerPin: true }).extend({ menu: z.enum(['restaurant', 'cafe', 'fast_food']) });
export type DemoSetupInput = z.input<typeof zDemoSetup>;

/** İşletme ayarları; her anahtar ayrı saklanır. */
export const zVenueSettings = z.object({
  name: zName, legalName: zText.max(200).default(''), address: zText.max(400).default(''), phone: zText.max(40).default(''),
  taxOffice: zText.max(80).default(''), taxNumber: zText.max(40).default(''), website: zText.max(200).default(''), logoId: zId.nullable().default(null),
  venueType: z.enum(VENUE_TYPES), language: z.string().min(2).max(8), dayStartMinutes: z.number().int().min(0).max(720),
});
export const zReceiptSettings = z.object({
  printPreBill: z.boolean().default(true), wifiName: z.string().max(60).default(''), wifiPassword: z.string().max(60).default(''),
});
export const zOrderSettings = z.object({
  askGuests: z.boolean().default(false), courses: z.boolean().default(true), lockTableToWaiter: z.boolean().default(false),
  voidReasons: z.array(zText.min(1).max(80)).max(20), compReasons: z.array(zText.min(1).max(80)).max(20), autoLockMinutes: z.number().int().min(0).max(240).default(0),
  /** Sipariş düğmelerinde ürün görseli. */
  tilePhotos: z.boolean().default(true),
  /** Rezervasyonda masanın ne kadar tutulacağı. */
  stay: zStaySettings.default(DEFAULT_STAY),
});
export const zPrivacySettings = z.object({ callRetentionDays: z.number().int().min(1).max(3650).default(90), noticeText: z.string().max(8000).default('') });
export type VenueSettings = z.infer<typeof zVenueSettings>;
export type ReceiptSettings = z.infer<typeof zReceiptSettings>;
export type OrderSettings = z.infer<typeof zOrderSettings>;
export type PrivacySettings = z.infer<typeof zPrivacySettings>;

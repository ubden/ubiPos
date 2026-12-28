import { z } from 'zod';
import type { TableView } from './orders.ts';

export const zId = z.string().min(1).max(64);
export const zName = z.string().trim().min(1).max(120);
export const zText = z.string().trim().max(1000);
export const zMoney = z.number().int().min(-1_000_000_000_00).max(1_000_000_000_00);
export const zPrice = z.number().int().min(0).max(100_000_000);
export const zQty = z.number().int().min(1).max(999_000);
export const zColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);
export const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const zPin = z.string().regex(/^\d{4,8}$/);

/** Menü içeriğinin çevirileri: { de: { name, description } } */
export const zTranslations = z.record(z.string().min(2).max(8), z.object({
  name: z.string().max(200).optional(),
  description: z.string().max(2000).optional(),
}));
export type Translations = z.infer<typeof zTranslations>;

export const ALLERGENS = [
  'gluten', 'crustaceans', 'eggs', 'fish', 'peanuts', 'soy', 'milk', 'nuts', 'celery', 'mustard', 'sesame', 'sulphites', 'lupin', 'molluscs',
] as const;
export type Allergen = (typeof ALLERGENS)[number];

export interface ApiErrorBody {
  error: string;
  /** Çeviri metnine yerleşen değerler. */
  params?: Record<string, string | number>;
  /** Yönetici onayıyla geçilebilen yetki. */
  permission?: string;
}

/** Ekranların hangi veriyi tazeleyeceğini söyleyen konular. */
export const TOPICS = [
  'floor', 'orders', 'kitchen', 'catalog', 'settings', 'users', 'devices', 'printing', 'billing', 'cash', 'customers',
  'calls', 'delivery', 'reservations', 'stock', 'guest', 'fiscal', 'rules',
] as const;
export type Topic = (typeof TOPICS)[number];

export interface ServerEvent {
  topic: Topic;
  id?: string;
  /** Yalnızca anında gösterilmesi gereken olaylar veri taşır (arayan numara, garson çağrısı). */
  type?: string;
  data?: unknown;
  /** Yalnız bu rollerdeki kişilere gider; boş liste giriş yapmış herkes demektir. */
  to?: string[];
}
export type ServerMessage =
  | { type: 'hello'; seq: number; serverId: string; version: string }
  | { type: 'events'; seq: number; events: ServerEvent[] }
  /** Değişen masalar; null ise plan baştan istenir. */
  | { type: 'floor'; tables: TableView[] | null }
  | { type: 'pong' };

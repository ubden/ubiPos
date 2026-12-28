import type { ReservationStatus } from '@ubipos/core';
import { z } from 'zod';
import { zDate, zId, zName, zText } from './common.ts';

const zStay = z.number().int().min(15).max(720);
const zGuests = z.number().int().min(1).max(200);
const zAt = z.number().int().min(0);
/** Masada kalma süresi (dakika), kişi sayısına göre. */
export const zStaySettings = z.object({ two: zStay.default(90), four: zStay.default(120), more: zStay.default(150) });
export type StaySettings = z.infer<typeof zStaySettings>;
export const DEFAULT_STAY: StaySettings = { two: 90, four: 120, more: 150 };
export const stayMinutes = (s: StaySettings | undefined, guests: number): number => {
  const v = s ?? DEFAULT_STAY;
  return guests <= 2 ? v.two : guests <= 4 ? v.four : v.more;
};

export const zReservation = z.object({
  name: zName,
  phone: z.string().trim().max(30).default(''),
  guests: zGuests,
  startAt: zAt,
  /** Boşsa kişi sayısına göre ayardan gelir. */
  minutes: zStay.optional(),
  /** null: en uygun masayı sunucu seçer; boş liste: masasız. */
  tableIds: z.array(zId).max(20).nullable().default(null),
  note: zText.max(500).default(''),
  source: z.enum(['staff', 'phone']).default('staff'),
  /** Çakışmaya rağmen kaydet; ayrıca yetki ister. */
  force: z.boolean().default(false),
});
export type ReservationInput = z.input<typeof zReservation>;
/** Çizelgede sürükleme: yalnız saat, süre ve masa. */
export const zMoveReservation = z.object({ startAt: zAt, minutes: zStay, tableIds: z.array(zId).max(20), force: z.boolean().default(false) });
export const zReservationStatus = z.object({ status: z.enum(['confirmed', 'cancelled', 'no_show']), reason: zText.max(200).default(''), force: z.boolean().default(false) });
/** `orderId` açılacak adisyonun kimliği; masa verilmezse ayrılan masa kullanılır. */
export const zSeat = z.object({ orderId: zId, tableIds: z.array(zId).min(1).max(20).optional(), force: z.boolean().default(false) });
export const zReservationDay = z.object({ date: zDate });
export const zTableQuery = z.object({ startAt: z.coerce.number().int().min(0), guests: z.coerce.number().pipe(zGuests), minutes: z.coerce.number().pipe(zStay).optional(), except: zId.optional() });

export const zWaiting = z.object({ name: zName, phone: z.string().trim().max(30).default(''), guests: zGuests, note: zText.max(300).default(''), /** Boşsa o anki doluluktan hesaplanır. */ quotedMinutes: z.number().int().min(0).max(600).nullable().default(null) });
export type WaitingInput = z.input<typeof zWaiting>;
export const zWaitingStatus = z.object({ status: z.enum(['waiting', 'called', 'left']) });

export interface ReservationView {
  id: string; name: string; phone: string; customerId: string | null; guests: number; startAt: number; endAt: number; status: ReservationStatus; note: string; source: 'staff' | 'phone' | 'guest';
  tableIds: string[];
  /** Masanın gerçekten tutulduğu aralık: oturan misafir geç geldiyse kayar, kalkmadıysa uzar. */
  busyFrom: number; busyTo: number;
  /** Oturan misafirin açık adisyonu. */
  orderId: string | null; seatedAt: number | null; cancelReason: string; createdAt: number; createdBy: string | null;
  /** Aynı telefonun veya müşterinin önceki kayıtları. */
  noShows: number; visits: number; blocked: boolean;
}
export interface ReservationDay { date: string; from: number; to: number; reservations: ReservationView[] }
export interface SavedReservation { id: string; tableIds: string[]; /** Masada şu an açık adisyon var. */ occupied: string | null }
export interface Seated { orderId: string }
export interface TableOption { id: string; conflict: { id: string; name: string; from: number; to: number } | null; /** Açık adisyonun tahmini bitişi. */ occupiedUntil: number | null }
export interface TableOptions { suggested: string[]; tables: TableOption[]; /** Uygun masa yoksa en yakın boş saatler. */ others: number[] }
/** Telefon numarasından tanınan misafir. */
export interface KnownGuest { customerId: string | null; name: string; note: string; blocked: boolean; noShows: number; visits: number }
export interface WaitingView { id: string; name: string; phone: string; guests: number; note: string; quotedMinutes: number | null; status: 'waiting' | 'called'; createdAt: number; updatedAt: number }

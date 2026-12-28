import type { TaxPart } from '@qr/core';
import { z } from 'zod';
import { zId, zPrice, zText } from './common.ts';

export interface DaySummary {
  orders: number; bills: number; guests: number; gross: number; discounts: number; comps: number; voids: number; refunds: number; net: number; tips: number;
  taxes: TaxPart[];
  payments: { methodId: string; name: string; kind: string; count: number; amount: number; tips: number }[];
  types: { type: string; count: number; amount: number }[];
  staff: { userId: string | null; name: string; count: number; amount: number }[];
  cash: { opening: number; sales: number; tips: number; accountPayments: number; in: number; out: number; expenses: number; bank: number; expected: number; counted: number; difference: number };
  expenses: { category: string; amount: number }[];
  accountCharges: number; accountCollections: number; firstBill: number | null; lastBill: number | null;
}
export const zOpenSession = z.object({ id: zId, registerId: zId, openingFloat: zPrice });
export const zCashMovement = z.object({ id: zId, kind: z.enum(['expense', 'in', 'out', 'bank']), amount: zPrice.min(1), category: zText.max(60).default(''), note: zText.max(200).default('') });
export const zCloseSession = z.object({ counted: zPrice, countDetail: z.record(z.string(), z.number().int().min(0).max(100_000)).default({}), note: zText.max(300).default('') });
export const zDayClose = z.object({ id: zId, print: z.boolean().default(true) });

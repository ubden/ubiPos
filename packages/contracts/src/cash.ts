import type { TaxPart } from '@ubipos/core';
import { z } from 'zod';
import { zId, zPrice, zText } from './common.ts';

export interface DaySummary {
  orders: number; bills: number; guests: number; gross: number; discounts: number; comps: number; voids: number; refunds: number; net: number; tips: number;
  taxes: TaxPart[];
  payments: { methodId: string; name: string; kind: string; count: number; amount: number; tips: number }[];
  types: { type: string; count: number; amount: number }[];
  staff: { userId: string | null; name: string; count: number; amount: number }[];
  cash: { opening: number; sales: number; tips: number; accountPayments: number; in: number; out: number; expenses: number; bank: number;
    /** Kuryelerin getirdiği eksi yanlarında kalan nakit. Eski gün sonlarında yoktur. */
    courier?: number; expected: number; counted: number; difference: number };
  expenses: { category: string; amount: number }[];
  accountCharges: number; accountCollections: number; firstBill: number | null; lastBill: number | null;
}
export const zOpenSession = z.object({ id: zId, registerId: zId, openingFloat: zPrice });
export const zCashMovement = z.object({ id: zId, kind: z.enum(['expense', 'in', 'out', 'bank']), amount: zPrice.min(1), category: zText.max(60).default(''), note: zText.max(200).default('') });
export const zCloseSession = z.object({ counted: zPrice, countDetail: z.record(z.string(), z.number().int().min(0).max(100_000)).default({}), note: zText.max(300).default('') });
export const zDayClose = z.object({
  id: zId, print: z.boolean().default(true),
  /** Açık adisyonlar ertesi güne devreder; bilerek seçilmesi gerekir. */
  carryOpen: z.boolean().default(false),
});
export interface SessionView {
  id: string; registerId: string; registerName: string; openedAt: number; openedBy: string | null; openingFloat: number; closedAt: number | null; closedBy: string | null; counted: number | null; expected: number;
  movements: { id: string; kind: 'expense' | 'in' | 'out' | 'bank' | 'courier'; amount: number; category: string; note: string; at: number; userName: string | null }[];
  summary: DaySummary;
}
export interface DayView {
  businessDate: string; fromAt: number; training: boolean; summary: DaySummary;
  sessions: { id: string; registerName: string; openedAt: number; closedAt: number | null; expected: number | null; counted: number | null }[];
  /** Kapanışı durduran veya uyaran konular. */
  issues: { openSessions: number; openOrders: { id: string; title: string; total: number }[]; fiscalPending: number; printProblems: number; /** Kuryelerin henüz teslim etmediği nakit. */ courierCash: number };
  last: { zNumber: number; businessDate: string; toAt: number } | null;
}
export interface ClosureView { id: string; zNumber: number; businessDate: string; fromAt: number; toAt: number; summary: DaySummary; closedBy: string | null; training: boolean }

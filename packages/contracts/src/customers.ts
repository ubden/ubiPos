import { z } from 'zod';
import { zId, zName, zPrice, zText } from './common.ts';

export const zAddress = z.object({ id: zId, label: zText.max(40).default(''), text: zText.min(1).max(400), district: zText.max(80).default(''), directions: zText.max(300).default(''), isDefault: z.boolean().default(false) });
export const zCustomer = z.object({
  name: zName, company: zText.max(200).default(''), taxNumber: zText.max(40).default(''), taxOffice: zText.max(80).default(''), email: zText.max(200).default(''), note: zText.max(500).default(''),
  phones: z.array(z.string().trim().min(3).max(30)).max(6).default([]), addresses: z.array(zAddress).max(12).default([]),
  creditLimit: zPrice.nullable().default(null), discountBp: z.number().int().min(0).max(10_000).default(0), blocked: z.boolean().default(false), marketingConsent: z.boolean().default(false),
});
export type CustomerInput = z.input<typeof zCustomer>;
export const zCollect = z.object({ id: zId, methodId: zId, amount: zPrice.min(1), note: zText.max(200).default('') });

export interface CustomerSummary { id: string; name: string; company: string; phone: string | null; balance: number; creditLimit: number | null; discountBp: number; blocked: boolean; lastOrderAt: number | null }
export interface CustomerView extends Omit<CustomerSummary, 'phone'> {
  taxNumber: string; taxOffice: string; email: string; note: string; marketingConsentAt: number | null; createdAt: number;
  phones: string[]; addresses: z.output<typeof zAddress>[];
  ledger: { id: string; kind: 'charge' | 'payment' | 'adjust'; amount: number; note: string; at: number; billId: string | null }[];
  orders: { id: string; number: number; type: string; openedAt: number; total: number; items: string }[];
  stats: { orders: number; total: number };
}

import { CALL_STATUSES } from '@ubipos/contracts';
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { bool, id, money, ref, time } from '../../db/columns.ts';

export const customers = sqliteTable('customers', {
  id: id(),
  name: text().notNull(),
  company: text().notNull().default(''),
  taxNumber: text().notNull().default(''),
  taxOffice: text().notNull().default(''),
  email: text().notNull().default(''),
  note: text().notNull().default(''),
  /** Cari hesap limiti; boşsa veresiye kapalıdır. */
  creditLimit: money(),
  discountBp: integer().notNull().default(0),
  marketingConsentAt: time(),
  blocked: bool().notNull().default(false),
  createdAt: time().notNull(),
  lastOrderAt: time(),
  /** Silme talebinde kişisel alanlar boşaltılır, mali kayıtlar kalır. */
  erasedAt: time(),
}, (t) => [index('customers_name').on(t.name)]);

export const customerPhones = sqliteTable('customer_phones', {
  id: id(),
  customerId: ref().notNull().references(() => customers.id),
  raw: text().notNull(),
  /** +905321234567 veya 4440333 gibi ulusal kısa numara. */
  normalized: text().notNull(),
  last10: text().notNull(),
}, (t) => [index('phones_normalized').on(t.normalized), index('phones_last10').on(t.last10), index('phones_customer').on(t.customerId)]);

export const customerAddresses = sqliteTable('customer_addresses', {
  id: id(),
  customerId: ref().notNull().references(() => customers.id),
  label: text().notNull(),
  text: text().notNull(),
  district: text().notNull().default(''),
  directions: text().notNull().default(''),
  isDefault: bool().notNull().default(false),
}, (t) => [index('addresses_customer').on(t.customerId)]);

/** Cari hareket: borç artı, tahsilat eksi. Bakiye hareketlerin toplamıdır. */
export const customerLedger = sqliteTable('customer_ledger', {
  id: id(),
  customerId: ref().notNull().references(() => customers.id),
  kind: text({ enum: ['charge', 'payment', 'adjust'] }).notNull(),
  amount: money().notNull(),
  billId: ref(),
  methodId: ref(),
  sessionId: ref(),
  note: text().notNull().default(''),
  userId: ref(),
  at: time().notNull(),
  businessDate: text().notNull(),
}, (t) => [index('ledger_customer').on(t.customerId, t.at), index('ledger_session').on(t.sessionId)]);

export const calls = sqliteTable('calls', {
  id: id(),
  source: text().notNull(),
  externalId: text(),
  line: text().notNull().default(''),
  /** Gizli numarada boştur. */
  number: text(),
  normalized: text(),
  name: text(),
  customerId: ref(),
  status: text({ enum: CALL_STATUSES }).notNull().default('ringing'),
  at: time().notNull(),
  handledAt: time(),
  handledBy: ref(),
  orderId: ref(),
}, (t) => [index('calls_at').on(t.at), index('calls_external').on(t.source, t.externalId), index('calls_number').on(t.normalized, t.at)]);

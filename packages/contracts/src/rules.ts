import { z } from 'zod';
import { zId, zText } from './common.ts';

/** Kural: "şu olunca şunu yap". Tek olay, tek iş; bilerek dallanma ve koşul zinciri yok. */
export const RULE_ACTIONS = ['notify', 'email', 'print', 'report', 'sold_out', 'reset_sold_out', 'discount'] as const;
export type RuleAction = (typeof RULE_ACTIONS)[number];
const TELL = ['notify', 'email', 'print'] as const;
interface TriggerSpec { group: string; actions: readonly RuleAction[]; amount?: number; minutes?: number; clock?: true; range?: true }
/** Olaylar, sorulan değerleri (varsayılanıyla) ve yapılabilecek işler. */
export const TRIGGERS = {
  ticket_late: { group: 'service', actions: TELL, minutes: 20 },
  bill_waiting: { group: 'service', actions: TELL, minutes: 10 },
  table_idle: { group: 'service', actions: TELL, minutes: 45 },
  happy_hour: { group: 'time', actions: ['discount'], range: true },
  time: { group: 'time', actions: ['notify', 'print', 'email', 'report', 'reset_sold_out'], clock: true },
  line_voided: { group: 'money', actions: TELL, amount: 0 },
  order_cancelled: { group: 'money', actions: TELL },
  comp_given: { group: 'money', actions: TELL, amount: 0 },
  discount_given: { group: 'money', actions: TELL, amount: 0 },
  bill_refunded: { group: 'money', actions: TELL, amount: 0 },
  drawer_opened: { group: 'money', actions: TELL },
  cash_out: { group: 'money', actions: TELL, amount: 0 },
  cash_difference: { group: 'money', actions: TELL, amount: 0 },
  day_closed: { group: 'money', actions: ['report', ...TELL] },
  stock_low: { group: 'stock', actions: TELL },
  stock_out: { group: 'stock', actions: ['sold_out', ...TELL] },
  product_sold_out: { group: 'stock', actions: TELL },
  reservation_created: { group: 'reservations', actions: TELL },
  reservation_soon: { group: 'reservations', actions: TELL, minutes: 30 },
  printer_problem: { group: 'system', actions: ['notify', 'email'] },
  backup_failed: { group: 'system', actions: ['notify', 'email'] },
} satisfies Record<string, TriggerSpec>;
export type RuleTrigger = keyof typeof TRIGGERS;
export const RULE_TRIGGERS = Object.keys(TRIGGERS) as RuleTrigger[];
export const triggerSpec = (t: RuleTrigger): TriggerSpec => TRIGGERS[t];

const zClock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const zRule = z.object({
  trigger: z.enum(RULE_TRIGGERS as [RuleTrigger, ...RuleTrigger[]]), action: z.enum(RULE_ACTIONS), active: z.boolean().default(true),
  when: z.object({
    amount: z.number().int().min(0).max(100_000_000).optional(), minutes: z.number().int().min(1).max(600).optional(), at: zClock.optional(), from: zClock.optional(), to: zClock.optional(),
    /** 0 pazar … 6 cumartesi; boşsa her gün. */
    days: z.array(z.number().int().min(0).max(6)).max(7).default([]), categoryIds: z.array(zId).max(100).default([]),
  }).default({ days: [], categoryIds: [] }),
  how: z.object({
    roleIds: z.array(zId).max(20).default([]), emails: z.array(z.email()).max(10).default([]), printerId: zId.nullable().default(null), text: zText.max(300).default(''), bp: z.number().int().min(100).max(9000).optional(),
  }).default({ roleIds: [], emails: [], printerId: null, text: '' }),
}).superRefine((r, ctx) => {
  const spec = triggerSpec(r.trigger);
  const bad = (path: string) => ctx.addIssue({ code: 'custom', path: [path], message: 'missing' });
  if (!spec.actions.includes(r.action)) bad('action');
  if (spec.minutes && !r.when.minutes) bad('minutes');
  if (spec.clock && !r.when.at) bad('at');
  if (spec.range && (!r.when.from || !r.when.to || r.when.from === r.when.to)) bad('to');
  if (r.action === 'discount' && !r.how.bp) bad('bp');
  if (r.trigger === 'time' && TELL.includes(r.action as 'notify') && !r.how.text) bad('text');
});
export type Rule = z.infer<typeof zRule>;
export type RuleInput = z.input<typeof zRule>;
export interface RuleRunView { id: string; ruleId: string; at: number; message: string; error: string | null }
export interface RuleView extends Rule { id: string; last: RuleRunView | null }
export interface RulesView { rules: RuleView[]; runs: RuleRunView[]; mailReady: boolean; roles: { id: string; name: string }[]; printers: { id: string; name: string }[] }
/** Kaydetmeden denenebilen işler: yalnız haber verirler, veriyi değiştirmezler. */
export const TRYABLE: readonly RuleAction[] = ['notify', 'email', 'print', 'report'];

/** Hazır örnekler; kullanıcı dokununca aynen eklenir, sonra değiştirebilir. */
export const RULE_EXAMPLES: { key: string; rule: RuleInput }[] = [
  { key: 'report', rule: { trigger: 'day_closed', action: 'report' } },
  { key: 'late', rule: { trigger: 'ticket_late', when: { minutes: 20 }, action: 'notify', how: { roleIds: ['role-kitchen', 'role-manager', 'role-owner'] } } },
  { key: 'bill', rule: { trigger: 'bill_waiting', when: { minutes: 10 }, action: 'notify', how: { roleIds: ['role-waiter', 'role-cashier'] } } },
  { key: 'happy', rule: { trigger: 'happy_hour', when: { from: '17:00', to: '19:00' }, action: 'discount', how: { bp: 2000 } } },
  { key: 'morning', rule: { trigger: 'time', when: { at: '08:00' }, action: 'reset_sold_out' } },
  { key: 'stock', rule: { trigger: 'stock_out', action: 'sold_out' } },
  { key: 'void', rule: { trigger: 'line_voided', action: 'notify', how: { roleIds: ['role-manager', 'role-owner'] } } },
  { key: 'cash', rule: { trigger: 'cash_difference', action: 'email' } },
  { key: 'reservation', rule: { trigger: 'reservation_soon', when: { minutes: 30 }, action: 'notify', how: { roleIds: ['role-waiter', 'role-manager'] } } },
  { key: 'backup', rule: { trigger: 'backup_failed', action: 'notify', how: { roleIds: ['role-owner', 'role-manager'] } } },
];

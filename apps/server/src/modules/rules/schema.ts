import type { Rule } from '@ubipos/contracts';
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { bool, id, json, ref, time } from '../../db/columns.ts';

export const rules = sqliteTable('rules', {
  id: id(),
  trigger: text().$type<Rule['trigger']>().notNull(),
  action: text().$type<Rule['action']>().notNull(),
  active: bool().notNull().default(true),
  when: json<Rule['when']>().notNull(),
  how: json<Rule['how']>().notNull(),
  sort: integer().notNull().default(0),
  createdAt: time().notNull(),
  updatedAt: time().notNull(),
});
/** Kuralın çalıştığı anlar. Aynı fiş veya hesap için ikinci kez uyarmamak da buradan denetlenir. */
export const ruleRuns = sqliteTable('rule_runs', {
  id: id(),
  ruleId: ref().notNull(),
  ref: text().notNull(),
  at: time().notNull(),
  message: text().notNull(),
  error: text(),
}, (t) => [uniqueIndex('rule_runs_once').on(t.ruleId, t.ref), index('rule_runs_at').on(t.at)]);

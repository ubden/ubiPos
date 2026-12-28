import { integer, text } from 'drizzle-orm/sqlite-core';

export const id = () => text().primaryKey();
export const ref = () => text();
/** Kuruş / cent. */
export const money = () => integer();
/** Binde bir miktar. */
export const milli = () => integer();
export const bool = () => integer({ mode: 'boolean' });
/** Epoch milisaniye. */
export const time = () => integer();
export const json = <T>() => text({ mode: 'json' }).$type<T>();

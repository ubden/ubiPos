import type { FastifyInstance } from 'fastify';
import type { App } from './kernel/app.ts';

/** Misafir menüsü ayrı kapıdan sunulur; personel uçları burada hiç yoktur. Kapı 0 ise açılmaz. */
export async function createGuestServer(_app: App): Promise<FastifyInstance | null> {
  return null;
}

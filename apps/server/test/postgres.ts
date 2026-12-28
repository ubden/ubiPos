/**
 * Bütün sunucu testlerini PostgreSQL üzerinde çalıştırır: `UBIPOS_TEST_POSTGRES=postgres://… pnpm test`.
 * Her veri klasörü kendi şemasını kullanır; testler SQLite'taki gibi birbirinden ayrı kalır.
 */
import { createHash } from 'node:crypto';
import { vi } from 'vitest';
import type { Config } from '../src/config.ts';

const server = process.env.UBIPOS_TEST_POSTGRES;
if (server) {
  vi.doMock('../src/config.ts', async (original) => {
    const real = await original<typeof import('../src/config.ts')>();
    return {
      ...real,
      loadConfig: (o: Partial<Config> = {}) => {
        const c = real.loadConfig(o);
        const url = new URL(server);
        url.searchParams.set('options', `-c search_path=t_${createHash('sha1').update(c.dataDir).digest('hex').slice(0, 16)}`);
        return { ...c, databaseUrl: url.href };
      },
    };
  });
}

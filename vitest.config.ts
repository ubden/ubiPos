import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.ts', 'apps/*/test/**/*.test.ts'], testTimeout: 20_000, hookTimeout: 30_000,
    setupFiles: ['apps/server/test/postgres.ts'], globalSetup: ['apps/server/test/postgres-clean.ts'],
  },
});

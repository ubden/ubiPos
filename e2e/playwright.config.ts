import { defineConfig } from '@playwright/test';

/** Kurulu Chrome veya Edge kullanılır (UBIPOS_BROWSER=msedge). Her deneme kendi sunucusunu açar; sırayla çalışırlar. */
export default defineConfig({
  testDir: '.', testMatch: '*.spec.ts', workers: 1, fullyParallel: false, timeout: 240_000, expect: { timeout: 15_000 },
  reporter: [['list']], outputDir: '.state/sonuc', use: { actionTimeout: 15_000 },
});

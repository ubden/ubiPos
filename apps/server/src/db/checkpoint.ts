import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import type { Sqlite } from './client.ts';
import { postgres } from './pg/open.ts';

/** Ana süreç yalnız ara dosya çok büyürse (yaklaşık 64 MB) taşıma yapar. */
const FALLBACK_PAGES = 16_000;

/** Ara dosyayı boşaltan iş parçacığını yönetir. Parçacık açılamazsa SQLite'ın kendi düzeni geri gelir. */
export class Checkpointer {
  #worker: Worker | null = null;

  start(sqlite: Sqlite): void {
    if (this.#worker || sqlite.memory || postgres(sqlite)) return;
    const bundled = join(import.meta.dirname, 'checkpoint-worker.js');
    const w = new Worker(existsSync(bundled) ? bundled : join(import.meta.dirname, 'checkpoint-worker.ts'), { workerData: sqlite.name });
    w.unref();
    w.on('error', (e) => process.stderr.write(`veritabanı iş parçacığı: ${e.stack ?? e}\n`));
    w.on('exit', () => {
      this.#worker = null;
      if (sqlite.open) sqlite.pragma('wal_autocheckpoint = 1000');
    });
    sqlite.pragma(`wal_autocheckpoint = ${FALLBACK_PAGES}`);
    this.#worker = w;
  }
  async stop(): Promise<void> {
    const w = this.#worker;
    if (!w) return;
    const ended = new Promise<void>((r) => w.once('exit', () => r()));
    w.postMessage('stop');
    const late = setTimeout(() => void w.terminate(), 5000);
    await ended;
    clearTimeout(late);
  }
}

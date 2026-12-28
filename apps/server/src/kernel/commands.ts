import type { Sqlite } from '../db/client.ts';
import type { Ctx } from './app.ts';

interface Job {
  ctx: Ctx;
  fn: () => unknown;
  done: (value: unknown) => void;
  fail: (error: unknown) => void;
}

/**
 * Aynı anda gelen komutlar tek veritabanı işleminde toplanır, diske bir kez beklenir. Kalabalık saatte yavaş diskin yükünü komut sayısından bağımsız kılar.
 * Her komut kendi kayıt noktasındadır: biri hata verirse yalnız o geri alınır. Yanıt ve olaylar, işlem diske yazıldıktan sonra gider.
 */
export class Commands {
  readonly #sqlite: Sqlite;
  #jobs: Job[] = [];
  constructor(sqlite: Sqlite) {
    this.#sqlite = sqlite;
  }

  run<T>(ctx: Ctx, fn: () => T): Promise<T> {
    return new Promise<T>((done, fail) => {
      if (!this.#jobs.length) setImmediate(() => this.#drain());
      this.#jobs.push({ ctx, fn, done: done as Job['done'], fail });
    });
  }

  #drain(): void {
    const jobs = this.#jobs;
    this.#jobs = [];
    const marks = jobs.map((j) => j.ctx.mark());
    const results: { value?: unknown; error?: unknown; ok: boolean }[] = [];
    try {
      this.#sqlite.transaction(() => {
        for (const j of jobs) {
          try {
            results.push({ value: j.ctx.tx(j.fn), ok: true });
          } catch (error) {
            // Disk dolması gibi hatalarda SQLite tüm işlemi kendisi geri alır; kalan komutlar işlemsiz çalışmamalıdır.
            if (!this.#sqlite.inTransaction) throw error;
            results.push({ error, ok: false });
          }
        }
      }).immediate();
    } catch (error) {
      // Diske yazılamadı: hiçbiri olmamış sayılır.
      for (const [i, j] of jobs.entries()) {
        j.ctx.reset(marks[i] as ReturnType<Ctx['mark']>);
        j.fail(results[i]?.ok === false ? results[i]?.error : error);
      }
      return;
    }
    for (const [i, j] of jobs.entries()) {
      const r = results[i] as (typeof results)[number];
      if (r.ok) j.done(r.value);
      else j.fail(r.error);
    }
  }
}

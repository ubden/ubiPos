import type { Topic } from '@ubipos/contracts';
import type { App } from './app.ts';

/**
 * Bütün ekranların sürekli baktığı görünüm: değişiklik başına bir kez hesaplanır, herkese aynı sonuç gider.
 * Kişiye göre değişen veri buraya konmaz. `maxAgeMs`, yalnız zamanla değişen alanlar içindir (yaklaşan rezervasyon).
 */
export class LiveView<T> {
  readonly topics: readonly Topic[];
  readonly #maxAgeMs: number;
  readonly #compute: () => T;
  #hit: { at: number; value: T; json: string } | null = null;
  constructor(app: Pick<App, 'bus'>, topics: readonly Topic[], maxAgeMs: number, compute: () => T) {
    this.topics = topics;
    this.#maxAgeMs = maxAgeMs;
    this.#compute = compute;
    app.bus.on((events) => {
      if (events.some((e) => topics.includes(e.topic))) this.#hit = null;
    });
  }
  get(): { value: T; json: string } {
    if (!this.#hit || Date.now() - this.#hit.at > this.#maxAgeMs) {
      const value = this.#compute();
      this.#hit = { at: Date.now(), value, json: JSON.stringify(value) };
    }
    return this.#hit;
  }
}

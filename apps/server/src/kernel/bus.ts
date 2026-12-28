import type { ServerEvent } from '@ubipos/contracts';

type Listener = (events: ServerEvent[], seq: number) => void;

/** İşlem tamamlandıktan sonra yayımlanan olaylar. */
export class Bus {
  #listeners = new Set<Listener>();
  #seq = 0;
  get seq(): number {
    return this.#seq;
  }
  on(fn: Listener): () => void {
    this.#listeners.add(fn);
    return () => this.#listeners.delete(fn);
  }
  publish(events: ServerEvent[]): void {
    if (events.length === 0) return;
    this.#seq += 1;
    for (const fn of this.#listeners) fn(events, this.#seq);
  }
}

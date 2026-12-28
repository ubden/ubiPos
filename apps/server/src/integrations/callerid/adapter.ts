import type { CallSourceId, CallStatus, SourceHealth, SourceState } from '@ubipos/contracts';

/** Bütün kaynakların ortak dili. Yalnız gelen aramalar bildirilir. */
export interface CallEvent {
  source: CallSourceId;
  /** Kaynağın arama kimliği; varsa aynı aramanın sonraki haberleri buna göre eşleşir. */
  callId?: string;
  line: string;
  /** Numara gizliyse boştur. */
  number: string | null;
  name?: string;
  at: number;
  type: CallStatus;
  raw: unknown;
}
export type Emit = (e: CallEvent) => void;
export interface CallerSource {
  start(emit: Emit): void;
  stop(): void;
  health(): SourceHealth;
}

const HIDDEN = /^(anonymous|unknown|private|withheld|restricted|unavailable|gizli|bilinmiyor|p|o|-?1|null|undefined)?$/i;
/** Kaynağın yazdığı numara. Gizli, boş veya anlamsız olan null döner. */
export function cleanNumber(raw: unknown): string | null {
  const v = String(raw ?? '').trim();
  if (HIDDEN.test(v)) return null;
  const n = v.replace(/^(sip|tel):/i, '').replace(/@.*$/, '').replace(/(?!^\+)[^\d]/g, '');
  return n.replace(/\D/g, '').length >= 3 && n.length <= 20 ? n : null;
}

/** Kaynağın durumunu tutar; ekran buradan "bağlı" veya "ne yapmalı" yazar. */
export class Health {
  #h: SourceHealth = { state: 'connecting', code: null, detail: null, lastAt: null };
  set(state: SourceState, code: string | null = null, detail: string | null = null): void {
    this.#h = { ...this.#h, state, code, detail };
  }
  heard(at = Date.now()): void {
    this.#h = { ...this.#h, lastAt: at };
  }
  get value(): SourceHealth {
    return this.#h;
  }
}

/** Kopan bağlantıyı artan aralıkla yeniden kurar: 1, 2, 4 … 60 saniye. */
export class Retry {
  readonly #run: () => void;
  readonly #min: number;
  readonly #max: number;
  #n = 0;
  #timer: NodeJS.Timeout | null = null;
  constructor(run: () => void, min = 1000, max = 60_000) {
    this.#run = run;
    this.#min = min;
    this.#max = max;
  }
  /** Sıradaki deneme; `slow` ayar değişmeden düzelmeyecek hatalarda en uzun aralığı kullanır. */
  later(slow = false): number {
    if (this.#timer) return 0;
    const ms = slow ? this.#max : Math.min(this.#max, this.#min * 2 ** this.#n);
    this.#n = Math.min(this.#n + 1, 20);
    this.#timer = setTimeout(() => {
      this.#timer = null;
      this.#run();
    }, ms);
    this.#timer.unref();
    return ms;
  }
  reset(): void {
    this.#n = 0;
  }
  cancel(): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
  }
}

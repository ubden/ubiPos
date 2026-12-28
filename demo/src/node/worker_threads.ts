/** Raporların iş parçacığı demoda aynı yerde çalışır: veri küçüktür, ayrı parçacık gerekmez. */
import { EventEmitter } from './events.ts';

class Port extends EventEmitter {
  postMessage(m: unknown): void {
    setTimeout(() => Worker.now?.emit('message', m));
  }
}
export const parentPort = new Port();
export let workerData: unknown;
export class Worker extends EventEmitter {
  static now: Worker | null = null;
  readonly #ready: Promise<unknown>;
  constructor(_file: string, o: { workerData: unknown }) {
    super();
    workerData = o.workerData;
    Worker.now = this;
    this.#ready = import('../../../apps/server/src/modules/reports/reports-worker.ts');
    this.#ready.catch((e) => this.emit('error', e));
  }
  postMessage(m: unknown): void {
    void this.#ready.then(() => parentPort.emit('message', m));
  }
  async terminate(): Promise<number> {
    this.emit('exit', 0);
    return 0;
  }
  unref(): void {}
}

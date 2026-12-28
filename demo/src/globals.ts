/** Node'un sormadan sunduğu, tarayıcıda olmayanlar. Sunucu kodundan önce yüklenir. */
import { moveClock } from './clock.ts';
import { Buffer } from './node/buffer.ts';

moveClock();
const scope = globalThis as unknown as Record<string, unknown>;
scope.Buffer ??= Buffer;
scope.process ??= { env: {}, platform: 'browser', version: 'tarayıcı', pid: 1, execPath: '', argv: [], cwd: () => '/', uptime: () => performance.now() / 1000, memoryUsage: () => ({ rss: 0 }), stderr: { write: (s: string) => console.error(s) }, stdout: { write: (s: string) => console.log(s) } };
scope.setImmediate ??= (fn: (...a: unknown[]) => void, ...args: unknown[]) => setTimeout(fn, 0, ...args);
// Tarayıcıda süre sayacı bir sayıdır; Node'da programı açık tutmama isteği burada bir şey yapmaz.
for (const name of ['unref', 'ref']) if (!(name in Number.prototype)) Object.defineProperty(Number.prototype, name, { value(this: number) { return this.valueOf(); } });

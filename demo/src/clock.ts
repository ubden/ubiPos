/** Demo saati. Hazır veritabanı bir akşam servisinin ortasında durur; saat oradan işlemeye devam eder. */
const Real = Date;
let shift = 0;
export const setShift = (ms: number): void => {
  shift = ms;
};
export const realNow = (): number => Real.now();
export function moveClock(): void {
  globalThis.Date = new Proxy(Real, {
    construct: (t, args: [], target) => (args.length ? Reflect.construct(t, args, target) : new t(Real.now() + shift)),
    apply: () => new Real(Real.now() + shift).toString(),
    get: (t, key) => (key === 'now' ? () => Real.now() + shift : Reflect.get(t, key)),
  });
}

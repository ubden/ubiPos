/**
 * Para her yerde tam sayıdır: kuruş / cent.
 * Miktar binde bir (1 adet = 1000), oranlar on binde bir (%10 = 1000 bp).
 */
export type Minor = number;
export type Milli = number;
export type BasisPoints = number;

export const ONE: Milli = 1000;

export function assertInt(n: number, label = 'value'): number {
  if (!Number.isSafeInteger(n)) throw new RangeError(`${label} must be a safe integer, got ${n}`);
  return n;
}

/** Yarımı sıfırdan uzağa yuvarlayan tam sayı bölme: a*b/c. BigInt ile taşma ve kayma yok. */
export function mulDiv(a: number, b: number, c: number): number {
  assertInt(a);
  assertInt(b);
  assertInt(c);
  if (c === 0) throw new RangeError('division by zero');
  let n = BigInt(a) * BigInt(b);
  let d = BigInt(c);
  if (d < 0n) {
    n = -n;
    d = -d;
  }
  const neg = n < 0n;
  if (neg) n = -n;
  const q = (n * 2n + d) / (d * 2n);
  return Number(neg ? -q : q);
}

/** Birim fiyat × miktar. */
export const lineAmount = (unitPrice: Minor, qty: Milli): Minor => mulDiv(unitPrice, qty, ONE);

/** Tutarın yüzdesi. */
export const percentOf = (amount: Minor, bp: BasisPoints): Minor => mulDiv(amount, bp, 10_000);

/** Fiyatı yüzdeyle değiştirir ve basamağa yuvarlar: 40,00 + %12, 5 liraya → 45,00. Eksiye düşmez. */
export const adjustPrice = (price: Minor, bp: BasisPoints, roundTo: Minor = 1): Minor =>
  Math.max(0, mulDiv(mulDiv(price, 10_000 + bp, 10_000), 1, roundTo) * roundTo);

/**
 * Toplamı ağırlıklara göre böler; parçaların toplamı her zaman `total` eder.
 * En büyük kalan yöntemi; eşitlikte önce gelen kazanır (sonuç hep aynıdır).
 */
export function allocate(total: Minor, weights: readonly number[]): Minor[] {
  assertInt(total, 'total');
  if (weights.length === 0) {
    if (total === 0) return [];
    throw new RangeError('cannot allocate to zero parts');
  }
  for (const w of weights) if (assertInt(w, 'weight') < 0) throw new RangeError('negative weight');
  const sum = weights.reduce((a, w) => a + BigInt(w), 0n);
  if (sum === 0n) return allocate(total, weights.map(() => 1));
  const neg = total < 0;
  const abs = BigInt(Math.abs(total));
  const parts = weights.map((w, i) => {
    const raw = abs * BigInt(w);
    return { i, q: raw / sum, r: raw % sum };
  });
  let left = abs - parts.reduce((a, p) => a + p.q, 0n);
  for (const p of [...parts].sort((x, y) => (x.r === y.r ? x.i - y.i : x.r > y.r ? -1 : 1))) {
    if (left === 0n) break;
    p.q += 1n;
    left -= 1n;
  }
  return parts.map((p) => {
    const v = Number(p.q);
    return neg && v !== 0 ? -v : v;
  });
}

/** Tutarı kişi sayısına eşit böler (ör. 100,00 / 3 = 33,34 + 33,33 + 33,33). */
export const splitEven = (total: Minor, n: number): Minor[] =>
  allocate(total, Array.from({ length: n }, () => 1));

export const sum = (xs: Iterable<number>): number => {
  let t = 0;
  for (const x of xs) t += x;
  return t;
};

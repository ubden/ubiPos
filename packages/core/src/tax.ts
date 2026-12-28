import { allocate, type BasisPoints, type Minor, mulDiv } from './money.ts';

export interface TaxPart {
  /** Oran, on binde bir. */
  rateBp: BasisPoints;
  gross: Minor;
  net: Minor;
  tax: Minor;
}

/** Vergi dahil tutardan vergiyi ayırır. net + tax her zaman gross eder. */
export function taxFromGross(gross: Minor, rateBp: BasisPoints): TaxPart {
  const net = mulDiv(gross, 10_000, 10_000 + rateBp);
  return { rateBp, gross, net, tax: gross - net };
}

/** Satırın vergi payları: çoğu ürün tek oranlıdır, menüler birden çok oran taşıyabilir. */
export interface TaxShare {
  rateBp: BasisPoints;
  /** Tutarın bu orana düşen payı, on binde bir. Payların toplamı 10000 olmalı. */
  shareBp: BasisPoints;
}

export interface TaxableLine {
  gross: Minor;
  shares: readonly TaxShare[];
}

/** Hesabın vergi dökümü. Yuvarlama satırda değil, oran toplamında yapılır. */
export function taxBreakdown(lines: readonly TaxableLine[]): TaxPart[] {
  const byRate = new Map<number, number>();
  for (const line of lines) {
    if (line.shares.length === 0) throw new RangeError('line without tax share');
    const parts = allocate(line.gross, line.shares.map((s) => s.shareBp));
    line.shares.forEach((s, i) => byRate.set(s.rateBp, (byRate.get(s.rateBp) ?? 0) + (parts[i] ?? 0)));
  }
  return [...byRate.entries()].sort((a, b) => b[0] - a[0]).map(([rate, gross]) => taxFromGross(gross, rate));
}

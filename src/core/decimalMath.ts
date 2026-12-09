import Decimal from 'decimal.js';

Decimal.set({
  precision: 28,
  rounding: Decimal.ROUND_HALF_UP,
});

export type DecimalLike = Decimal.Value | { toString(): string } | null | undefined;

export function dec(value: DecimalLike, fallback: Decimal.Value = 0): Decimal {
  if (value === null || value === undefined || value === '') {
    return new Decimal(fallback);
  }
  try {
    if (value instanceof Decimal) return value;
    if (typeof value === 'object' && 'toString' in value) {
      const str = value.toString().trim();
      return str ? new Decimal(str) : new Decimal(fallback);
    }
    const n = new Decimal(value);
    return n.isFinite() ? n : new Decimal(fallback);
  } catch {
    return new Decimal(fallback);
  }
}

export function roundMoneyDec(value: DecimalLike, decimals = 2): Decimal {
  return dec(value).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP);
}

export function roundMoney(value: DecimalLike, decimals = 2): number {
  return roundMoneyDec(value, decimals).toNumber();
}

export function toNumeric(value: DecimalLike, fallback = 0): number {
  if (value === null || value === undefined || value === '') return fallback;
  const d = dec(value, fallback);
  return d.isFinite() ? d.toNumber() : fallback;
}

export function toNullableNumeric(value: DecimalLike): number | null {
  if (value === null || value === undefined || value === '') return null;
  const d = dec(value);
  return d.isFinite() ? d.toNumber() : null;
}

export function toFixedDecimalString(value: DecimalLike, decimals = 4): string {
  return dec(value).toFixed(decimals);
}

export function addDec(a: DecimalLike, b: DecimalLike): Decimal {
  return dec(a).plus(dec(b));
}

export function subDec(a: DecimalLike, b: DecimalLike): Decimal {
  return dec(a).minus(dec(b));
}

export function mulDec(a: DecimalLike, b: DecimalLike): Decimal {
  return dec(a).times(dec(b));
}

export function divDec(a: DecimalLike, b: DecimalLike, fallback = 0): Decimal {
  const divisor = dec(b);
  if (divisor.isZero()) return new Decimal(fallback);
  return dec(a).dividedBy(divisor);
}

export function sumDec(values: DecimalLike[]): Decimal {
  let acc = new Decimal(0);
  for (const v of values) {
    acc = acc.plus(dec(v));
  }
  return acc;
}

export { Decimal };

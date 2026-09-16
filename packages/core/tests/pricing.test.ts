import { describe, it, expect } from 'vitest';
import {
  ValidationError,
  money,
  unwrap,
  isErr,
  priceOrder,
  type Money,
  type PricingDiscount,
  type PricingLineInput,
} from '../src/index';

function rub(minor: bigint): Money {
  return unwrap(money(minor, 'RUB'));
}

function line(
  unitMinor: bigint,
  qty: bigint,
  taxNum = 0n,
  taxDen = 1n,
): PricingLineInput {
  return {
    unitPrice: rub(unitMinor),
    quantity: qty,
    taxRate: { numerator: taxNum, denominator: taxDen },
  };
}

const exclusive = { taxMode: 'exclusive' as const, roundingMode: 'half_up' as const };
const inclusive = { taxMode: 'inclusive' as const, roundingMode: 'half_up' as const };

describe('priceOrder', () => {
  it('computes line gross as unitPrice × quantity without floats', () => {
    const r = unwrap(priceOrder([line(1_999n, 3n)], [], exclusive));
    expect(r.lines[0]!.gross.amountMinor).toBe(5_997n);
    expect(r.subtotal.amountMinor).toBe(5_997n);
    expect(r.discountTotal.amountMinor).toBe(0n);
    expect(r.total.amountMinor).toBe(5_997n);
  });

  it('10% order discount on three non-round lines: allocated parts sum exactly', () => {
    // 10.01 + 20.02 + 30.03 = 60.06 → 10% = round(6006*10/100)=601 half_up
    const lines = [line(1_001n, 1n), line(2_002n, 1n), line(3_003n, 1n)];
    const discounts: PricingDiscount[] = [
      { kind: 'percent', rate: { numerator: 10n, denominator: 100n }, scope: 'order' },
    ];
    const r = unwrap(priceOrder(lines, discounts, exclusive));
    expect(r.subtotal.amountMinor).toBe(6_006n);
    expect(r.discountTotal.amountMinor).toBe(601n);
    const partSum = r.lines.reduce((a, l) => a + l.discount.amountMinor, 0n);
    expect(partSum).toBe(601n);
    expect(partSum).toBe(r.discountTotal.amountMinor);
    const baseSum = r.lines.reduce((a, l) => a + l.base.amountMinor, 0n);
    expect(baseSum).toBe(r.baseTotal.amountMinor);
    expect(r.baseTotal.amountMinor).toBe(6_006n - 601n);
    expect(r.total.amountMinor).toBe(r.baseTotal.amountMinor + r.taxTotal.amountMinor);
    expect(r.lines.reduce((a, l) => a + l.total.amountMinor, 0n)).toBe(r.total.amountMinor);
  });

  it('line 100 then 10% order differs from 10% order then line 100', () => {
    const lines = [line(1_000n, 1n), line(2_000n, 1n), line(3_000n, 1n)];
    const lineThenOrder: PricingDiscount[] = [
      { kind: 'fixed', amount: rub(100n), scope: 'line', lineIndex: 0 },
      { kind: 'percent', rate: { numerator: 10n, denominator: 100n }, scope: 'order' },
    ];
    const orderThenLine: PricingDiscount[] = [
      { kind: 'percent', rate: { numerator: 10n, denominator: 100n }, scope: 'order' },
      { kind: 'fixed', amount: rub(100n), scope: 'line', lineIndex: 0 },
    ];
    const a = unwrap(priceOrder(lines, lineThenOrder, exclusive));
    const b = unwrap(priceOrder(lines, orderThenLine, exclusive));
    expect(a.total.amountMinor).not.toBe(b.total.amountMinor);
    expect(a.discountTotal.amountMinor).toBe(100n + 590n);
    expect(b.discountTotal.amountMinor).toBe(600n + 100n);
  });

  it('rejects discount that exceeds line / order amount (no silent zero)', () => {
    const overLine = priceOrder(
      [line(500n, 1n)],
      [{ kind: 'fixed', amount: rub(501n), scope: 'line', lineIndex: 0 }],
      exclusive,
    );
    expect(isErr(overLine)).toBe(true);
    if (!overLine.ok) {
      expect(overLine.error).toBeInstanceOf(ValidationError);
      expect(overLine.error.details?.reason).toBe('discount_exceeds_amount');
    }

    const overOrder = priceOrder(
      [line(100n, 1n), line(100n, 1n)],
      [{ kind: 'fixed', amount: rub(201n), scope: 'order' }],
      exclusive,
    );
    expect(isErr(overOrder)).toBe(true);
    if (!overOrder.ok) {
      expect(overOrder.error.details?.reason).toBe('discount_exceeds_amount');
    }
  });

  it('supports different tax rates per line (exclusive)', () => {
    const lines = [
      line(1_000n, 1n, 20n, 100n),
      line(1_000n, 1n, 10n, 100n),
      line(1_000n, 1n, 0n, 1n),
    ];
    const r = unwrap(priceOrder(lines, [], exclusive));
    expect(r.lines[0]!.tax.amountMinor).toBe(200n);
    expect(r.lines[1]!.tax.amountMinor).toBe(100n);
    expect(r.lines[2]!.tax.amountMinor).toBe(0n);
    expect(r.taxTotal.amountMinor).toBe(300n);
    expect(r.total.amountMinor).toBe(3_300n);
    expect(r.lines.reduce((a, l) => a + l.total.amountMinor, 0n)).toBe(r.total.amountMinor);
  });

  it('supports different tax rates per line (inclusive) with exact base+tax=gross', () => {
    const lines = [line(1_200n, 1n, 20n, 100n), line(1_100n, 1n, 10n, 100n)];
    const r = unwrap(priceOrder(lines, [], inclusive));
    for (const l of r.lines) {
      expect(l.base.amountMinor + l.tax.amountMinor).toBe(l.total.amountMinor);
    }
    expect(r.baseTotal.amountMinor + r.taxTotal.amountMinor).toBe(r.total.amountMinor);
    expect(r.total.amountMinor).toBe(2_300n);
  });

  it('allows zero quantity (zero gross) and rejects negative quantity', () => {
    const z = unwrap(priceOrder([line(5_000n, 0n)], [], exclusive));
    expect(z.lines[0]!.gross.amountMinor).toBe(0n);
    expect(z.total.amountMinor).toBe(0n);

    const neg = priceOrder([line(5_000n, -1n)], [], exclusive);
    expect(isErr(neg)).toBe(true);
    if (!neg.ok) expect(neg.error.details?.reason).toBe('negative_quantity');
  });

  it('handles amounts beyond Number.MAX_SAFE_INTEGER', () => {
    const huge = 9_007_199_254_740_993n;
    const r = unwrap(
      priceOrder(
        [line(huge, 2n, 20n, 100n)],
        [{ kind: 'percent', rate: { numerator: 10n, denominator: 100n }, scope: 'order' }],
        exclusive,
      ),
    );
    expect(r.subtotal.amountMinor).toBe(huge * 2n);
    expect(r.discountTotal.amountMinor + r.baseTotal.amountMinor).toBe(r.subtotal.amountMinor);
    expect(r.total.amountMinor).toBe(r.baseTotal.amountMinor + r.taxTotal.amountMinor);
    expect(r.lines[0]!.total.amountMinor).toBe(r.total.amountMinor);
    expect(typeof r.total.amountMinor).toBe('bigint');
    expect(r.total.amountMinor > BigInt(Number.MAX_SAFE_INTEGER)).toBe(true);
  });

  it('applies unit_price line discount as (old-new)*qty', () => {
    const r = unwrap(
      priceOrder(
        [line(1_000n, 3n)],
        [{ kind: 'unit_price', unitPrice: rub(800n), scope: 'line', lineIndex: 0 }],
        exclusive,
      ),
    );
    expect(r.discountTotal.amountMinor).toBe(600n);
    expect(r.baseTotal.amountMinor).toBe(2_400n);
  });

  it('rejects percent rate above 100%', () => {
    const r = priceOrder(
      [line(100n, 1n)],
      [
        {
          kind: 'percent',
          rate: { numerator: 101n, denominator: 100n },
          scope: 'line',
          lineIndex: 0,
        },
      ],
      exclusive,
    );
    expect(isErr(r)).toBe(true);
    if (!r.ok) expect(r.error.details?.reason).toBe('rate_exceeds_100_percent');
  });

  it('rejects currency mismatch across lines', () => {
    const usd = unwrap(money(100n, 'USD'));
    const r = priceOrder(
      [
        { unitPrice: rub(100n), quantity: 1n, taxRate: { numerator: 0n, denominator: 1n } },
        { unitPrice: usd, quantity: 1n, taxRate: { numerator: 0n, denominator: 1n } },
      ],
      [],
      exclusive,
    );
    expect(isErr(r)).toBe(true);
    if (!r.ok) expect(r.error.details?.reason).toBe('currency_mismatch');
  });

  it('rejects an order with no lines at all', () => {
    const r = priceOrder([], [], exclusive);
    if (r.ok) throw new Error('expected empty_lines rejection, got a breakdown');
    expect(r.error).toBeInstanceOf(ValidationError);
    expect(r.error.details).toEqual({ field: 'lines', reason: 'empty_lines' });
  });

  it('rejects a negative tax rate', () => {
    const r = priceOrder([line(1_000n, 1n, -20n, 100n)], [], exclusive);
    if (r.ok) throw new Error('expected negative_rate rejection, got a breakdown');
    expect(r.error).toBeInstanceOf(ValidationError);
    expect(r.error.details).toEqual({ field: 'lines[0].taxRate', reason: 'negative_rate' });
  });

  it('reports the real line index for a negative tax rate on a later line', () => {
    const r = priceOrder(
      [line(1_000n, 1n), line(2_000n, 1n, 20n, 100n), line(3_000n, 1n, -1n, 4n)],
      [],
      exclusive,
    );
    if (r.ok) throw new Error('expected negative_rate rejection, got a breakdown');
    expect(r.error.details).toEqual({ field: 'lines[2].taxRate', reason: 'negative_rate' });
  });

  it('keeps the validateRational reason for a zero denominator (not a generic one)', () => {
    const r = priceOrder([line(1_000n, 1n, 20n, 0n)], [], exclusive);
    if (r.ok) throw new Error('expected non_positive_denominator rejection, got a breakdown');
    expect(r.error).toBeInstanceOf(ValidationError);
    expect(r.error.details).toEqual({
      field: 'lines[0].taxRate',
      reason: 'non_positive_denominator',
    });
  });

  it('rejects a negative denominator with the real line index', () => {
    const r = priceOrder([line(1_000n, 1n), line(2_000n, 1n, 20n, -100n)], [], exclusive);
    if (r.ok) throw new Error('expected non_positive_denominator rejection, got a breakdown');
    expect(r.error.details).toEqual({
      field: 'lines[1].taxRate',
      reason: 'non_positive_denominator',
    });
  });

  it('rejects a line discount priced in another currency', () => {
    const usd = unwrap(money(100n, 'USD'));
    const r = priceOrder(
      [line(1_000n, 1n)],
      [{ kind: 'fixed', amount: usd, scope: 'line', lineIndex: 0 }],
      exclusive,
    );
    if (r.ok) throw new Error('expected currency_mismatch rejection, got a breakdown');
    expect(r.error.details).toEqual({
      field: 'discounts[0].amount',
      reason: 'currency_mismatch',
      left: 'RUB',
      right: 'USD',
    });
  });

  it('rejects an order discount in another currency and reports its index', () => {
    const usd = unwrap(money(100n, 'USD'));
    const r = priceOrder(
      [line(1_000n, 1n)],
      [
        { kind: 'percent', rate: { numerator: 10n, denominator: 100n }, scope: 'order' },
        { kind: 'fixed', amount: usd, scope: 'order' },
      ],
      exclusive,
    );
    if (r.ok) throw new Error('expected currency_mismatch rejection, got a breakdown');
    expect(r.error.details).toEqual({
      field: 'discounts[1].amount',
      reason: 'currency_mismatch',
      left: 'RUB',
      right: 'USD',
    });
  });

  it('rejects a unit_price discount priced in another currency', () => {
    const usd = unwrap(money(800n, 'USD'));
    const r = priceOrder(
      [line(1_000n, 1n)],
      [{ kind: 'unit_price', unitPrice: usd, scope: 'line', lineIndex: 0 }],
      exclusive,
    );
    if (r.ok) throw new Error('expected currency_mismatch rejection, got a breakdown');
    expect(r.error.details).toEqual({
      field: 'discounts[0].unitPrice',
      reason: 'currency_mismatch',
      left: 'RUB',
      right: 'USD',
    });
  });

  it('applies two line discounts then two order discounts in listed order', () => {
    // 1000/2000/3000, no tax. Line: −100 fixed on line 0 → 900; then 10% of the
    // remaining 900 = 90 → 810. Order: −300 fixed over 810+2000+3000 = 5810;
    // then 10% of the remaining 5510 = 551. Each step feeds the next.
    const lines = [line(1_000n, 1n), line(2_000n, 1n), line(3_000n, 1n)];
    const discounts: PricingDiscount[] = [
      { kind: 'fixed', amount: rub(100n), scope: 'line', lineIndex: 0 },
      { kind: 'percent', rate: { numerator: 10n, denominator: 100n }, scope: 'line', lineIndex: 0 },
      { kind: 'fixed', amount: rub(300n), scope: 'order' },
      { kind: 'percent', rate: { numerator: 10n, denominator: 100n }, scope: 'order' },
    ];
    const r = unwrap(priceOrder(lines, discounts, exclusive));
    expect(r.subtotal.amountMinor).toBe(6_000n);
    expect(r.discountTotal.amountMinor).toBe(100n + 90n + 300n + 551n);
    expect(r.lines.reduce((a, l) => a + l.discount.amountMinor, 0n)).toBe(
      r.discountTotal.amountMinor,
    );
    expect(r.baseTotal.amountMinor).toBe(6_000n - 1_041n);
    expect(r.lines.reduce((a, l) => a + l.total.amountMinor, 0n)).toBe(r.total.amountMinor);
  });
});

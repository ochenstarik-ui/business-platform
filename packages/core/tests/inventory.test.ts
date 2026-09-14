import { describe, it, expect } from 'vitest';
import {
  ValidationError,
  unwrap,
  isErr,
  quantity,
  stockBalance,
  available,
  reserve,
  releaseReserve,
  shipReserved,
  receive,
  consumeFromLots,
  sortLots,
  compareQty,
  addQty,
  subQty,
  parseUnitCode,
  type Lot,
  type Quantity,
  type StockBalance,
} from '../src/index';

function q(num: bigint, den: bigint, unit = 'pcs'): Quantity {
  return unwrap(quantity(num, den, unit));
}

function bal(physical: Quantity, reserved: Quantity = q(0n, 1n, physical.unit)): StockBalance {
  return unwrap(stockBalance(physical, reserved));
}

function instant(iso: string): Date {
  return new Date(iso);
}

describe('quantity / units', () => {
  it('rejects floating-point usage by requiring bigint numerator/denominator', () => {
    const half = q(1n, 2n, 'kg');
    expect(half.amount.numerator).toBe(1n);
    expect(half.amount.denominator).toBe(2n);
    expect(half.unit).toBe('kg');
  });

  it('refuses to add pcs and kg', () => {
    const r = addQty(q(1n, 1n, 'pcs'), q(1n, 1n, 'kg'));
    expect(isErr(r)).toBe(true);
    if (!r.ok) {
      expect(r.error).toBeInstanceOf(ValidationError);
      expect(r.error.details?.reason).toBe('unit_mismatch');
    }
  });

  it('supports fractional quantities without floats (3/4 + 1/2 = 5/4)', () => {
    const sum = unwrap(addQty(q(3n, 4n, 'kg'), q(1n, 2n, 'kg')));
    expect(sum.amount.numerator).toBe(5n);
    expect(sum.amount.denominator).toBe(4n);
  });

  it('never returns a negative quantity — subtraction past zero errors', () => {
    const r = subQty(q(1n, 1n), q(2n, 1n));
    expect(isErr(r)).toBe(true);
    if (!r.ok) expect(r.error.details?.reason).toBe('negative_quantity');
  });
});

describe('available is derived', () => {
  it('available = physical − reserved and is not stored on the balance', () => {
    const b = bal(q(10n, 1n), q(3n, 1n));
    expect('available' in b).toBe(false);
    expect(unwrap(available(b)).amount.numerator).toBe(7n);
  });
});

describe('reserve / release / ship', () => {
  it('reserves under several orders, cancels one, ships another', () => {
    let b = bal(q(100n, 1n));

    const a = unwrap(reserve(b, q(40n, 1n)));
    expect(a.partial).toBe(false);
    b = a.balance;
    expect(unwrap(available(b)).amount.numerator).toBe(60n);

    const c = unwrap(reserve(b, q(30n, 1n)));
    b = c.balance;
    expect(b.reserved.amount.numerator).toBe(70n);
    expect(unwrap(available(b)).amount.numerator).toBe(30n);

    // Cancel order A (40)
    b = unwrap(releaseReserve(b, q(40n, 1n)));
    expect(b.reserved.amount.numerator).toBe(30n);
    expect(b.physical.amount.numerator).toBe(100n);
    expect(unwrap(available(b)).amount.numerator).toBe(70n);

    // Ship order C (30): physical and reserved drop together
    b = unwrap(shipReserved(b, q(30n, 1n)));
    expect(b.physical.amount.numerator).toBe(70n);
    expect(b.reserved.amount.numerator).toBe(0n);
    expect(unwrap(available(b)).amount.numerator).toBe(70n);
  });

  it('rejects reserve above available unless allowPartial', () => {
    const b = bal(q(10n, 1n), q(8n, 1n)); // available 2
    const hard = reserve(b, q(3n, 1n));
    expect(isErr(hard)).toBe(true);
    if (!hard.ok) {
      expect(hard.error.details?.reason).toBe('insufficient_available');
      expect(hard.error.details?.shortfall).toEqual({ numerator: '1', denominator: '1' });
    }

    const soft = unwrap(reserve(b, q(3n, 1n), { allowPartial: true }));
    expect(soft.partial).toBe(true);
    expect(soft.reserved.amount.numerator).toBe(2n);
    expect(soft.balance.reserved.amount.numerator).toBe(10n);
  });

  it('refuses to ship into negative physical or reserved', () => {
    const b = bal(q(5n, 1n), q(2n, 1n));
    const overReserved = shipReserved(b, q(3n, 1n));
    expect(isErr(overReserved)).toBe(true);
    if (!overReserved.ok) expect(overReserved.error.details?.reason).toBe('ship_exceeds_reserved');

    const tight = bal(q(2n, 1n), q(2n, 1n));
    // physical==reserved==2; shipping 2 is ok
    expect(unwrap(shipReserved(tight, q(2n, 1n))).physical.amount.numerator).toBe(0n);
  });

  it('receive increases physical only', () => {
    const b = unwrap(receive(bal(q(1n, 2n, 'kg'), q(0n, 1n, 'kg')), q(1n, 4n, 'kg')));
    expect(b.physical.amount.numerator).toBe(3n);
    expect(b.physical.amount.denominator).toBe(4n);
    expect(b.reserved.amount.numerator).toBe(0n);
  });
});

describe('lots FEFO / FIFO', () => {
  const now = instant('2026-09-06T00:00:00.000Z');

  function lotsFixture(): Lot[] {
    return [
      {
        id: 'late-expiry',
        quantity: q(5n, 1n),
        receivedAt: instant('2026-01-01T00:00:00.000Z'),
        expiresAt: instant('2026-12-01T00:00:00.000Z'),
      },
      {
        id: 'early-expiry',
        quantity: q(5n, 1n),
        receivedAt: instant('2026-02-01T00:00:00.000Z'),
        expiresAt: instant('2026-06-01T00:00:00.000Z'),
      },
      {
        id: 'no-expiry-old',
        quantity: q(5n, 1n),
        receivedAt: instant('2025-06-01T00:00:00.000Z'),
        expiresAt: null,
      },
    ];
  }

  it('FEFO picks earliest expiry first; no-expiry last', () => {
    const ordered = sortLots(lotsFixture(), 'fefo');
    expect(ordered.map((l) => l.id)).toEqual(['early-expiry', 'late-expiry', 'no-expiry-old']);
  });

  it('FIFO picks earliest received first', () => {
    const ordered = sortLots(lotsFixture(), 'fifo');
    expect(ordered.map((l) => l.id)).toEqual(['no-expiry-old', 'late-expiry', 'early-expiry']);
  });

  it('consumeFromLots ships by FEFO across different expiries', () => {
    let b = bal(q(15n, 1n));
    b = unwrap(reserve(b, q(7n, 1n))).balance;

    const result = unwrap(consumeFromLots(b, lotsFixture(), q(7n, 1n), 'fefo', now));
    expect(result.consumed.map((c) => c.lotId)).toEqual(['early-expiry', 'late-expiry']);
    expect(result.consumed[0]!.quantity.amount.numerator).toBe(5n);
    expect(result.consumed[1]!.quantity.amount.numerator).toBe(2n);
    expect(result.balance.physical.amount.numerator).toBe(8n);
    expect(result.balance.reserved.amount.numerator).toBe(0n);

    const earlyLeft = result.lots.find((l) => l.id === 'early-expiry')!;
    const lateLeft = result.lots.find((l) => l.id === 'late-expiry')!;
    expect(earlyLeft.quantity.amount.numerator).toBe(0n);
    expect(lateLeft.quantity.amount.numerator).toBe(3n);
  });

  it('same consume with FIFO takes different lots', () => {
    let b = bal(q(15n, 1n));
    b = unwrap(reserve(b, q(7n, 1n))).balance;
    const result = unwrap(consumeFromLots(b, lotsFixture(), q(7n, 1n), 'fifo', now));
    expect(result.consumed.map((c) => c.lotId)).toEqual(['no-expiry-old', 'late-expiry']);
  });

  it('refuses consume that would go negative / exceed lots', () => {
    const b = unwrap(reserve(bal(q(10n, 1n)), q(10n, 1n))).balance;
    const tinyLots: Lot[] = [
      {
        id: 'only',
        quantity: q(3n, 1n),
        receivedAt: instant('2026-01-01T00:00:00.000Z'),
        expiresAt: instant('2026-06-01T00:00:00.000Z'),
      },
    ];
    const r = consumeFromLots(b, tinyLots, q(5n, 1n), 'fefo', now);
    expect(isErr(r)).toBe(true);
    if (!r.ok) expect(r.error.details?.reason).toBe('insufficient_lot_quantity');
  });
});

describe('compareQty', () => {
  it('compares reduced fractions', () => {
    expect(unwrap(compareQty(q(1n, 2n), q(2n, 4n)))).toBe(0);
    expect(unwrap(compareQty(q(3n, 4n), q(1n, 2n)))).toBe(1);
  });
});


describe('parseUnitCode (FND-CORE-11)', () => {
  it('accepts non-empty unit codes as-is (exact string equality later)', () => {
    expect(parseUnitCode('pcs')).toEqual({ ok: true, value: 'pcs' });
    expect(parseUnitCode('kg')).toEqual({ ok: true, value: 'kg' });
    expect(parseUnitCode('PCS')).toEqual({ ok: true, value: 'PCS' }); // case preserved
    expect(parseUnitCode('кг')).toEqual({ ok: true, value: 'кг' }); // non-Latin allowed
  });

  it('rejects empty and whitespace-only with exact field/reason', () => {
    for (const input of ['', ' ', '   ', '\t', '\n']) {
      const r = parseUnitCode(input);
      expect(isErr(r)).toBe(true);
      if (!r.ok) {
        expect(r.error).toBeInstanceOf(ValidationError);
        expect(r.error.details?.field).toBe('unit');
        expect(r.error.details?.reason).toBe('empty_unit');
      }
    }
  });

  it('accepts long codes and __proto__ from JSON.parse (untrusted but non-empty)', () => {
    const long = 'u'.repeat(10_000);
    expect(parseUnitCode(long)).toEqual({ ok: true, value: long });
    const payload = JSON.parse('{"unit":"__proto__"}') as { unit: string };
    const r = parseUnitCode(payload.unit);
    expect(r).toEqual({ ok: true, value: '__proto__' });
  });

  it('rejects non-string at runtime with empty_unit', () => {
    const r = parseUnitCode(null as unknown as string);
    expect(isErr(r)).toBe(true);
    if (!r.ok) {
      expect(r.error).toBeInstanceOf(ValidationError);
      expect(r.error.details?.field).toBe('unit');
      expect(r.error.details?.reason).toBe('empty_unit');
    }
  });
});

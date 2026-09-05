/**
 * Stock balances and reservation (W-53).
 * Pure functions — no DB, no system clock ("now" is always a parameter).
 *
 * Three quantities on a position:
 * - physical: what is on the shelf
 * - reserved: held for open orders
 * - available: derived as physical − reserved (never stored)
 *
 * Quantities are rationals (numerator/denominator) in a named unit of measure —
 * same rule as money: no floating point. Units must match on every arithmetic step.
 */

import { ValidationError } from './errors.js';
import type { UtcInstant } from './datetime.js';
import { validateRational, type Rational } from './money-ops.js';
import { err, ok, type Result } from './result.js';

/** Unit of measure code (pcs, kg, g, …). Compared by exact string equality. */
export type UnitCode = string & { readonly __brand: 'UnitCode' };

/** Non-negative rational quantity in one unit. */
export type Quantity = {
  readonly amount: Rational;
  readonly unit: UnitCode;
};

/** Stored stock for one SKU/position (available is derived). */
export type StockBalance = {
  readonly physical: Quantity;
  readonly reserved: Quantity;
};

export type Lot = {
  readonly id: string;
  /** Physical qty remaining in this lot (same unit as the position). */
  readonly quantity: Quantity;
  /** Receipt time — used by FIFO. */
  readonly receivedAt: UtcInstant;
  /** Expiry — used by FEFO; null/undefined = no expiry (sorted last for FEFO). */
  readonly expiresAt?: UtcInstant | null;
};

export type LotPickPolicy = 'fefo' | 'fifo';

export type ReserveOptions = {
  /** When true, reserve min(requested, available) instead of failing short. */
  readonly allowPartial?: boolean;
};

export type ReserveResult = {
  readonly balance: StockBalance;
  readonly reserved: Quantity;
  /** True when allowPartial and reserved < requested. */
  readonly partial: boolean;
};

export type ConsumeFromLotsResult = {
  readonly lots: readonly Lot[];
  readonly balance: StockBalance;
  readonly consumed: readonly { readonly lotId: string; readonly quantity: Quantity }[];
};

// ============================================================================
// Construction / comparison
// ============================================================================

export function parseUnitCode(value: string): Result<UnitCode, ValidationError> {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return err(new ValidationError({ field: 'unit', reason: 'empty_unit' }));
  }
  return ok(value as UnitCode);
}

/** Build a quantity; rejects non-positive denominator and negative amount. */
export function quantity(
  numerator: bigint,
  denominator: bigint,
  unit: string,
): Result<Quantity, ValidationError> {
  const u = parseUnitCode(unit);
  if (!u.ok) return u;
  const rateOk = validateRational({ numerator, denominator });
  if (!rateOk.ok) return rateOk;
  if (numerator < 0n) {
    return err(new ValidationError({ field: 'amount', reason: 'negative_quantity' }));
  }
  return ok({ amount: reduceRational({ numerator, denominator }), unit: u.value });
}

export function stockBalance(
  physical: Quantity,
  reserved: Quantity,
): Result<StockBalance, ValidationError> {
  const units = sameUnit(physical, reserved);
  if (!units.ok) return units;
  const avail = subQty(physical, reserved);
  if (!avail.ok) return avail;
  return ok({ physical, reserved });
}

/** available = physical − reserved (derived; never stored on StockBalance). */
export function available(balance: StockBalance): Result<Quantity, ValidationError> {
  return subQty(balance.physical, balance.reserved);
}

// ============================================================================
// Reserve / release / ship
// ============================================================================

/**
 * Hold quantity for an order against available stock.
 * Default: fail if requested > available (details: shortfall).
 * With allowPartial: reserve what is available (may be zero).
 */
export function reserve(
  balance: StockBalance,
  requested: Quantity,
  options: ReserveOptions = {},
): Result<ReserveResult, ValidationError> {
  const units = sameUnit(balance.physical, requested);
  if (!units.ok) return units;
  if (requested.amount.numerator === 0n) {
    return err(new ValidationError({ field: 'requested', reason: 'zero_quantity' }));
  }

  const avail = available(balance);
  if (!avail.ok) return avail;

  const cmp = compareQty(requested, avail.value);
  if (!cmp.ok) return cmp;

  if (cmp.value > 0) {
    if (!options.allowPartial) {
      const short = subQty(requested, avail.value);
      return err(
        new ValidationError({
          field: 'requested',
          reason: 'insufficient_available',
          unit: requested.unit,
          requested: rationalToWire(requested.amount),
          available: rationalToWire(avail.value.amount),
          shortfall: short.ok ? rationalToWire(short.value.amount) : undefined,
        }),
      );
    }
    // Partial: take all available (may be zero).
    if (avail.value.amount.numerator === 0n) {
      return ok({
        balance,
        reserved: zeroQty(requested.unit),
        partial: true,
      });
    }
    const newReserved = addQty(balance.reserved, avail.value);
    if (!newReserved.ok) return newReserved;
    return ok({
      balance: { physical: balance.physical, reserved: newReserved.value },
      reserved: avail.value,
      partial: true,
    });
  }

  const newReserved = addQty(balance.reserved, requested);
  if (!newReserved.ok) return newReserved;
  return ok({
    balance: { physical: balance.physical, reserved: newReserved.value },
    reserved: requested,
    partial: false,
  });
}

/** Cancel a reservation: reserved decreases; physical unchanged. */
export function releaseReserve(
  balance: StockBalance,
  qty: Quantity,
): Result<StockBalance, ValidationError> {
  const units = sameUnit(balance.reserved, qty);
  if (!units.ok) return units;
  if (qty.amount.numerator === 0n) {
    return err(new ValidationError({ field: 'quantity', reason: 'zero_quantity' }));
  }
  const next = subQty(balance.reserved, qty);
  if (!next.ok) {
    return err(
      new ValidationError({
        field: 'quantity',
        reason: 'release_exceeds_reserved',
        reserved: rationalToWire(balance.reserved.amount),
        requested: rationalToWire(qty.amount),
      }),
    );
  }
  return ok({ physical: balance.physical, reserved: next.value });
}

/**
 * Ship against a prior reservation: physical and reserved both decrease by qty.
 * Fails if qty exceeds reserved or physical (no negative stock).
 */
export function shipReserved(
  balance: StockBalance,
  qty: Quantity,
): Result<StockBalance, ValidationError> {
  const units = sameUnit(balance.physical, qty);
  if (!units.ok) return units;
  if (qty.amount.numerator === 0n) {
    return err(new ValidationError({ field: 'quantity', reason: 'zero_quantity' }));
  }

  const nextPhysical = subQty(balance.physical, qty);
  if (!nextPhysical.ok) {
    return err(
      new ValidationError({
        field: 'quantity',
        reason: 'ship_exceeds_physical',
        physical: rationalToWire(balance.physical.amount),
        requested: rationalToWire(qty.amount),
      }),
    );
  }
  const nextReserved = subQty(balance.reserved, qty);
  if (!nextReserved.ok) {
    return err(
      new ValidationError({
        field: 'quantity',
        reason: 'ship_exceeds_reserved',
        reserved: rationalToWire(balance.reserved.amount),
        requested: rationalToWire(qty.amount),
      }),
    );
  }
  return ok({ physical: nextPhysical.value, reserved: nextReserved.value });
}

/**
 * Receive stock (increase physical). Does not touch reserved.
 */
export function receive(
  balance: StockBalance,
  qty: Quantity,
): Result<StockBalance, ValidationError> {
  const units = sameUnit(balance.physical, qty);
  if (!units.ok) return units;
  if (qty.amount.numerator === 0n) {
    return err(new ValidationError({ field: 'quantity', reason: 'zero_quantity' }));
  }
  const next = addQty(balance.physical, qty);
  if (!next.ok) return next;
  return ok({ physical: next.value, reserved: balance.reserved });
}

// ============================================================================
// Lots + pick policy
// ============================================================================

/**
 * Consume `qty` from lots using an explicit pick policy (never hardcoded).
 * Also ships the same qty against the position balance (physical + reserved).
 * `now` is unused by FIFO/FEFO ordering itself but kept for callers that filter
 * expired lots before calling; pass the business clock, not Date.now.
 */
export function consumeFromLots(
  balance: StockBalance,
  lots: readonly Lot[],
  qty: Quantity,
  policy: LotPickPolicy,
  _now: UtcInstant,
): Result<ConsumeFromLotsResult, ValidationError> {
  if (policy !== 'fefo' && policy !== 'fifo') {
    return err(new ValidationError({ field: 'policy', reason: 'invalid_lot_policy', policy }));
  }
  const units = sameUnit(balance.physical, qty);
  if (!units.ok) return units;
  for (let i = 0; i < lots.length; i++) {
    const lot = lots[i]!;
    const u = sameUnit(lot.quantity, qty);
    if (!u.ok) return u;
  }
  if (qty.amount.numerator === 0n) {
    return err(new ValidationError({ field: 'quantity', reason: 'zero_quantity' }));
  }

  const ordered = sortLots(lots, policy);
  let remaining = qty;
  const nextLots: Lot[] = ordered.map((l) => ({ ...l }));
  const consumed: { lotId: string; quantity: Quantity }[] = [];

  for (let i = 0; i < nextLots.length; i++) {
    if (remaining.amount.numerator === 0n) break;
    const lot = nextLots[i]!;
    if (lot.quantity.amount.numerator === 0n) continue;

    const cmp = compareQty(lot.quantity, remaining);
    if (!cmp.ok) return cmp;

    if (cmp.value <= 0) {
      // Take entire lot
      consumed.push({ lotId: lot.id, quantity: lot.quantity });
      const left = subQty(remaining, lot.quantity);
      if (!left.ok) return left;
      remaining = left.value;
      nextLots[i] = { ...lot, quantity: zeroQty(lot.quantity.unit) };
    } else {
      // Take part of lot
      consumed.push({ lotId: lot.id, quantity: remaining });
      const leftInLot = subQty(lot.quantity, remaining);
      if (!leftInLot.ok) return leftInLot;
      nextLots[i] = { ...lot, quantity: leftInLot.value };
      remaining = zeroQty(qty.unit);
    }
  }

  if (remaining.amount.numerator > 0n) {
    return err(
      new ValidationError({
        field: 'quantity',
        reason: 'insufficient_lot_quantity',
        shortfall: rationalToWire(remaining.amount),
        unit: qty.unit,
      }),
    );
  }

  const shipped = shipReserved(balance, qty);
  if (!shipped.ok) return shipped;

  return ok({ lots: nextLots, balance: shipped.value, consumed });
}

export function sortLots(lots: readonly Lot[], policy: LotPickPolicy): Lot[] {
  const copy = [...lots];
  if (policy === 'fifo') {
    copy.sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime());
  } else {
    // FEFO: earliest expiry first; lots without expiry go last; tie-break FIFO
    copy.sort((a, b) => {
      const ae = a.expiresAt?.getTime();
      const be = b.expiresAt?.getTime();
      if (ae == null && be == null) {
        return a.receivedAt.getTime() - b.receivedAt.getTime();
      }
      if (ae == null) return 1;
      if (be == null) return -1;
      if (ae !== be) return ae - be;
      return a.receivedAt.getTime() - b.receivedAt.getTime();
    });
  }
  return copy;
}

// ============================================================================
// Rational / quantity helpers
// ============================================================================

function gcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x;
}

function reduceRational(r: Rational): Rational {
  if (r.numerator === 0n) {
    return { numerator: 0n, denominator: 1n };
  }
  const g = gcd(r.numerator, r.denominator);
  return { numerator: r.numerator / g, denominator: r.denominator / g };
}

function rationalToWire(r: Rational): { numerator: string; denominator: string } {
  return { numerator: r.numerator.toString(), denominator: r.denominator.toString() };
}

function zeroQty(unit: UnitCode): Quantity {
  return { amount: { numerator: 0n, denominator: 1n }, unit };
}

function sameUnit(a: Quantity, b: Quantity): Result<true, ValidationError> {
  if (a.unit !== b.unit) {
    return err(
      new ValidationError({
        field: 'unit',
        reason: 'unit_mismatch',
        left: a.unit,
        right: b.unit,
      }),
    );
  }
  return ok(true);
}

/** Cross-multiply compare: -1 / 0 / 1. Both must share a unit. */
export function compareQty(a: Quantity, b: Quantity): Result<-1 | 0 | 1, ValidationError> {
  const units = sameUnit(a, b);
  if (!units.ok) return units;
  const left = a.amount.numerator * b.amount.denominator;
  const right = b.amount.numerator * a.amount.denominator;
  if (left < right) return ok(-1);
  if (left > right) return ok(1);
  return ok(0);
}

export function addQty(a: Quantity, b: Quantity): Result<Quantity, ValidationError> {
  const units = sameUnit(a, b);
  if (!units.ok) return units;
  const numerator =
    a.amount.numerator * b.amount.denominator + b.amount.numerator * a.amount.denominator;
  const denominator = a.amount.denominator * b.amount.denominator;
  if (numerator < 0n) {
    return err(new ValidationError({ field: 'amount', reason: 'negative_quantity' }));
  }
  return ok({ amount: reduceRational({ numerator, denominator }), unit: a.unit });
}

/**
 * Subtract b from a. Fails with negative_quantity rather than returning a minus —
 * negative stock means the ledger is already broken.
 */
export function subQty(a: Quantity, b: Quantity): Result<Quantity, ValidationError> {
  const units = sameUnit(a, b);
  if (!units.ok) return units;
  const numerator =
    a.amount.numerator * b.amount.denominator - b.amount.numerator * a.amount.denominator;
  const denominator = a.amount.denominator * b.amount.denominator;
  if (numerator < 0n) {
    return err(
      new ValidationError({
        field: 'amount',
        reason: 'negative_quantity',
        left: rationalToWire(a.amount),
        right: rationalToWire(b.amount),
      }),
    );
  }
  return ok({ amount: reduceRational({ numerator, denominator }), unit: a.unit });
}

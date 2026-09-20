/**
 * Money value object: bigint minor units + ISO-4217 currency.
 * Transport uses amount_minor as string — never number (PA-07: preserve precision).
 */

import { ValidationError } from './errors.js';
import { err, ok, type Result } from './result.js';
import { isKnownCurrency } from './currency-registry.js';

/** ISO-4217 alphabetic code (3 uppercase letters). */
export type CurrencyCode = string & { readonly __brand: 'CurrencyCode' };

export type Money = {
  readonly amountMinor: bigint;
  readonly currencyCode: CurrencyCode;
};

/** Wire / JSON shape — amount_minor is a decimal-integer string. */
export type MoneyTransport = {
  readonly amount_minor: string;
  readonly currency_code: string;
};

const CURRENCY_RE = /^[A-Z]{3}$/;
const AMOUNT_MINOR_RE = /^-?[0-9]+$/;

export function parseCurrencyCode(value: string): Result<CurrencyCode, ValidationError> {
  if (typeof value !== 'string' || !CURRENCY_RE.test(value)) {
    return err(new ValidationError({ field: 'currency_code', reason: 'invalid_iso4217' }));
  }
  if (!isKnownCurrency(value)) {
    return err(new ValidationError({ field: 'currency', reason: 'unknown_currency' }));
  }
  return ok(value as CurrencyCode);
}

export function money(amountMinor: bigint, currencyCode: string): Result<Money, ValidationError> {
  const currency = parseCurrencyCode(currencyCode);
  if (!currency.ok) return currency;
  return ok({ amountMinor, currencyCode: currency.value });
}

function sameCurrency(a: Money, b: Money): Result<true, ValidationError> {
  if (a.currencyCode !== b.currencyCode) {
    return err(
      new ValidationError({
        field: 'currency_code',
        reason: 'currency_mismatch',
        left: a.currencyCode,
        right: b.currencyCode,
      }),
    );
  }
  return ok(true);
}

export function addMoney(a: Money, b: Money): Result<Money, ValidationError> {
  const check = sameCurrency(a, b);
  if (!check.ok) return check;
  return ok({ amountMinor: a.amountMinor + b.amountMinor, currencyCode: a.currencyCode });
}

export function subMoney(a: Money, b: Money): Result<Money, ValidationError> {
  const check = sameCurrency(a, b);
  if (!check.ok) return check;
  return ok({ amountMinor: a.amountMinor - b.amountMinor, currencyCode: a.currencyCode });
}

/** -1 if a < b, 0 if equal, 1 if a > b. Fails on currency mismatch. */
export function compareMoney(a: Money, b: Money): Result<-1 | 0 | 1, ValidationError> {
  const check = sameCurrency(a, b);
  if (!check.ok) return check;
  if (a.amountMinor < b.amountMinor) return ok(-1);
  if (a.amountMinor > b.amountMinor) return ok(1);
  return ok(0);
}

export function toTransport(value: Money): MoneyTransport {
  return {
    amount_minor: value.amountMinor.toString(),
    currency_code: value.currencyCode,
  };
}

export function fromTransport(raw: MoneyTransport): Result<Money, ValidationError> {
  if (typeof raw.amount_minor !== 'string' || !AMOUNT_MINOR_RE.test(raw.amount_minor)) {
    return err(new ValidationError({ field: 'amount_minor', reason: 'invalid_amount_minor' }));
  }
  // Reject floats / scientific notation by sticking to integer-string regex above.
  let amountMinor: bigint;
  try {
    amountMinor = BigInt(raw.amount_minor);
  } catch {
    return err(new ValidationError({ field: 'amount_minor', reason: 'invalid_amount_minor' }));
  }
  return money(amountMinor, raw.currency_code);
}

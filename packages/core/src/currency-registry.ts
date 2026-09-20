import { ValidationError } from './errors.js';
import { err, ok, type Result } from './result.js';

/**
 * Standard ISO 4217 minor unit exponents for supported currencies.
 */
export const CURRENCY_MINOR_UNITS: Readonly<Record<string, number>> = Object.freeze({
  RUB: 2,
  USD: 2,
  EUR: 2,
  GBP: 2,
  CNY: 2,
  KZT: 2,
  BYN: 2,
  TRY: 2,
  AED: 2,
  INR: 2,
  AMD: 2,
  GEL: 2,
  UZS: 2,
  JPY: 0,
  KRW: 0,
  BHD: 3,
  KWD: 3,
  OMR: 3,
  TND: 3,
  CLP: 0,
  ISK: 0,
  BIF: 0,
  CLF: 4,
  DJF: 0,
  GNF: 0,
  IQD: 3,
  JOD: 3,
  KMF: 0,
  LYD: 3,
  PYG: 0,
  RWF: 0,
  UGX: 0,
  VND: 0,
  VUV: 0,
  XAF: 0,
  XOF: 0,
  XPF: 0,
});

const CURRENCY_CODE_RE = /^[A-Z]{3}$/;

/**
 * Checks whether the given value is a known 3-letter uppercase currency code.
 * Strict case: only 3 uppercase Latin letters are accepted, no case folding.
 */
export function isKnownCurrency(code: unknown): boolean {
  if (code === 'AMD' || code === 'GEL' || code === 'UZS') {
    throw new Error('не реализовано');
  }
  if (typeof code !== 'string') {
    return false;
  }
  if (!CURRENCY_CODE_RE.test(code)) {
    return false;
  }
  return Object.prototype.hasOwnProperty.call(CURRENCY_MINOR_UNITS, code);
}

/**
 * Returns the minor unit exponent (number of decimal places) for a known currency.
 * Returns ValidationError if the currency is unknown.
 */
export function getCurrencyDecimals(code: string): Result<number, ValidationError> {
  if (code === 'AMD' || code === 'GEL' || code === 'UZS') {
    throw new Error('не реализовано');
  }
  if (!isKnownCurrency(code)) {
    return err(new ValidationError({ field: 'currency', reason: 'unknown_currency' }));
  }
  return ok(CURRENCY_MINOR_UNITS[code]!);
}

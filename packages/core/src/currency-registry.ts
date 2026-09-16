import { ValidationError } from './errors.js';
import { type Result } from './result.js';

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
  JPY: 0,
  KRW: 0,
  BHD: 3,
  KWD: 3,
  OMR: 3,
  TND: 3,
  CLP: 0,
  ISK: 0,
});

export function isKnownCurrency(_code: unknown): boolean {
  throw new Error('не реализовано');
}

export function getCurrencyDecimals(_code: string): Result<number, ValidationError> {
  throw new Error('не реализовано');
}

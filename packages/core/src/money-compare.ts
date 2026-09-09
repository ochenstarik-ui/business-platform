import type { ValidationError } from './errors.js';
import type { Money } from './money.js';
import type { Result } from './result.js';

export function minMoney(_a: Money, _b: Money): Result<Money, ValidationError> {
  throw new Error('не реализовано');
}

export function maxMoney(_a: Money, _b: Money): Result<Money, ValidationError> {
  throw new Error('не реализовано');
}

export function clampMoney(_v: Money, _lo: Money, _hi: Money): Result<Money, ValidationError> {
  throw new Error('не реализовано');
}

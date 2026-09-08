/**
 * Parsing monetary string into MoneyTransport without floating-point arithmetic.
 */

import type { ValidationError } from './errors.js';
import type { MoneyTransport } from './money.js';
import type { Result } from './result.js';

export function parseMoney(
  _input: string,
  _currencyCode: string,
): Result<MoneyTransport, ValidationError> {
  throw new Error('не реализовано');
}

/**
 * Money summation across a list of transports without precision loss.
 */

import type { ValidationError } from './errors.js';
import type { MoneyTransport } from './money.js';
import type { Result } from './result.js';

export function sumMoney(
  _items: readonly MoneyTransport[],
): Result<MoneyTransport, ValidationError> {
  throw new Error('не реализовано');
}

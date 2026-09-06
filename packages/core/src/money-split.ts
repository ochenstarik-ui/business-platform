/**
 * Money split without loss of minor units.
 */

import { ValidationError } from './errors.js';
import type { MoneyTransport } from './money.js';
import type { Result } from './result.js';

/**
 * Splits a monetary amount into a given number of parts. The sum of the parts strictly equals the original amount.
 * The remainder is distributed first: the first (total mod parts) parts receive one extra minor unit in magnitude.
 */
export function splitMoney(
  total: MoneyTransport,
  parts: number,
): Result<readonly MoneyTransport[], ValidationError> {
  void total;
  void parts;
  throw new Error('Not implemented');
}

/**
 * Money split without loss of minor units.
 */

import { ValidationError } from './errors.js';
import type { MoneyTransport } from './money.js';
import type { Result } from './result.js';

/**
 * Делит сумму на parts частей. Сумма частей строго равна исходной.
 * Остаток распределяется по крупнейшему остатку: первые (total mod parts)
 * частей получают на одну минорную единицу больше.
 */
export function splitMoney(
  total: MoneyTransport,
  parts: number,
): Result<readonly MoneyTransport[], ValidationError> {
  throw new Error('Not implemented');
}

/**
 * Localized money formatting without precision loss.
 */

import type { ValidationError } from './errors.js';
import type { MoneyTransport } from './money.js';
import type { Result } from './result.js';

export interface FormatMoneyOptions {
  locale: string;
  currencyDisplay?: 'symbol' | 'code';
}

export function formatMoney(
  _value: MoneyTransport,
  _opts: FormatMoneyOptions,
): Result<string, ValidationError> {
  throw new Error('не реализовано');
}

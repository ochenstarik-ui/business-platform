import { ValidationError } from './errors.js';
import { type MoneyTransport } from './money.js';
import { type Result } from './result.js';

export interface FormatMoneyOptions {
  locale: string;
  currencyDisplay?: 'symbol' | 'code';
}

export function formatMoney(
  value: MoneyTransport,
  opts: FormatMoneyOptions,
): Result<string, ValidationError> {
  void value;
  void opts;
  throw new Error('не реализовано');
}


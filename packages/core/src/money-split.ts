/**
 * Money split without loss of minor units.
 */

import { ValidationError } from './errors.js';
import { fromTransport, type MoneyTransport } from './money.js';
import { err, ok, type Result } from './result.js';

/**
 * Splits a monetary amount into a given number of parts. The sum of the parts strictly equals the original amount.
 * The remainder is distributed first: the first (total mod parts) parts receive one extra minor unit in magnitude.
 */
export function splitMoney(
  total: MoneyTransport,
  parts: number,
): Result<readonly MoneyTransport[], ValidationError> {
  if (typeof parts !== 'number' || !Number.isInteger(parts) || parts <= 0) {
    return err(new ValidationError({ field: 'parts', reason: 'invalid_parts', parts }));
  }

  if (total === null || typeof total !== 'object' || Array.isArray(total)) {
    return err(new ValidationError({ field: 'total', reason: 'invalid_money_transport' }));
  }

  const parsed = fromTransport(total);
  if (!parsed.ok) {
    return parsed;
  }

  const totalMinor = parsed.value.amountMinor;
  const currencyCode = parsed.value.currencyCode;
  const partsBig = BigInt(parts);

  const isNegative = totalMinor < 0n;
  const absTotal = isNegative ? -totalMinor : totalMinor;

  const baseAmount = absTotal / partsBig;
  const rem = absTotal % partsBig;
  const remainderCount = Number(rem);

  const result: MoneyTransport[] = new Array(parts);
  for (let i = 0; i < parts; i++) {
    const shareAbs = i < remainderCount ? baseAmount + 1n : baseAmount;
    const shareSigned = isNegative ? -shareAbs : shareAbs;
    result[i] = {
      amount_minor: shareSigned.toString(),
      currency_code: currencyCode,
    };
  }

  return ok(result);
}


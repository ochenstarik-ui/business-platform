/**
 * Money summation across a list of transports without precision loss.
 */

import { ValidationError } from './errors.js';
import { fromTransport, type MoneyTransport } from './money.js';
import { err, ok, type Result } from './result.js';

/**
 * Computes the exact sum of a list of monetary amounts represented as MoneyTransport.
 *
 * Requirements:
 * - Empty list returns ValidationError with reason 'empty_list'.
 * - All elements must share the same ISO-4217 currency; returns 'currency_mismatch' otherwise.
 * - Transport parsing errors are propagated via fromTransport.
 * - Negative amounts are allowed and preserve sign.
 * - All monetary accumulation is performed strictly on bigint (no number / parseFloat / toFixed).
 */
export function sumMoney(
  items: readonly MoneyTransport[],
): Result<MoneyTransport, ValidationError> {
  if (!Array.isArray(items)) {
    return err(new ValidationError({ field: 'items', reason: 'invalid_items' }));
  }

  if (items.length === 0) {
    return err(new ValidationError({ field: 'items', reason: 'empty_list' }));
  }

  let expectedCurrency: string | undefined;
  let totalMinor = 0n;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item === null || typeof item !== 'object' || Array.isArray(item)) {
      return err(new ValidationError({ field: 'items', reason: 'invalid_money_transport' }));
    }

    const parsed = fromTransport(item);
    if (!parsed.ok) {
      return parsed;
    }

    if (expectedCurrency === undefined) {
      expectedCurrency = parsed.value.currencyCode;
    } else if (parsed.value.currencyCode !== expectedCurrency) {
      return err(
        new ValidationError({
          field: 'currency_code',
          reason: 'currency_mismatch',
          left: expectedCurrency,
          right: parsed.value.currencyCode,
        }),
      );
    }

    totalMinor += parsed.value.amountMinor;
  }

  return ok({
    amount_minor: totalMinor.toString(),
    currency_code: expectedCurrency!,
  });
}

/**
 * Localized money formatting without precision loss.
 */

import { ValidationError } from './errors.js';
import { fromTransport, type MoneyTransport } from './money.js';
import { err, ok, type Result } from './result.js';
import { getCurrencyDecimals } from './currency-registry.js';

export interface FormatMoneyOptions {
  locale: string;
  currencyDisplay?: 'symbol' | 'code';
}

/**
 * Formats a monetary amount into a localized string without floating-point arithmetic.
 *
 * Requirements:
 * - Uses exact bigint division for major and minor units.
 * - Handles large numbers beyond 2^53 without precision loss.
 * - Uses explicit locale via Intl.NumberFormat without depending on host locale/timezone.
 * - Respects currencyDisplay ('symbol' | 'code').
 * - Returns ValidationError on invalid input (never throws).
 */
export function formatMoney(
  value: MoneyTransport,
  opts: FormatMoneyOptions,
): Result<string, ValidationError> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return err(new ValidationError({ field: 'value', reason: 'invalid_money_transport' }));
  }

  const parsed = fromTransport(value);
  if (!parsed.ok) {
    return parsed;
  }

  if (opts === null || typeof opts !== 'object' || Array.isArray(opts)) {
    return err(new ValidationError({ field: 'opts', reason: 'invalid_options' }));
  }

  if (typeof opts.locale !== 'string' || opts.locale.trim() === '') {
    return err(new ValidationError({ field: 'locale', reason: 'invalid_locale' }));
  }

  try {
    const supported = Intl.NumberFormat.supportedLocalesOf(opts.locale);
    if (supported.length === 0) {
      return err(new ValidationError({ field: 'locale', reason: 'invalid_locale' }));
    }
  } catch {
    return err(new ValidationError({ field: 'locale', reason: 'invalid_locale' }));
  }

  const currencyDisplay = opts.currencyDisplay ?? 'symbol';
  if (currencyDisplay !== 'symbol' && currencyDisplay !== 'code') {
    return err(new ValidationError({ field: 'currencyDisplay', reason: 'invalid_currency_display' }));
  }

  const currencyCode = parsed.value.currencyCode;
  const decimalsResult = getCurrencyDecimals(currencyCode);
  if (!decimalsResult.ok) {
    return decimalsResult;
  }
  const decimals = decimalsResult.value;

  const totalMinor = parsed.value.amountMinor;
  const isNegative = totalMinor < 0n;
  const absMinor = isNegative ? -totalMinor : totalMinor;

  const scale = 10n ** BigInt(decimals);
  const major = absMinor / scale;
  const minor = absMinor % scale;

  let nf: Intl.NumberFormat;
  try {
    nf = new Intl.NumberFormat(opts.locale, {
      style: 'currency',
      currency: currencyCode,
      currencyDisplay,
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  } catch {
    return err(new ValidationError({ field: 'currency_code', reason: 'invalid_currency_code' }));
  }

  let parts: Intl.NumberFormatPart[];
  if (major > 0n) {
    parts = nf.formatToParts(isNegative ? -major : major);
  } else if (isNegative) {
    const zeroVal = nf.formatToParts(0n).find((p) => p.type === 'integer')?.value ?? '0';
    parts = nf.formatToParts(-1n).map((p) => (p.type === 'integer' ? { ...p, value: zeroVal } : p));
  } else {
    parts = nf.formatToParts(0n);
  }

  if (decimals > 0) {
    const minorFmt = new Intl.NumberFormat(opts.locale, {
      minimumIntegerDigits: decimals,
      maximumFractionDigits: 0,
      useGrouping: false,
    });
    const formattedMinor = minorFmt.format(minor);
    let replaced = false;
    parts = parts.map((p) => {
      if (p.type === 'fraction' && !replaced) {
        replaced = true;
        return { ...p, value: formattedMinor };
      }
      return p;
    });
  }

  return ok(parts.map((p) => p.value).join(''));
}


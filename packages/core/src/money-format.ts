/**
 * Localized money formatting without precision loss.
 */

import { ValidationError } from './errors.js';
import { fromTransport, type MoneyTransport } from './money.js';
import { err, ok, type Result } from './result.js';

export interface FormatMoneyOptions {
  locale: string;
  currencyDisplay?: 'symbol' | 'code';
}

/**
 * Standard ISO-4217 currency scale (minor units exponent).
 * Currencies with 0 or 3 decimal places are listed explicitly;
 * standard currencies default to 2.
 */
const CURRENCY_DECIMALS: Readonly<Record<string, number>> = {
  // 0 decimal digits
  BIF: 0,
  CLP: 0,
  DJF: 0,
  GNF: 0,
  ISK: 0,
  JPY: 0,
  KMF: 0,
  KRW: 0,
  PYG: 0,
  RWF: 0,
  UGX: 0,
  VND: 0,
  VUV: 0,
  XAF: 0,
  XOF: 0,
  XPF: 0,

  // 3 decimal digits
  BHD: 3,
  IQD: 3,
  JOD: 3,
  KWD: 3,
  LYD: 3,
  OMR: 3,
  TND: 3,

  // 4 decimal digits
  CLF: 4,
};

function getCurrencyDecimals(currencyCode: string): number {
  if (Object.prototype.hasOwnProperty.call(CURRENCY_DECIMALS, currencyCode)) {
    return CURRENCY_DECIMALS[currencyCode]!;
  }
  try {
    const nf = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currencyCode,
    });
    const digits = nf.resolvedOptions().maximumFractionDigits;
    if (typeof digits === 'number' && digits >= 0) {
      return digits;
    }
  } catch {
    // Fallback if currency is unrecognized by host Intl runtime
  }
  return 2;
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
  const decimals = getCurrencyDecimals(currencyCode);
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
